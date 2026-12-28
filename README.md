# Domáci inventár potravín

PWA na znižovanie potravinového odpadu. Rýchlo odpovedá na tri otázky: **čo mám doma, kde to mám a čo mám spotrebovať ako prvé.**

- Prihlásenie cez Google, prístup iba pre e‑maily v `allowlist`.
- Synchronizácia medzi zariadeniami (Cloud Firestore) a plná funkčnosť offline.
- Skenovanie EAN/UPC/QR kamerou (ZXing WASM, funguje aj offline), dohľadanie v Open Food Facts.
- Rýchly režim „Uložiť a skenovať ďalší“, FEFO zoznam „Spotrebovať ako prvé“, čiastočný odpis, vyhodenie, „Späť“, história a export JSON/CSV.

Zadanie je v [CLAUDE.md](CLAUDE.md).

## Technológie

React 19 + TypeScript (strict) + Vite, React Router, CSS Modules, `vite-plugin-pwa` (Workbox), Firebase Auth (Google) + Firestore (perzistentná cache), Firebase Hosting, `barcode-detector` (ZXing WASM), Vitest + Testing Library + `@firebase/rules-unit-testing`.

Iba Firebase plán **Spark** (zadarmo): žiadne Cloud Functions ani Cloud Storage.

## Lokálny vývoj

Potrebuješ Node.js 22+ a **Java 25+** (pre emulátory Firebase).

```bash
npm install
npm run dev:emu      # emulátory Auth + Firestore + Vite na http://localhost:5173
```

