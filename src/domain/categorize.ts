// Suggests a default category for a new product from Open Food Facts category
// tags and/or the product name. Pure and offline; the user can always change it.
import { normalizeText } from './search';
import type { DefaultCategory } from './types';

type Rule = readonly [DefaultCategory, RegExp];

/**
 * Rules for OFF taxonomy ids (English, without the "en:" prefix). Tags are tried
 * from the most specific (last) to the most general; within one tag the first
 * matching rule wins, so the order below resolves overlaps (canned fish is a
 * can, coconut milk is Asian, fruit juice is a drink).
 */
const TAG_RULES: readonly Rule[] = [
  ['Konzervy', /^canned-|-in-(?:oil|brine|tomato-sauce)$|^canned$|^preserved-|^pickles$|^pickled-/],
  [
    'Ázijské suroviny',
    /^(?:soy-sauces|fish-sauces|oyster-sauces|coconut-milks|coconut-creams|rice-noodles|asian-noodles|instant-noodles|ramen|udon|soba|miso|tofu|kimchi|curry-pastes|seaweeds?|nori|wasabi|rice-vinegars|sesame-oils|sriracha|hoisin-sauces|teriyaki-sauces|rice-papers?)$/,
  ],
  [
    'Nápoje',
    /(?:^|-)(?:beverages|drinks|waters|juices|nectars|sodas|colas|coffees|teas|herbal-teas|beers|wines|spirits|syrups|lemonades)$|^juices-and-nectars$|^coffee|^tea-/,
  ],
  ['Oleje', /(?:^|-)oils$|^oils-and-fats$/],
  ['Múka', /(?:^|-)flours$/],
  ['Cestoviny', /(?:^|-)pastas?$|^spaghetti$|^noodles$|^lasagna|^penne$|^fusilli$|^tagliatelle$|^gnocchi$|^couscous-pasta$/],
  [
    'Korenie',
    /(?:^|-)(?:spices|salts|herbs|peppers-ground|ground-peppers|black-peppers|paprika|seasonings|spice-mixes|cinnamon|curry-powders)$|^dried-herbs$/,
  ],
  [
    'Omáčky a dochucovadlá',
    /(?:^|-)(?:sauces|ketchup|ketchups|mustards|mayonnaises|condiments|vinegars|dressings|salad-dressings|pestos?|dips|tomato-pastes|passata|bouillons|broths|stocks)$/,
  ],
  [
    'Obilniny a strukoviny',
    /(?:^|-)(?:rices|legumes|pulses|lentils|beans|chickpeas|peas-dried|cereal-grains|grains|oats|oat-flakes|flakes|breakfast-cereals|mueslis|quinoa|bulgur|couscous|buckwheat|millet|barley|semolinas)$/,
  ],
  [
    'Mliečne výrobky',
    /(?:^|-)(?:dairies|milks|cheeses|yogurts|yoghurts|butters|creams|cream-cheeses|quarks|kefirs|fermented-milk-products|dairy-desserts|curds|sour-creams|whipping-creams|mozzarella|parmigiano-reggiano)$/,
  ],
  [
    'Mäso',
    /(?:^|-)(?:meats|poultries|chickens|turkeys|beef|pork|hams|sausages|salamis|bacons|prepared-meats|cured-meats|fishes|salmons|seafood|minced-meats|frankfurters)$/,
  ],
  [
    'Ovocie',
    /(?:^|-)(?:fruits|apples|bananas|oranges|lemons|citrus|grapes|berries|strawberries|raspberries|blueberries|pears|peaches|plums|kiwis|avocados|pineapples|mangoes|raisins|dried-fruits)$/,
  ],
  [
    'Zelenina',
    /(?:^|-)(?:vegetables|tomatoes|potatoes|onions|garlic|carrots|cucumbers|peppers|bell-peppers|cabbages|broccoli|cauliflowers|spinachs?|lettuces|salads|zucchinis|courgettes|eggplants|aubergines|mushrooms|leeks|celeries|green-peas)$/,
  ],
];

