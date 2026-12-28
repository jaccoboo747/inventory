# CLAUDE.md: Domáci inventár potravín (MVP)

Toto je úplné zadanie projektu. Riaď sa ním. Keď niečo chýba alebo si odporuje, opýtaj sa, nedomýšľaj nové funkcie.

## 0. Ako pracovať

- So mnou komunikuj po slovensky. Kód, názvy premenných a commity píš po anglicky. Texty v UI sú po slovensky.
- Postupuj po fázach (kapitola 13). Po každej fáze sa zastav, zhrň, čo mám otestovať na telefóne, a počkaj na potvrdenie.
- Používaj aktuálne stabilné verzie knižníc. API Firebase, `barcode-detector` a `vite-plugin-pwa` si over v aktuálnej dokumentácii.
- Nič plateného: iba Firebase plán Spark. **Nepoužívaj Cloud Functions ani Cloud Storage** a nič, čo vyžaduje Blaze alebo platobnú kartu.
- Firebase projekt, prihlásenie do CLI a súhlasy robím ja. Daj mi presné kroky.
- Tajomstvá necommituj. `.env.local` je v `.gitignore`, v repozitári je `.env.example`.
- Po každej zmene musia prejsť `typecheck`, `lint`, `test` a `build`.

## 1. Vízia

Nástroj na znižovanie potravinového odpadu, nie skladový systém. Musí rýchlo odpovedať na tri otázky:

1. Čo mám doma?
2. Kde to mám?
3. Čo mám spotrebovať ako prvé?

Najväčšie riziko je zdĺhavé pridávanie zásob. Pri každom rozhodnutí uprednostni menej ťuknutí.

## 2. Rozsah

**V MVP:** Google prihlásenie, synchronizácia medzi zariadeniami, offline, katalóg produktov, skladové položky, skenovanie EAN/QR, ručné pridanie, množstvo a jednotka, miesta skladovania, kategórie (aj vlastné), vyhľadávanie, filtre, triedenie, úprava, mazanie, čiastočný a úplný odpis, vyhodenie, história, zvýraznenie končiacich sa položiek, export dát do JSON a CSV.

**Mimo MVP (neimplementuj):** recepty, AI odporúčania, nákupný zoznam, finančná analytika, rozpoznávanie z fotky, nahrávanie fotiek, push notifikácie, Google Sheets, App Store a Google Play.

**Rozsah inventára:** potraviny a suroviny vrátane domácich a fermentovaných výrobkov.

**Používatelia:** pár ľudí. Každý má vlastnú domácnosť. Spoločná domácnosť je voliteľná fáza 6, dátový model ju podporuje od začiatku.

## 3. Technológie

| Vrstva | Voľba |
|---|---|
| Frontend | React, TypeScript (strict), Vite |
| Routing | React Router |
| Štýly | CSS Modules a CSS premenné, svetlá aj tmavá téma podľa systému |
| PWA | `vite-plugin-pwa` (Workbox) |
| Auth | Firebase Authentication, iba Google provider |
| Databáza | Cloud Firestore s perzistentnou lokálnou cache |
| Hosting | Firebase Hosting (`<project>.web.app`) |
| Skener | `barcode-detector/ponyfill` (ZXing WASM) |
| Testy | Vitest, Testing Library, `@firebase/rules-unit-testing` s emulátorom |

Žiadny vlastný backend. Žiadna ťažká UI knižnica.

Výnimka (schválená): voliteľný konektor pre Claude a ChatGPT v `mcp/` (Cloudflare Workers, plán Free). Nemá admin práva, Firestore volá s ID tokenom prihláseného používateľa, takže platia tie isté pravidlá.

## 4. Štruktúra projektu

```
src/
  app/            router, layout, providers
  features/
    auth/
    inventory/    zoznam, detail, odpis
    add-item/     formulár, rýchly režim
    scanner/
    catalog/      produkty, Open Food Facts
    categories/   kategórie a lokácie
    history/
    settings/
  domain/         čisté funkcie: fefo, expiry, quantity, ean, grouping (bez Firebase)
  data/           Firebase inicializácia a repozitáre
  i18n/sk.ts      všetky texty UI
  ui/             spoločné komponenty
firestore.rules
firebase.json
```

Komponenty nevolajú Firestore priamo, iba cez `data/`.

## 5. Dátový model

```
allowlist/{email}            {}   // spravujem ručne v konzole, email malými písmenami
users/{uid}                  { activeHouseholdId }
households/{householdId}     { name, ownerId, memberEmails: string[], createdAt }
  products/{productId}
  items/{itemId}
  categories/{categoryId}    { name, order }
  locations/{locationId}     { name, order }
  events/{eventId}
```

