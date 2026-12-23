# Vormgeving naar Condor, in de kleuren van CI-Engineers (december 2026)

Bron van waarheid voor hervatten. Lees dit bestand en ga verder bij de eerste stap die niet `klaar` is.

## Aanleiding (Justin, 16 december)

"Kijk naar de vormgeving van Condor. Ik vind dat een fijne vormgeving van hun app. Kan je dat toepassen in onze eigen kleuren." Keuze: eerst een voorbeeld, daarna de rest; en functiesuggesties naar Condor als voorstel.

## Wat we van Condor overnemen

- Donkere balk bovenaan over de volle breedte met het logo; links een smalle menubalk met alleen iconen, uit te klappen.
- Licht getinte achtergrond met witte vlakken en dunne randen, weinig schaduw.
- Paginatitel met daaronder de weergaven als tabs in tekst, met een dikke streep onder de actieve tab.
- Werkbalk boven een lijst: zoekveld met vergrootglas, filters, knoppen.
- Tabellen met ruime regels, vette koppen, geen verticale lijnen, lichte tint onder de muis; status als gevuld label.

## Onze kleuren en letters (van ci-engineers.com)

| Wat | Waarde | Waar |
|---|---|---|
| Hoofdkleur | donkergrijs `#1F2124` | balk bovenaan, koppen, hoofdknoppen |
| Accent | oranje `#FF7A14` | logo, actieve tab, actief menu-item, tellers, focusrand |
| Achtergrond pagina | lichtgrijs `#F5F5F5` | `--page`; vlakken en invoervelden blijven wit |
| Koppen | Space Grotesk | `--font-heading` |
| Tekst | Instrument Sans | `--font-sans` |

Oranje staat nergens als tekst op wit en er staat geen witte tekst op oranje (contrast te laag). Nagerekend: alle tekst minstens 4,8 op 1 (witte tekst op de labels 4,8 tot 7,1; grijze tekst 5,5 tot 6,3; donker op oranje 6,2).

## Stappen

| # | Stap | Status |
|---|---|---|
| B1 | Kleuren en letters (`app/globals.css`, `app/layout.tsx`) | klaar |
| B2 | Kader: balk bovenaan, menubalk links (smal of uitgeklapt, keuze in cookie `menu`), telefoon houdt het menupaneel (`app/(app)/layout.tsx`, `components/app/zijbalk.tsx`, `sidebar-nav.tsx`, `mobiel-menu.tsx`, `logo.tsx`, `lib/menu-cookie.ts`) | klaar |
| B3 | Paginakop met tabs (`components/app/page-header.tsx`, `tekst-tabs.tsx`) | klaar |
| B4 | Voorbeeld lijst: Inzetten (werkbalk, tabel, gevulde statuslabels; `components/ui/table.tsx`, `components/app/status-badge.tsx`) | klaar |
| B5 | Voorbeeld detailpagina: één inzet (strook met medewerker, klant, contract, opzegtermijn, indexatie) | klaar |
| B6 | Controles: typecheck, lint, tests, build, rooktest 19 van 19, volledige eindcontrole, schermafbeeldingen 1440 en 390 px | klaar, opnieuw gedraaid na het binnenhalen van `main` met PR #30 (`22e24aa`): 86 testbestanden, 604 tests, typecheck, lint en build schoon; rooktest 19 van 19; eindcontrole exit 0 met 0 consolefouten, zie `rapporten/eindcontrole-2026-12-16-vormgeving.log` |
| B7 | Eigen branch `claude/vormgeving-condor` (keuze van Justin, los van PR #30), concept-PR, schermafbeeldingen en preview-link naar Justin. PR #30 is gemerged en `main` is binnengehaald | klaar: concept-PR #31 met preview; wacht op de reactie van Justin |
| B8 | Justin (23 december): "Overige schermen ook". Zelfde branch en PR, in golven hieronder | klaar |

### B8 in golven

Vaste regel: geen wijziging in gegevens, regels, teksten, knoppen of volgorde. Dat wordt gemeten: van 47 pagina's is vóór de start een afdruk gemaakt (teksten, links, knoppen, velden, testids) die na elke golf vergeleken wordt.

| Golf | Wat | Status |
|---|---|---|
| 1 | Gedeelde bouwstenen: `components/app/werkbalk.tsx` (Werkbalk, ZoekVeld, KeuzeVeld, WerkbalkTelling), `kenmerken.tsx` (strook op detailpagina's), `sectie-kop.tsx`, `StatusLabel` en `EnqueteStatusBadge` in `status-badge.tsx`, contractstatus als gevuld label, tabellen in een kaart lopen tot de rand, keuzevelden dezelfde rand als invoervelden. Inzetten staat op deze bouwstenen | klaar |
| 2a | Contracten, Klanten, medewerkerpagina (lijst en detail) | klaar |
| 2b | Inbox en de beoordeelschermen | klaar |
| 2c | Dashboard, Acties, conceptmail | klaar |
| 2d | Facturatie, Klanttevredenheid, Instellingen, inlogscherm | klaar |
| 2e | Centraal rechtgezet: knoplinks met variant `outline` hadden geen zichtbare rand (`buttonVariants` in `components/ui/button.tsx`), keuzevelden even hoog als invoervelden, vinkjes in de hoofdkleur. Beoordeelschermen delen `app/(app)/inbox/[id]/stijl.ts` | klaar |
| 3 | Controles: vergelijking met de nulmeting, typecheck, lint, tests, build, rooktest, eindcontrole, schermafbeeldingen, onafhankelijke hertest | klaar: 47 pagina's zonder overloop of consolefouten op 1440 en 390 px, alleen bedoelde verschillen; 604 tests, typecheck, lint en build schoon; rooktest 19 van 19; eindcontrole exit 0 met 0 consolefouten (`rapporten/eindcontrole-2026-12-23-vormgeving.log`) |
| 3b | Onafhankelijke hertest: geen verschil in werking. Hersteld: focusrand op de tabs, vaste balk over een veld bij een foutmelding (`scroll-padding-top` in `app/globals.css`), kolom Opmerking bij Facturatie op tablet. Eindcontrole stap 3 en 4 hangen niet meer af van de datum | klaar |

## Bekend

- Het logo is nagetekend (zeshoek met "CI"): het logo van de site heeft een witte achtergrond. Vraag aan Justin: een logo zonder achtergrond of in wit.
- De rand van invoervelden is lichter dan 3 op 1 ten opzichte van wit (was al zo, nu iets donkerder).
- Brede tabellen (Klanten, Alle periodes) schuif je op een telefoon opzij binnen het vlak; was al zo.
- Gedrag dat al zo was en niet bij de vormgeving hoort: "Nieuw tarief" bij indexatie toont een punt in plaats van een komma; in één uitleg bij een actie staat de ruwe waarde "einde_opdracht".

## Functiesuggesties naar Condor (voorstel, niet gebouwd)

1. Tabs op de inzet- en contractpagina (gegevens, tarief en looptijd, acties, documenten, historie).
2. Planbord: tijdbalk per medewerker met inzetten, einddata en verlengingen.
3. Mijlpalen per contract: einddatum, uiterste opzegdatum en indexatiemoment op één lijn.
4. Dashboard met grafieken: aflopende inzetten per maand, open acties per soort, tariefontwikkeling.
5. Documenten bij contract en inzet: de brief of het contract uit de mail direct openen.
6. Historie-tab: wie wat wanneer wijzigde (het auditlog bestaat al).
7. Downloaden naar Excel vanaf elke lijst, met het filter dat aan staat.
8. Volledigheid per klant als ring: deel van de inzetten met contract, tarief en einddatum compleet.