/** Slovak / Czech / English name keywords, matched at word starts on folded text. */
const NAME_RULES: readonly Rule[] = [
  [
    'Ázijské suroviny',
    /\b(?:soj\w* omack|soy sauce|ryb\w* omack|ustricov|kokosov\w* (?:mlie|mle|smot)|ryzov\w* (?:rezanc|nudl|papier)|sriracha|kimchi|miso\b|tofu|wasabi|nori\b|sushi|mirin|gochujang|panko|ramen|udon|soba\b|hoisin|teriyaki|sezamov\w* olej|kari past|curry past)/,
  ],
  ['Konzervy', /\b(?:konzerv|plechov|sterilizov|tuniak|tunak|sardin|makrel\w* v|v oleji|v naleve|v slanom|pretlak|kompot|cicer v|fazul\w* v|kukuric\w* v)/],
  [
    'Korenie',
    /\b(?:koren|koreni|bylink|sol\b|sul\b|oregano|bazalk|tymian|rozmarin|kmin|rasc|majoran|skoric|kurkum|muskat|klincek|bobkov|vanilk\w* struk|cili\b|chilli? (?:prasok|vlock)|paprik\w* (?:mlet|sladk|stipl|udena))/,
  ],
  [
    'Omáčky a dochucovadlá',
    /\b(?:omack|kecup|ketchup|horcic|majonez|tatarsk|ocot|ocet|dresing|dressing|pesto|salsa|passata|bujon|vyvar|sauce)/,
  ],
  ['Oleje', /\b(?:olej|oil\b|oils\b|olivov|repkov|slnecnicov\w* olej)/],
  ['Múka', /\b(?:muk|mouk|flour|mehl|krupic|krupick)/],
  [
    'Cestoviny',
    /\b(?:cestovin|testovin|spaget|spaghet|penne|fusilli|makaron|lasagn|tagliatell|farfalle|rezanc|vretenk|kolienk|gnocchi|tortellini|ravioli|fleky)/,
  ],
  [
    'Obilniny a strukoviny',
    /\b(?:ryz|ryze|rice|sosovic|cock|fazul|fazol|cicer|hrach\b|quinoa|kuskus|couscous|bulgur|vlock|ovsen|pohank|jacmen|proso|musli|granola|cornflakes|cereal)/,
  ],
  [
    'Nápoje',
    /\b(?:voda\b|vody\b|mineral|dzus|stava\b|stavy\b|nektar|limonad|cola\b|sirup|pivo\b|piva\b|vino\b|vina\b|kava\b|kavy\b|caj\b|caju\b|caje\b|tonic|sodovk|napoj|drink|juice|water\b|beer\b|wine\b|coffee|tea\b)/,
  ],
  [
    'Mliečne výrobky',
    /\b(?:mliek|mlieko|mleko|mlek|milk|jogurt|yogurt|syr\b|syry\b|syra\b|syrov|tvaroh|tvaroz|maslo\b|masla\b|butter|smotan|smetan|kefir|bryndz|mozzarell|parmez|parmig|eidam|gouda|cottage|skyr|acidk|zakys|cheddar|niva\b|hermelin|lucin|mascarpone|ricott)/,
  ],
  [
    'Mäso',
    /\b(?:maso\b|masa\b|masov|kura\b|kurac|kurec|morc|bravc|vepro|hovadz|hovez|telac|sunk|salam|klobas|slanin|parky|parek|parok|spekac|mlete maso|steak|rezen|krkovic|kare\b|panenk|ryba\b|ryby\b|losos|pstruh|kapor|treska|chicken|beef|pork|ham\b|bacon)/,
  ],
  [
    'Ovocie',
    /\b(?:ovoc|jablk|jabl|banan|pomaranc|citron|limet|mandarin|hrozn|jahod|malin|cucoried|boruvk|hrusk|brosky|marhul|merunk|slivk|svestk|kiwi|avokad|ananas|mango|hrozienk|datl|figy|ceresn|visn|grep|melon)/,
  ],
  [
    'Zelenina',
    /\b(?:zelenin|rajcin|rajcat|paradajk|mrkv|cibul|cesnak|cesnek|zemiak|zemak|brambor|paprik|uhork|okurk|kapust|brokolic|karfiol|kvetak|spenat|salat\b|cuket|baklazan|lilek|zeler|petrzlen|por\b|poru\b|hrasok|kukuric|redkov|cvikl|repa\b|tekvic|dyne|hub|sampinon|zampion|hrib)/,
  ],
];

function fromTags(tags: readonly string[]): DefaultCategory | undefined {
  for (let i = tags.length - 1; i >= 0; i--) {
    const tag = tags[i];
    if (!tag?.startsWith('en:')) continue;
    const id = tag.slice(3);
    for (const [category, re] of TAG_RULES) if (re.test(id)) return category;
  }
  return undefined;
}

/** Folds diacritics and replaces punctuation with spaces so `\b` works on ASCII. */
function fold(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function categoryFromName(name: string): DefaultCategory | undefined {
  const text = fold(name);
  if (!text) return undefined;
  for (const [category, re] of NAME_RULES) if (re.test(text)) return category;
  return undefined;
}

/** Best guess of a default category; undefined when nothing fits (caller uses "Ostatné"). */
export function suggestCategory(input: { tags?: readonly string[]; name?: string }): DefaultCategory | undefined {
  return (input.tags ? fromTags(input.tags) : undefined) ?? (input.name ? categoryFromName(input.name) : undefined);
}