```ts
type Unit = 'ks' | 'g' | 'kg' | 'ml' | 'l' | 'bal';

interface Product {
  name: string;
  brand?: string;
  code?: string;              // EAN-13 / EAN-8 / text z QR
  categoryId: string;
  defaultUnit: Unit;
  defaultQuantity: number;    // obsah jedného balenia, napr. 400
  defaultLocationId?: string;
  imageUrl?: string;          // iba externý odkaz
  source: 'off' | 'manual';
}

interface Item {              // jedno balenie alebo jedna šarža
  productId: string;
  quantity: number;           // zostatok
  initialQuantity: number;
  unit: Unit;
  locationId: string;
  opened: boolean;
  addedOn: string;            // 'YYYY-MM-DD', editovateľné
  expiresOn: string | null;   // 'YYYY-MM-DD'
  status: 'active' | 'consumed' | 'discarded';
  updatedAt: Timestamp;
}

interface InventoryEvent {
  type: 'added' | 'consumed' | 'discarded' | 'edited' | 'deleted';
  itemId: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: Unit;
  byEmail: string;
  at: Timestamp;
  durationMs?: number;        // čas pridania položky, iba pri 'added'
}
```

Pravidlá modelu:

- **Produkt a zásoba sú vždy dva záznamy.** Dátum spotreby patrí iba položke.
- Ak má produkt `code`, ID dokumentu je odvodené z kódu (bezpečne zakódované), aby nevznikali duplicity. Inak automatické ID.
- Pridanie 3 balení vytvorí 3 položky. Zoznam zoskupí rovnaké (produkt, lokácia, dátum spotreby, neotvorené), napr. „3 × 400 ml“.
- Dátumy sú reťazce `YYYY-MM-DD` v lokálnom čase, nie Timestamp.

**Predvolené lokácie:** Chladnička, Mraznička, Špajza, Kuchynská skrinka, Pivnica, Iné.

**Predvolené kategórie:** Zelenina, Ovocie, Mäso, Mliečne výrobky, Ázijské suroviny, Konzervy, Obilniny a strukoviny, Múka, Cestoviny, Korenie, Oleje, Omáčky a dochucovadlá, Nápoje, Ostatné.

Kategória (čo to je) a lokácia (kde to je) sú nezávislé a dajú sa filtrovať naraz. Pri mazaní použitej kategórie alebo lokácie si vyžiadaj náhradnú.

## 6. Prístup a bezpečnosť

Prihlásiť sa môže ktokoľvek s Google účtom, preto k dátam pustí iba `allowlist`. Neprizvaný používateľ uvidí obrazovku „Nemáš prístup“ a tlačidlo odhlásenia.

