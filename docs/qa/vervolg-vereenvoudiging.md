# Vervolgproject: vier vereenvoudigingen die een omzetting van gegevens vragen

Op 2 december 2026 koos Justin uit de keuzelijst van de testronde (`rapporten/3D.md`) vier ingrepen om **uit te laten werken als vervolgproject**. Ze zitten bewust niet in PR #25: elk verandert hoe bestaande gegevens worden opgeslagen, en dat hoort los getest en los uitgerold te worden. Dit document beschrijft per onderdeel wat er voor de gebruiker verandert, wat er met de bestaande gegevens gebeurt, de volgorde en het risico. Er is nog niets gebouwd.

## Volgorde

1. **Contractstatus uitrekenen** – klein, raakt weinig, goede eerste stap.
2. **Inzetstatus uit de datums** – de grootste winst in de lijsten; heeft stap 1 niet nodig maar gebruikt dezelfde aanpak.
3. **Tarief via de historie** – los van 1 en 2; raakt beoordelen, indexatie en facturatie.
4. **Medewerkers en Inzetten samen** – alleen schermen; het laatst, als de statussen kloppen.

Elk onderdeel is een eigen PR met een eigen migratie. Tussen twee onderdelen kan productie gewoon draaien.

---

## 1. Contractstatus uitrekenen (3D: B5, B6)

**Nu.** Een contract heeft een status (concept, actief, verlopen, beëindigd) die met de hand wordt gezet. De app zet "verlopen" nooit zelf: een contract met een verstreken einddatum blijft "Actief" in de lijst (bevinding B-106). Daarnaast is er een beoordelingsstatus (te beoordelen, goedgekeurd, afgewezen): de app zet alleen "goedgekeurd", "afgewezen" wordt nergens gebruikt, en het label "Te beoordelen" op een contract leidt nergens heen.

**Wordt.**
- De lijst en de contractpagina tonen: *Loopt*, *Verlopen op dd-mm-jjjj* (einddatum voorbij) of *Beëindigd* (met de hand gezet, bv. opgezegd). "Concept" blijft als handmatige keuze.
- De beoordelingsstatus verdwijnt van het contract. Of een mail nog beoordeeld moet worden, staat in de Inbox.

**Bestaande gegevens.** `contracten.status = 'verlopen'` wordt niet meer geschreven; de waarde wordt berekend uit `einddatum` en `einddatumType`. Kolom `review_status` vervalt (alle rijen staan op goedgekeurd; controleer dat vóór de migratie op productie).

**Raakt.** `lib/db/schema.ts` (contracten), `app/(app)/contracten/**`, `lib/labels.ts`, `lib/rules/engine.ts` (gebruikt `reviewStatus` bij "contract opvragen"), de klantpagina.

**Risico.** Laag. Niets wat de gebruiker nu invult gaat verloren.

---

## 2. Inzetstatus uit de datums (3D: B4)

**Nu.** Vijf statussen: Actief, Verlengen, In contact, Contract afwachten, Beëindigd. De app behandelt de eerste vier als "lopend". "Verlengen" en "In contact" komen alleen uit de oude Excel-import of worden met de hand gekozen; niets in de app reageert erop. "Lopend" omvat ook inzetten die nog moeten beginnen, en een verstreken einddatum blijft "Actief".

**Wordt.** De app rekent de status uit en het statusveld verdwijnt uit het formulier:
- *Gepland* – startdatum in de toekomst (met "startdatum nog niet definitief" als dat vinkje aan staat);
- *Loopt*;
- *Einde verstreken* – einddatum voorbij en nog geen besluit;
- *Beëindigd* – besluit vastgelegd via het einde-blok.

Los daarvan een label *Contract ontbreekt* als er geen contract gekoppeld is. Het filter "Lopend" telt alleen wat echt loopt; "Gepland" wordt een eigen filter. De tegel "Lopende inzetten" op het Dashboard klopt dan ook.

**Bestaande gegevens.** Eén kolom blijft nodig: of de inzet met een besluit is beëindigd. De omzetting:
- `actief`, `verlengen`, `in_contact`, `contract_wachten` → niet beëindigd; de getoonde status volgt uit de datums.
- `in_contact` met een startdatum in het verleden: lijst vooraf aan Justin voorleggen (hoort die inzet te lopen of is hij nooit begonnen?).
- `verlengen`: als er geen open actie "Verlenging uitvragen" voor bestaat, wordt die bij de eerstvolgende dagelijkse run gewoon aangemaakt als de einddatum nadert; anders gebeurt er niets.
- `beeindigd` → beëindigd, met de bestaande einddatum.

