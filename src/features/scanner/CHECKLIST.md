# Ručný test skenera (checklist)

Testuj na ostrej adrese `https://<projekt>.web.app` (kamera potrebuje HTTPS). Pri každom bode si zaškrtni iPhone (nainštalovaná appka z plochy) aj Android (Chrome, nainštalovaná appka).

| # | Krok | Očakávané | iPhone | Android |
|---|---|---|---|---|
| 1 | Otvor obrazovku Skenovať. | Kamera sa **nezapne sama**, vidno tlačidlo „Zapnúť kameru“ a „Zadať kód ručne“. | ☐ | ☐ |
| 2 | Ťukni „Zapnúť kameru“, povoľ prístup. | Spustí sa **zadná** kamera, vidno rámik s jemnou skenovacou čiarou. | ☐ | ☐ |
| 3 | Naskenuj bežný EAN-13 (napr. mlieko, konzerva). | Pípnutie (Android aj vibrácia), zelené bliknutie rámika, kód sa prenesie ďalej. | ☐ | ☐ |
| 4 | Drž ten istý kód pred kamerou ďalších 5 s. | Neohlási sa znova, kým nepokračuješ. | ☐ | ☐ |
| 5 | Pokračuj („Uložiť a skenovať ďalší“) a naskenuj iný produkt. | Kamera beží hneď, nový kód sa načíta. Ten istý kód sa dá po pokračovaní načítať znova. | ☐ | ☐ |
| 6 | Krátky EAN-8 (malé balenia, žuvačky). | Načíta sa 8-miestny kód. | ☐ | ☐ |
| 7 | UPC-A (americký produkt, 12 číslic). | Uloží sa ako 13 číslic s nulou na začiatku. | ☐ | ☐ |
| 8 | UPC-E (malý americký kód, 8 číslic). | Rozvinie sa na 13-miestny kód. | ☐ | ☐ |
| 9 | QR kód s odkazom (napr. `https://example.com`). | Odkaz sa **neotvorí**, text sa len prevezme ako kód. | ☐ | ☐ |
| 10 | QR s GS1 Digital Link (`https://id.gs1.org/01/…`). | Prevezme sa GTIN (13 číslic), nie celý odkaz. | ☐ | ☐ |
| 11 | Baterka v tme. | Tlačidlo baterky je vidieť **iba** ak ju zariadenie podporuje (iPhone ju v prehliadači väčšinou nemá); zapne/vypne svetlo. | ☐ | ☐ |
| 12 | Pri bežiacej kamere prepni na inú appku a vráť sa. | Indikátor kamery v stavovom riadku zhasne hneď po odchode; po návrate treba ťuknúť „Zapnúť kameru“. | ☐ | ☐ |
| 13 | Odíď zo skenera späť na Inventár. | Kamera sa vypne (zhasne indikátor). | ☐ | ☐ |
| 14 | Zamietni prístup ku kamere (alebo ho vypni v nastaveniach). | Zrozumiteľná správa s návodom (iPhone: Nastavenia → Safari → Kamera; Android: ikona pri adrese → Povolenia), funguje „Zadať kód ručne“. | ☐ | ☐ |
| 15 | „Zadať kód ručne“: napíš `5901234123457` a potvrď. | Kód sa použije rovnako ako naskenovaný; prepínač „Písmená/Číslice“ mení klávesnicu. | ☐ | ☐ |
| 16 | Zadaj kód s chybnou poslednou číslicou (napr. `5901234123458`). | Kód prejde ďalej s upozornením „Kontrolná číslica nesedí“. | ☐ | ☐ |
| 17 | Raz otvor appku online, potom zapni režim lietadlo, zatvor a otvor appku. Skenuj. | Skener funguje offline (WASM je v cache); Open Food Facts sa nevolá, otvorí sa ručný formulár s kódom. | ☐ | ☐ |
| 18 | Skenuj zle osvetlený / pokrčený obal. | Do pár sekúnd načíta, alebo ostáva ručné zadanie; appka nezamrzne, telefón sa neprehrieva. | ☐ | ☐ |
| 19 | 12 produktov za sebou (rýchly režim). | Bez návratu na hlavnú obrazovku, kamera po každom uložení hneď beží. | ☐ | ☐ |
| 20 | Tmavý režim systému. | Ovládacie prvky sú čitateľné, rámik a tlačidlá majú dostatočný kontrast. | ☐ | ☐ |

Poznámky: iPhone v nainštalovanej appke sa môže pýtať na kameru pri každom spustení — to je správanie iOS, nie chyba appky. Ak pípnutie nie je počuť, skontroluj prepínač ticha na iPhone.