Východisko pre `firestore.rules` (doplň a otestuj):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function email() { return request.auth.token.email.lower(); }
    function allowed() {
      return request.auth != null
        && request.auth.token.email_verified
        && exists(/databases/$(database)/documents/allowlist/$(email()));
    }
    function member(hid) {
      return allowed() && email() in
        get(/databases/$(database)/documents/households/$(hid)).data.memberEmails;
    }

    match /users/{uid} {
      allow read, write: if allowed() && request.auth.uid == uid;
    }

    match /households/{hid} {
      allow read: if allowed() && email() in resource.data.memberEmails;
      allow create: if allowed() && hid == request.auth.uid
        && request.resource.data.ownerId == request.auth.uid
        && request.resource.data.memberEmails == [email()];
      allow update: if allowed() && resource.data.ownerId == request.auth.uid
        && request.resource.data.ownerId == resource.data.ownerId;

      match /{collection}/{docId} {
        allow read, write: if member(hid)
          && collection in ['products', 'items', 'categories', 'locations', 'events'];
      }
    }
  }
}
```

- `allowlist` klient nemôže čítať ani zapisovať. Odmietnutie prístupu zisti z chyby `permission-denied`.
- Pri prvom prihlásení je ID domácnosti rovné `uid`. Najprv zapíš domácnosť, až potom predvolené kategórie a lokácie (pravidlá čítajú existujúci dokument). Inicializácia musí byť idempotentná.
- Testy pravidiel: cudzí používateľ, používateľ mimo allowlistu, člen, vlastník.

## 7. Synchronizácia a offline

- `initializeFirestore` s `persistentLocalCache` a `persistentMultipleTabManager`.
- Zoznamy cez `onSnapshot`. Načítaj aktívne položky a produkty, hľadaj a filtruj na klientovi.
- **V UI nečakaj na promise zápisu.** Offline sa vyrieši až po potvrdení servera. Chyby zachyť cez `.catch` a ukáž ich.
- Transakcie offline nefungujú. Použi `writeBatch` a `increment()`. Zmenu položky a záznam do `events` zapisuj v jednej dávke.
- Zobraz malý indikátor „offline“ alebo „čaká na synchronizáciu“ (`hasPendingWrites`).
- Zavolaj `navigator.storage.persist()`, ak je dostupné.

## 8. Obrazovky

Navigácia dole: **Inventár, Kategórie, História, Nastavenia**. Navrhuj najprv pre mobil (od 360 px), rešpektuj safe-area na iPhone, ciele dotyku aspoň 44 px.

**Inventár**
- Súhrn: počet položiek, počet končiacich sa, počet použitých lokácií.
- Sekcia „Spotrebovať ako prvé“: po dátume a končiace sa, zoradené FEFO.
- Zoznam s vyhľadávaním (názov, značka, kód; bez ohľadu na diakritiku), filtrami (kategória a lokácia súčasne) a triedením (dátum spotreby, názov, dátum pridania; bez dátumu na konci).
- Veľké plávajúce tlačidlo **Skenovať**, vedľa ručné pridanie.
- Prázdny stav s výzvou na prvé pridanie.

**Detail položky:** odpísať množstvo (rýchle voľby všetko, polovica, 1 ks, vlastné), označiť ako otvorené, vyhodiť, upraviť, zmazať s potvrdením. Po odpise a vyhodení ponúkni „Späť“.

**Kategórie:** správa kategórií a lokácií, počty položiek.

**História:** udalosti od najnovších po 50 kusov, filter typu.

**Nastavenia:** účet, odhlásenie, počet dní pre upozornenie (predvolene 7), export JSON/CSV, návod na pridanie na plochu (iPhone: Safari, Zdieľať, Pridať na plochu), informácia o zdroji dát Open Food Facts.

Stavy spotreby: po dátume (červená), do N dní vrátane dneška (oranžová), ostatné, bez dátumu. Farbu vždy doplň textom („o 3 dni“).

## 9. Pridávanie a rýchly režim

1. Sken kódu.
2. Hľadaj v lokálnom katalógu domácnosti.
3. Ak tam nie je, hľadaj v Open Food Facts.
4. Ak sa nenájde alebo si offline, otvor ručný formulár s predvyplneným kódom.
5. Ulož produkt do katalógu.
6. Zadaj dátum spotreby, počet balení, obsah, jednotku, lokáciu.
7. **„Uložiť a skenovať ďalší“** vráti kameru.

- Lokácia ostáva z predchádzajúceho pridania, kým ju nezmením. Počet balení začína vždy na 1 (zmena podľa spätnej väzby). Ak má produkt vlastné predvolené hodnoty, majú prednosť. Dátum spotreby sa neprenáša.
- Známy produkt: stačí dátum a uložiť.
- Dátum: rýchle voľby (+7 dní, +1 mesiac, +6 mesiacov, bez dátumu), natívny výber a písanie `DD.MM.RRRR` alebo `MM.RRRR` (posledný deň mesiaca).
- Domáce výrobky sa pridávajú ručne bez kódu. Ponúkni aj výber z existujúcich produktov.

## 10. Skener

- `getUserMedia` so zadnou kamerou, `<video playsinline muted autoplay>`.
- Formáty: `ean_13`, `ean_8`, `upc_a`, `upc_e`, `qr_code`.
- Kameru spusti po ťuknutí a vždy zastav všetky tracky pri odchode z obrazovky a skrytí appky.
- Detekuj približne 5 až 10 snímok za sekundu, nie súbežne. Po úspechu pípni alebo zobraz vizuálnu odozvu a ignoruj rovnaký kód, kým používateľ nepokračuje.
- WASM sa predvolene sťahuje z jsDelivr. **Hostuj ho s appkou** (import `.wasm?url` a `prepareZXingModule` s `locateFile`) a zaraď do precache, aby skener fungoval offline.
- UPC-A (12 číslic) doplň nulou na 13. Over kontrolnú číslicu.
- QR: ak obsahuje GS1 Digital Link, vytiahni GTIN. Inak ulož text ako kód. Odkaz z QR nikdy neotváraj automaticky.
- Vždy ponúkni ručné zadanie kódu. Ošetri zamietnuté povolenie kamery.
- Baterku ukáž iba vtedy, keď ju zariadenie podporuje.

## 11. Open Food Facts

```
GET https://world.openfoodfacts.org/api/v2/product/{code}.json
    ?fields=product_name,product_name_sk,brands,product_quantity,product_quantity_unit,image_front_small_url,categories_tags
    &app_name=domaci-inventar&app_version={verzia}