Emulátor Auth zobrazí falošné Google prihlásenie. Prístup povolíš tak, že v Emulator UI (http://localhost:4000 → Firestore) vytvoríš dokument `allowlist/{tvoj-email}` (e‑mail malými písmenami, prázdny dokument). Alebo:

```bash
curl -X POST "http://127.0.0.1:8080/v1/projects/demo-inventar/databases/(default)/documents/allowlist?documentId=test@example.com" \
  -H "Authorization: Bearer owner" -H "Content-Type: application/json" -d '{"fields":{}}'
```

### Kontroly (musia prejsť pred každým commitom)

```bash
npm run typecheck
npm run lint
npm test             # doménová logika, komponenty, skener, Open Food Facts
npm run test:rules   # bezpečnostné pravidlá Firestore v emulátore
npm run build
```

## Nasadenie (jednorazové kroky)

1. **Firebase projekt:** v [Firebase console](https://console.firebase.google.com) vytvor projekt (plán Spark, Google Analytics netreba).
2. **Authentication:** Build → Authentication → Get started → Sign-in method → **Google** → Enable.
3. **Firestore:** Build → Firestore Database → Create database → **Production mode**, región v Európe (napr. `eur3` alebo `europe-west3`).
4. **Webová appka:** Project settings → Your apps → Web (`</>`) → zaregistruj (bez Hostingu v tomto kroku). Skopíruj konfiguráciu:
   ```bash
   cp .env.example .env.local
   ```
   Vyplň hodnoty. **`VITE_FIREBASE_AUTH_DOMAIN` nastav na `<project-id>.web.app`** (nie `firebaseapp.com`), aby prihlásenie fungovalo v nainštalovanej appke na iPhone.
5. **Firebase CLI:**
   ```bash
   npx firebase login
   cp .firebaserc.example .firebaserc   # a doplň project-id
   ```
6. **OAuth redirect URI:** [Google Cloud console](https://console.cloud.google.com/apis/credentials) → vyber projekt → Credentials → OAuth 2.0 Client IDs → „Web client (auto created by Google Service)“ → **Authorized redirect URIs** → pridaj `https://<project-id>.web.app/__/auth/handler` → Save. V Authentication → Settings → Authorized domains musí byť `<project-id>.web.app` (býva tam automaticky). V tom istom klientovi pridaj do **Authorized JavaScript origins** `https://<project-id>.web.app` a jeho Client ID vlož do `.env.local` ako `VITE_GOOGLE_CLIENT_ID`: na Androide sa prihlasuje tlačidlom „Prihlásiť sa cez Google“ od Googlu (FedCM), lebo návrat presmerovania na `/__/auth/handler` Android otvára v nainštalovanej appke a prihlásenie padá („missing initial state“).
7. **Nasadenie:**
   ```bash
   npm run deploy     # build + hosting + pravidlá + indexy
   ```
8. **Allowlist:** Firestore → Start collection `allowlist` → Document ID = e‑mail **malými písmenami** (napr. `jana.novakova@gmail.com`), bez polí. Pre každého používateľa jeden dokument.
9. **Spoločná domácnosť:** vlastník v appke otvorí Nastavenia → Členovia → Pozvať e‑mailom a pozvánku pošle cez zdieľanie. Pozvaný musí byť aj v `allowlist` (krok 8). Pri prvom prihlásení sa mu otvorí spoločný inventár; medzi vlastnou a spoločnou domácnosťou sa prepína v Nastaveniach.

Appka beží na `https://<project-id>.web.app`. Prihlásenie a kameru testuj na tejto adrese (kamera potrebuje HTTPS).

### Pridanie na plochu

- **iPhone:** otvor adresu v Safari → Zdieľať → Pridať na plochu.
- **Android:** v Chrome menu ⋮ → Inštalovať aplikáciu.

> `authDomain` musí zostať doména appky (`<project-id>.web.app`). Hosting posiela `X-Frame-Options: SAMEORIGIN`, takže pri inej doméne by sa pomocný iframe prihlásenia zablokoval.

Ak by na iPhone v nainštalovanej appke nefungovalo prihlásenie cez vyskakovacie okno, na prihlasovacej obrazovke ťukni „Nefunguje prihlásenie? Skúsiť presmerovanie“ (voľba sa zapamätá).

## Architektúra

```
src/
  app/          router, layout, session (auth + domácnosť), store (onSnapshot), preferencie
  features/     auth, inventory, add-item (formulár + rýchly režim), scanner, catalog (OFF),
                categories, history, settings
  domain/       čisté funkcie bez Firebase: dátumy, FEFO, expirácia, množstvá, EAN, zoskupovanie,
                vyhľadávanie, export, metriky (pokryté testami)
  data/         Firebase inicializácia a repozitáre; jediné miesto, ktoré volá Firestore
  i18n/sk.ts    všetky texty UI
  ui/           spoločné komponenty (Button, Sheet, Toast, Form, Page, Icon)
firestore.rules         bezpečnostné pravidlá (testy v tests/rules)
```

- **Offline:** `persistentLocalCache` + `persistentMultipleTabManager`. UI nečaká na promise zápisu; chyby sa zobrazia ako toast. Zmena položky a jej udalosť v histórii idú v jednej dávke (`writeBatch`), odpis používa `increment()`. Dávky majú najviac 10 zápisov (limit čítaní v pravidlách).
- **Bezpečnosť:** prístup iba pre overený Google účet v `allowlist`; pravidlá validujú tvar každého dokumentu, `byEmail` udalosti musí sedieť s prihláseným používateľom, udalosti sa nedajú meniť (zmazať iba vlastnú do 15 min. kvôli „Späť“). Produkčný build má Content‑Security‑Policy (obrázky iba z Open Food Facts, rámce iba z `authDomain`); odhlásenie zmaže lokálnu offline cache; odkazy z QR sa nikdy neotvárajú; CSV export je chránený proti vzorcom.
- **Skener:** WASM sa hostuje s appkou a je v precache, takže skenovanie funguje aj offline.
- **Open Food Facts:** iba čítanie, len pri neznámom kóde, timeout 5 s, limit 15 dopytov/min. Údaje: © Open Food Facts, licencia ODbL.

## Manuálny test kamery

Checklist: [src/features/scanner/CHECKLIST.md](src/features/scanner/CHECKLIST.md).

## Konektor pre Claude a ChatGPT (voliteľný, `mcp/`)

Malý server ([MCP](https://modelcontextprotocol.io), Cloudflare Workers, plán Free), cez ktorý Claude vidí a upravuje zásoby: „Čo mi expiruje tento týždeň?“, „Pridaj dva jogurty do chladničky“, „Navrhni večeru z toho, čo mám“. Funguje s Claude Free (1 vlastný konektor), Pro a vyššie, na webe, v desktope aj v mobilnej appke (aj hlasom). Je to jediná výnimka zo zásady „žiadny vlastný backend“.

**Nástroje:** `list_inventory` (filtre miesto, kategória, text, expirácia do N dní), `list_history` (história s presnými časmi, filtre od kedy a typ; na hromadné úpravy napr. „čo som ráno naskenoval“), `list_places_and_categories`, `search_products`, `add_items`, `update_item` (dátum, miesto, otvorené, množstvo), `update_product` (názov, značka, kategória), `consume_item`, `discard_item`, `delete_item` (omyl, nepočíta sa ako vyhodené). Zápisy majú rovnaký tvar ako v appke, takže sa objavia v zozname aj v histórii.

**Bezpečnosť:**
- Server nemá žiadne admin práva. Používateľ sa prihlási Googlom, server získa jeho vlastnú Firebase reláciu a Firestore volá s jeho ID tokenom, takže platia tie isté `firestore.rules` (allowlist, členstvo v domácnosti).
- Tokeny dostane iba Claude alebo ChatGPT: `ALLOWED_REDIRECT_HOSTS` (`claude.ai`, `claude.com`, `chatgpt.com`) sa kontroluje pri registrácii klienta aj na súhlasnej stránke.
- Súhlas sa pýta pre každého klienta zvlášť a je viazaný na prehliadač (knižnica `@cloudflare/workers-oauth-provider`). Používateľ si vyberie čítanie, prípadne aj zápis; bez zápisu Claude nástroje na zápis vôbec nevidí.
- Firebase relácia je v KV zašifrovaná kľúčom, ktorý má iba držiteľ tokenu. Odobratím konektora v Claude alebo vyradením z allowlistu sa prístup okamžite končí.

**Nasadenie (jednorazovo):**
1. Účet na [Cloudflare](https://dash.cloudflare.com/sign-up) (bez karty) a v Workers & Pages zvolená `workers.dev` subdoména.
2. V `.env.local` vyplň `MCP_PUBLIC_URL=https://spajzly-mcp.<subdoména>.workers.dev` a `MCP_GOOGLE_CLIENT_ID` (Firebase console → Authentication → Sign-in method → Google → Web SDK configuration → Web client ID).
3. Google Cloud console → Google Auth Platform → Clients → „Web client (auto created by Google Service)“ → Authorized redirect URIs → pridaj `https://spajzly-mcp.<subdoména>.workers.dev/callback`.
4. Nasadenie a tajný kľúč:
   ```bash
   cd mcp
   npm ci
   npx wrangler login
   npm run deploy
   npx wrangler secret put GOOGLE_CLIENT_SECRET   # Web client secret z kroku 2
   ```
5. V Claude: Nastavenia → Konektory → Pridať vlastný konektor → `https://spajzly-mcp.<subdoména>.workers.dev/mcp` → Pripojiť a prihlásiť sa Google účtom z appky.
6. V ChatGPT (plán s vlastnými MCP servermi): Nastavenia → Aplikácie → Pridať vlastný MCP server (prípadne najprv zapnúť Developer mode) → rovnaká adresa `/mcp`, overenie OAuth → prihlásiť sa Google účtom z appky. Zápisy ChatGPT pred vykonaním potvrdí s používateľom.

**Kontroly:** v `mcp/` `npm run typecheck`, `npm test`, `npm run test:emu` (zápisy aj celé OAuth prihlásenie proti emulátorom a ostrým pravidlám).
