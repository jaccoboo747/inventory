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
6. **OAuth redirect URI:** [Google Cloud console](https://console.cloud.google.com/apis/credentials) → vyber projekt → Credentials → OAuth 2.0 Client IDs → „Web client (auto created by Google Service)“ → **Authorized redirect URIs** → pridaj `https://<project-id>.web.app/__/auth/handler` → Save. V Authentication → Settings → Authorized domains musí byť `<project-id>.web.app` (býva tam automaticky).
7. **Nasadenie:**
   ```bash
   npm run deploy     # build + hosting + pravidlá + indexy
   ```
8. **Allowlist:** Firestore → Start collection `allowlist` → Document ID = e‑mail **malými písmenami** (napr. `jana.novakova@gmail.com`), bez polí. Pre každého používateľa jeden dokument.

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