```

- Iba čítanie, volaj len pri neznámom kóde. Limit je 15 čítaní produktu za minútu na IP.
- Timeout 5 s. Nenájdený produkt (`status: 0` alebo 404), chyba siete ani limit nesmú zablokovať pridanie.
- Názov: `product_name_sk`, inak `product_name`. Všetko sa dá pred uložením upraviť.
- Kategóriu appka predvyplní podľa `categories_tags` z OFF, inak podľa názvu produktu (zmena podľa spätnej väzby); používateľ ju môže zmeniť. Dátum spotreby odtiaľ nikdy neber.
- Uveď zdroj (licencia ODbL).

## 12. PWA, iOS a hosting

- Manifest: `display: standalone`, `lang: sk`, ikony 192, 512, maskable a `apple-touch-icon`.
- Service worker: precache aplikácie; pri novej verzii výzva „Obnoviť“. Cesty `/__/*` vylúč z navigačného fallbacku, inak sa rozbije prihlásenie.
- `authDomain` nastav na `<project>.web.app` (rovnaká doména ako appka) a pridaj `https://<project>.web.app/__/auth/handler` do povolených redirect URI OAuth klienta.
- Vo fáze 0 vyskúšaj `signInWithPopup` aj `signInWithRedirect` v nainštalovanej appke na iPhone a nechaj to, čo spoľahlivo funguje.
- Android (zmena podľa spätnej väzby): popup aj redirect padajú na „missing initial state“, lebo návrat na `/__/auth/handler` Android otvorí v nainštalovanej appke. Na Androide preto tlačidlo Google Identity Services s FedCM a `signInWithCredential`; `https://<project>.web.app` musí byť v Authorized JavaScript origins OAuth klienta.
- Hosting: SPA rewrite na `index.html`, pre `index.html` a service worker `Cache-Control: no-cache`.
- Prihlásenie a kameru na telefóne testuj na ostrej `web.app` adrese. Lokálny vývoj beží na emulátoroch.

## 13. Fázy a akceptačné kritériá

**Fáza 0: overenie rizík**
Kostra, PWA, hosting, Google login, testovacia obrazovka so skenerom.
Hotovo: na iPhone aj Androide sa prihlásim z ikony na ploche, ostanem prihlásený po zatvorení a kamera prečíta bežné potravinové obaly. **Bez tohto nepokračuj.** Ak iOS zlyhá, navrhni riešenie a počkaj.

**Fáza 1: jadro inventára**
Pravidlá, allowlist, inicializácia domácnosti, ručné pridanie, zoznam, úprava, mazanie, kategórie, lokácie.
Hotovo: položka z jedného zariadenia sa objaví na druhom; offline zmena sa po pripojení zosynchronizuje; testy pravidiel prechádzajú.

**Fáza 2: skenovanie**
Katalóg, Open Food Facts, rýchly režim.
Hotovo: známy produkt pridám bez písania názvu; 12 produktov pridám za sebou bez návratu na hlavnú obrazovku.

**Fáza 3: spotreba**
FEFO, filtre, vyhľadávanie, triedenie, odpis, vyhodenie, „Späť“, história.
Hotovo: appka odpovie na tri otázky z kapitoly 1; čiastočný odpis sedí aj offline.

**Fáza 4: upozornenia v appke**
Stavy spotreby, nastavenie počtu dní, počítadlo.
Hotovo: po otvorení vidím, čo treba minúť.

**Fáza 5: ostré používanie**
Export, prázdne a chybové stavy, prístupnosť, tmavá téma, README s nasadením.
Hotovo: týždeň používania bez straty dát.

**Fáza 6 (voliteľná, iba na požiadanie): spoločná domácnosť**
Vlastník pridá e-mail člena do `memberEmails` (musí byť aj v allowliste). Appka nájde domácnosti cez `array-contains` na vlastný e-mail a umožní prepnutie.

## 14. Testy

- `domain/`: FEFO, hranice dátumov (dnes, včera, koniec mesiaca, priestupný rok), parsovanie dátumu, EAN kontrolná číslica a UPC-A, zoskupovanie, odpis (nikdy pod nulu, pri nule `consumed`; desatinné čísla bez chýb zaokrúhlenia).
- Pravidlá: emulátor Firestore.
- Komponenty: formulár pridania a filtre.
- Kameru testujem ručne; priprav mi krátky checklist.

## 15. Merané ukazovatele

Ukladaj `durationMs` od otvorenia formulára po uloženie. V Nastaveniach ukáž medián času pridania, počet položiek po dátume a podiel vyhodených udalostí. Žiadnu externú analytiku.

## 16. Kroky, ktoré robím ja (prevedieš ma nimi vo fáze 0)

1. Vytvoriť Firebase projekt na pláne Spark.
2. Zapnúť Authentication (Google) a Firestore (európsky región).
3. Zaregistrovať webovú appku a vložiť konfiguráciu do `.env.local`.
4. Spustiť `firebase login`.
5. Upraviť redirect URI v Google Cloud konzole.
6. Pridať e-maily do kolekcie `allowlist`.

Na emulátory treba Node.js a Javu; over ich prítomnosť na začiatku.
