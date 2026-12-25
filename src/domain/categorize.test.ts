import { describe, expect, it } from 'vitest';
import { categoryFromName, suggestCategory } from './categorize';
import { DEFAULT_CATEGORIES } from './types';

describe('suggestCategory from Open Food Facts tags', () => {
  const cases: [string[], string][] = [
    [['en:plant-based-foods-and-beverages', 'en:fats', 'en:vegetable-fats', 'en:vegetable-oils', 'en:olive-oils', 'en:extra-virgin-olive-oils'], 'Oleje'],
    [['en:dairies', 'en:fats', 'en:animal-fats', 'en:milkfat', 'en:butters'], 'Mliečne výrobky'],
    [['en:dairies', 'en:fermented-foods', 'en:fermented-milk-products', 'en:yogurts'], 'Mliečne výrobky'],
    [['en:seafood', 'en:fishes', 'en:canned-foods', 'en:canned-fishes', 'en:tunas', 'en:canned-tunas'], 'Konzervy'],
    [['en:plant-based-foods-and-beverages', 'en:beverages', 'en:fruit-based-beverages', 'en:juices-and-nectars', 'en:fruit-juices', 'en:orange-juices'], 'Nápoje'],
    [['en:plant-based-foods-and-beverages', 'en:beverages', 'en:plant-based-beverages', 'en:coconut-milks'], 'Ázijské suroviny'],
    [['en:cereals-and-potatoes', 'en:cereals-and-their-products', 'en:pastas', 'en:dry-pastas', 'en:spaghetti'], 'Cestoviny'],
    [['en:cereals-and-potatoes', 'en:cereals-and-their-products', 'en:flours', 'en:wheat-flours'], 'Múka'],
    [['en:cereals-and-potatoes', 'en:cereal-grains', 'en:rices', 'en:long-grain-rices'], 'Obilniny a strukoviny'],
    [['en:condiments', 'en:sauces', 'en:tomato-sauces', 'en:ketchup'], 'Omáčky a dochucovadlá'],
    [['en:condiments', 'en:spices', 'en:paprika'], 'Korenie'],
    [['en:meats', 'en:prepared-meats', 'en:hams'], 'Mäso'],
    [['en:plant-based-foods', 'en:fruits-and-vegetables-based-foods', 'en:fruits', 'en:bananas'], 'Ovocie'],
    [['en:plant-based-foods', 'en:vegetables', 'en:tomatoes'], 'Zelenina'],
  ];
  it.each(cases)('%j → %s', (tags, expected) => {
    expect(suggestCategory({ tags })).toBe(expected);
  });

  it('ignores non-English and unknown tags, then falls back to the name', () => {
    expect(suggestCategory({ tags: ['sk:nieco', 'en:snacks'], name: 'Slnečnicový olej' })).toBe('Oleje');
    expect(suggestCategory({ tags: ['en:snacks'] })).toBeUndefined();
  });
});

describe('categoryFromName', () => {
  const cases: [string, string | undefined][] = [
    ['Olivový olej extra panenský', 'Oleje'],
    ['Repkový olej', 'Oleje'],
    ['Tuniak v oleji', 'Konzervy'],
    ['Hladká múka', 'Múka'],
    ['Špagety', 'Cestoviny'],
    ['Basmati ryža', 'Obilniny a strukoviny'],
    ['Červená šošovica', 'Obilniny a strukoviny'],
    ['Ovsené vločky', 'Obilniny a strukoviny'],
    ['Polotučné mlieko', 'Mliečne výrobky'],
    ['Biely jogurt', 'Mliečne výrobky'],
    ['Maslo 82 %', 'Mliečne výrobky'],
    ['Kuracie prsia', 'Mäso'],
    ['Mleté mäso bravčové', 'Mäso'],
    ['Šunka od kosti', 'Mäso'],
    ['Paprika sladká mletá', 'Korenie'],
    ['Soľ', 'Korenie'],
    ['Kečup jemný', 'Omáčky a dochucovadlá'],
    ['Plnotučná horčica', 'Omáčky a dochucovadlá'],
    ['Sójová omáčka', 'Ázijské suroviny'],
    ['Kokosové mlieko', 'Ázijské suroviny'],
    ['Ryžové rezance', 'Ázijské suroviny'],
    ['Pomarančový džús', 'Nápoje'],
    ['Minerálna voda', 'Nápoje'],
    ['Jablká', 'Ovocie'],
    ['Banány', 'Ovocie'],
    ['Cibuľa', 'Zelenina'],
    ['Zemiaky', 'Zelenina'],
    ['Červená paprika', 'Zelenina'],
    ['Droždie', undefined],
    ['Čokoláda horká', undefined],
    ['', undefined],
  ];
  it.each(cases)('%s → %s', (name, expected) => {
    expect(categoryFromName(name)).toBe(expected);
  });

  it('only suggests default category names', () => {
    for (const [name] of cases) {
      const c = categoryFromName(name);
      if (c) expect(DEFAULT_CATEGORIES).toContain(c);
    }
  });
});