Vooraf op productie tellen hoeveel inzetten er per status zijn en de twijfelgevallen als lijst tonen.

**Raakt.** `lib/db/schema.ts` (inzet_status), `lib/queries/inzetten.ts` (`LOPENDE_STATUSSEN`), `lib/rules/engine.ts`, `lib/tevredenheid/planning.ts`, `lib/facturatie/periodes.ts`, `components/app/status-badge.tsx`, inzetformulier en -lijst, maandoverzicht, Excel-import.

**Risico.** Middel. Wie "Verlengen" als geheugensteun gebruikte, raakt dat kwijt; dat zit daarna in de open actie of in de notitie. Veel code leest de status: alle plekken moeten in dezelfde PR mee, met tests per plek.

---

## 3. Tarief via de historie (3D: B3)

**Nu.** Het inzetformulier heeft "Uurtarief" en "Tarief geldig vanaf" als gewone velden; daarnaast bestaat de tariefhistorie. De twee kunnen uit elkaar lopen: bij veel inzetten staat een tarief maar "Nog geen historie" (B-100), en een tarievenbrief voor volgend jaar werd meteen het huidige tarief (B-069; dat laatste is in PR #25 al afgevangen).

**Wordt.**
- De inzet toont "€ 101,00 sinds 01-01-2025" als tekst, met een knop **Tarief wijzigen** (nieuw bedrag, ingangsdatum, reden).
- Het huidige tarief is altijd de laatste regel uit de historie met een ingangsdatum tot en met vandaag. Een toekomstig tarief staat erbij als "vanaf 01-01-2027: € 104,00 (gepland)".
- Indexatie, tarievenbrief en werkopdracht schrijven alleen nog historieregels.

**Bestaande gegevens.** Elke inzet zonder historie krijgt één beginregel (bedrag = huidig tarief, ingangsdatum = "tarief geldig vanaf", anders de startdatum, reden "initieel"). Inzetten waar het tarief op de inzet afwijkt van de laatste historieregel komen vooraf op een lijst; daar kiest Justin welke klopt. De kolommen `tarief` en `tarief_geldig_vanaf` op de inzet blijven eerst bestaan als kopie (worden bij elke wijziging meegeschreven), zodat lijsten en het maandoverzicht niet in één keer om hoeven; in een latere stap vervallen ze.

**Raakt.** `lib/inzetten/tarieven.ts` (`tariefStanden`, `activeerGeplandeTarieven` bestaan al), inzetformulier en `app/(app)/inzetten/actions.ts`, `lib/review/approve.ts` en `apply-indexatie.ts`, `lib/indexatie/verwerk.ts`, lijsten, maandoverzicht, conceptmails (tarief in de context).

**Risico.** Middel tot hoog: tarieven zijn de gevoeligste gegevens in de app. Daarom de tussenstap met de kopie, en vooraf een controlelijst op productie (aantal inzetten, aantal zonder historie, aantal met een afwijking).

---

## 4. Medewerkers en Inzetten samen (3D: M8)

**Nu.** De lijst Medewerkers is in de praktijk de lijst Inzetten per persoon. De detailpagina van een medewerker toont zijn inzetten, de reacties op het tevredenheidsformulier en "Uit dienst melden".

**Wordt.** Eén menu-item. Op Inzetten een schakelaar **Per inzet / Per medewerker**. De medewerkerpagina blijft bestaan en is bereikbaar via de naam. Het zoekveld vindt ook medewerkers die nu nergens zitten ("op de bank"), met een eigen filter daarvoor.

**Bestaande gegevens.** Geen omzetting.

**Raakt.** `components/app/sidebar-nav.tsx`, `app/(app)/inzetten/page.tsx`, `app/(app)/medewerkers/page.tsx`, `lib/inzetten/sort.ts`.

**Risico.** Laag, maar het is een gewoonte-verandering: wie een medewerker zoekt die nergens is ingezet, moet hem via het zoekveld of het filter vinden. Doen ná onderdeel 2, zodat "loopt / gepland / geen inzet" in de lijst klopt.

---

## Niet gekozen (ter herinnering, staat ook in de index)

Periode afronden/heropenen weghalen; oude facturatiekolommen verwijderen; einde en indexatie op één plek; tevredenheidsformulieren alleen via Acties; één veld Projectleider; contract kiezen uit een lijst. Deze blijven zoals ze zijn.
