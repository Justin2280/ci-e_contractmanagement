# Testronde november 2026: integriteit, soundness en gebruiksgemak

Voortgangsindex. **Hervatten:** lees dit bestand en ga verder bij het eerste onderdeel dat niet `klaar` is. Fix-agents werken op een eigen branch (`qa-fix/…`) in een worktree en committen daar; de orchestrator neemt hun commits over op de PR-branch (cherry-pick), draait de volledige controle en zet de bevindingen op `gefixt`. Staat een fix-onderdeel op `bezig` en bestaat de branch met commits, neem die dan eerst over. Na elke golf wordt dit bestand bijgewerkt, gecommit en gepusht.

- Branch: `claude/contract-management-automation-7rcynv` (gestart vanaf `main` na merge van PR #24)
- Orchestrator: Fable. Subagents: Opus (audits, 3D, fixes) en Sonnet (browsertests 3A–3C, hertest).
- Maatstaf voor eenvoud (Justin): *"de facturatiemodule is onnodig ingewikkeld; je wilt gewoon afvinken of iemand is gefactureerd."*

## Golven

| Golf | Onderdeel | Wie | Status |
|---|---|---|---|
| 0 | Branch vanaf main, nulmeting, harness, rooktest | orchestrator | klaar |
| 0b | Facturatie vereenvoudigen (afvinken, urenbon-actie weg) | orchestrator | klaar |
| 1A | Module klanttevredenheid: data-integriteit, migraties | Opus | klaar (rapport: `rapporten/1A.md`) |
| 1B | Module klanttevredenheid: logica en randgevallen | Opus | klaar (rapport: `rapporten/1B.md`) |
| 2A | Regels, acties, indexatie, herinneringen | Opus | klaar (rapport: `rapporten/2A.md`) |
| 2B | Intake, review, contracten, facturatie, Excel-import | Opus | klaar (rapport: `rapporten/2B.md`) |
| 2C | Toegang en veiligheid (server actions, API-routes, uploads) | Opus | klaar (rapport: `rapporten/2C.md`) |
| 3A | Browser: klanttevredenheid van begin tot eind | Sonnet | klaar (rapport: `rapporten/3A.md`) |
| 3B | Browser: dashboard, inzetten, medewerkers, klanten, contracten | Sonnet | klaar (rapport: `rapporten/3B.md`) |
| 3C | Browser: inbox/beoordelen, acties, facturatie, instellingen | Sonnet | klaar (rapport: `rapporten/3C.md`) |
| 3D | Eenvoud en helderheid van de hele UI (dubbelingen, één bron van waarheid, één weg per taak) | Opus | klaar (rapport: `rapporten/3D.md`) |
| 4A | Fixes klanttevredenheid (branch `qa-fix/tevredenheid`, 6 commits): B-003 t/m B-038, B-059, B-088, B-090, B-092, B-094 | Opus | klaar: overgenomen op de PR-branch (2 dec) |
| 4B | Fixes toegang en veiligheid (branch `qa-fix/veiligheid`, 6 commits): B-001, B-058, B-060 t/m B-064 | Opus | klaar: overgenomen op de PR-branch (2 dec) |
| 4C | Fixes regels, indexatie, datums (B-039 t/m B-057, B-103, B-112 indexatie-deel, B-116 dubbel verwerken); branch `qa-fix/regels` (4 commits) | Opus | klaar: overgenomen op de PR-branch (2 dec); 303 tests groen |
| 4D | Fixes beoordelen, intake, tarieven, facturatieregels (B-065 t/m B-085, B-112 t/m B-115, B-119, B-100, B-102 logica); branch `qa-fix/beoordelen` (5 commits) | Opus | klaar: overgenomen op de PR-branch (2 dec); 347 tests groen, rooktest 18/18 |
| 4E-1 | Schermen Dashboard, Acties, menu: B-111, B-098, B-087, B-116 (toewijzen), klanttevredenheid in een apart venster, één kaart per inzet (M3), dubbele actiesoorten (D8/W5), tegels klikken door, menuvolgorde; branch `qa-fix/schermen-acties` (4 commits) | Opus | klaar: overgenomen op de PR-branch (2 dec); 362 tests groen; Acties van 18 kaarten/56 knoppen naar 9/35 |
| 4E-2 | Schermen Facturatie (F1, F3, F4), Inzet (M1, R11, B-099, B-105, B-106), meldingen en notatie (B-104, B-097, B-110, B-089), Klanten/Contracten/Instellingen/Klanttevredenheid (D9, M7, M2, M5, D7, M6, B-091, B-093, B-107); branch `qa-fix/schermen-overig` (4 commits) | Opus | klaar: overgenomen op de PR-branch (2 dec); 398 tests groen, build en rooktest 18/18 |
| 4E-3 | Nabeurt: toelichtingen van acties in gewone notatie, geen tweede "Contract opvragen" (D8), bevestiging uit dienst (B-102), Inbox (W7/R10, B-119, W3); branch `qa-fix/nabeurt` (5 commits). Door de orchestrator: B-100 handmatig opslaan, B-081 contract bijwerken, B-101, correctie-actie in gewone notatie | Opus + orchestrator | klaar: overgenomen op de PR-branch (2 dec); 411 tests groen, build en rooktest 18/18 |
| 4F | Keuzelijst voor Justin uit 3D | orchestrator | klaar (besluiten van 2 december staan onderaan) |
| 4G | Vervolgproject uitschrijven (`docs/qa/vervolg-vereenvoudiging.md`): B3, B4, B5/B6, M8 | orchestrator | klaar |
| 5a | Hertest door drie Sonnet-agents op commit 3d74ae5 (eigen worktree, verse database, geen codewijzigingen). Rapporten: `rapporten/hertest-A.md` (klanttevredenheid, toegang), `hertest-B.md` (regels, beoordelen, intake), `hertest-C.md` (schermen) | Sonnet | klaar (2 dec): 1 bevinding nog stuk (B-001, daarna gefixt), enkele deels; geen regressies, geen consolefouten |
| 5b | Punten uit de hertest gefixt (orchestrator + Opus-agent `qa-fix/hertest-c`, 6 commits); eindcontrole door de orchestrator in de draaiende app met `docs/qa/harness/eindcontrole/run.sh` (uitvoer: `rapporten/eindcontrole-2026-12-02.log`); PR-beschrijving; slotrapport | orchestrator + Opus | klaar (2 dec): 73 testbestanden, 420 tests, build, rooktest en eindcontrole groen |

## Eindstand (2 december 2026) — alle golven klaar

- Controle op de definitieve versie: typecheck en lint schoon; 73 testbestanden, 420 tests geslaagd; `DATABASE_URL="" pnpm build` geslaagd; eindcontrole van begin tot eind in `next dev` op een verse testdatabase zonder fouten en zonder consolefouten (uitvoer in `rapporten/eindcontrole-2026-12-02.log`).
- 120 bevindingen: 102 gefixt en onafhankelijk hergetest, 7 gefixt (na de hertest of met een kanttekening), 8 deels (bewuste keuze of vervolgproject), 2 niet gedaan (laag), 1 geen probleem. Alle 6 blokkerende en alle 29 hoge zijn gefixt.
- Bij de eindcontrole zelf nog gevonden en gefixt: een opgeslagen concept dat je zelf vanuit Outlook verstuurt was zonder mailkoppeling niet als verstuurd vast te leggen (de app zou het nooit opvolgen).
- Opnieuw draaien: `docs/qa/harness/eindcontrole/run.sh <werkmap> [poort]`.
- Bewust niet gedaan (zie het slotrapport in de PR): beoordeelformulier van een overeenkomst inkorten (M4), filter "loopt af binnen 90 dagen" en kruimelpad (B-108), Bewakingsregels verder inkorten (B-118), een contractmail die als antwoord in een tevredenheidsthread komt (B-031), xlsx zonder patch (B-064), en de vier onderdelen van `vervolg-vereenvoudiging.md`.
- Lokaal niet te testen: echt mailen en Outlook-concepten (Graph), het taalmodel, de echte Power Automate-mail, "vooraf ingevulde antwoorden" in Forms, Entra-aanmelding met tenantcontrole.

## Stand na het overnemen van 4E-3 (2 december 2026) — golf 4 is hiermee klaar

- typecheck en lint schoon; 72 testbestanden, 411 tests geslaagd; build geslaagd; rooktest 18 van 18.
- Nieuw in het logboek: `email.genegeerd` en `email.teruggehaald`. Geen migratie.
- Blijft liggen (bewust, staat in het slotrapport): beoordeelformulier van een overeenkomst nog ~35 velden (M4/3C-F19); de indexatietabel in de Inbox is op 390 px een tabel die binnen zijn kader scrolt; een planningsmail kan iemand aan zijn inzet bij een andere klant koppelen (`lib/review/planning-proposal`, de beoordelaar ziet en kiest dat zelf); geen bevestiging bij "Negeren" ("Terughalen" staat in beeld).
- Volgende stap: golf 5 (hertest door Sonnet-agents per gebied, daarna de eindcontrole door de orchestrator).

## Stand na het overnemen van 4E-2 (2 december 2026)

- typecheck en lint schoon; 69 testbestanden, 398 tests geslaagd; build geslaagd; rooktest 18 van 18. Door de orchestrator in de browser bekeken: Facturatie, Inzetten, inzetformulier, Nieuwe inzet, Instellingen, Klanttevredenheid; geen consolefouten.
- Conflicten bij het overnemen: `inzetten/actions.ts` (bedrag lezen met `parseBedrag` én tarief > 0 uit 4D behouden) en `klanten/**` (de versie van 4E-2 genomen; de e-mailvalidatie uit 4D zit er ook in, test `regels-medewerkers-excel` groen).
- Door de orchestrator erbij: "Nieuwe inzet" gebruikt dezelfde medewerkerherkenning als de Inbox (`lib/review/medewerker.ts`; de eigen helper van 4E-2 is weg); B-100 handmatig tarief; B-081 contractdatums.
- Nieuw: `/facturatie` opent de lopende periode, het overzicht staat op `/facturatie/overzicht`. Afgeronde periodes tellen niet mee in de melding "staan nog n mensen open". Instellingen ging van 6996 naar 1624 px; inzetformulier van 20 naar 12 velden in beeld; contractformulier van 30 naar 12.
- Klein, voor de hertest: op `/inzetten` valt bij 1400 px de statusbadge "Contract afwachten" net buiten de tabel (tabel scrolt binnen zijn kader); B-101 (keuzelijsten bij klant wisselen op een inzet) is nog niet opgepakt.

## Stand na het overnemen van 4E-1 (2 december 2026)

- typecheck en lint schoon; 62 testbestanden, 362 tests geslaagd. Door de orchestrator in de browser bekeken (1400 en 390 px): geen consolefouten, geen zijwaarts scrollen.
- Klanttevredenheid staat in een eigen blok op Dashboard en Acties, met een eigen badge in het menu en een eigen kopje in de wekelijkse mail; de tegel en de badge "Acties" tellen alleen gewone acties.
- Bewuste afwijkingen: toewijzen gaat per kaart (alle acties van die inzet), niet per actie; de lijst "Wacht op beoordeling" is van het Dashboard af (de tegel leidt naar de Inbox); een verstuurde mail blijft op de kaart van zijn inzet staan.
- Nog open (naar 4E-3): toelichtingen van acties tonen ISO-datums en bedragen met een punt ("liep tot 2026-11-22", "€ 118.00"); die tekst komt uit `lib/rules`.

## Stand na het overnemen van 4D (2 december 2026)

- typecheck en lint schoon; 60 testbestanden, 347 tests geslaagd; build geslaagd; rooktest 18 van 18 pagina's.
- Geen migratie. `naam_genormaliseerd` van medewerkers krijgt bij gebruik een nieuwe vorm (achternaam, tussenvoegsel, voornaam); bestaande waarden blijven geldig tot ze worden bijgewerkt.
- Botsing 4C/4D opgelost door de orchestrator: 4C slaat een lager tarief over, 4D liet de beoordelaar zo'n regel aanvinken. Nu stuurt het scherm per regel `verlagingAkkoord` mee en past de server een lager tarief alleen dan toe (test in `tests/tarieven-historie.test.ts`).
- Gedrag dat verandert voor de beoordelaar: bij alleen dezelfde achternaam of meerdere kandidaten moet je de medewerker kiezen; een klant wordt niet meer voorgeselecteerd op één gedeeld woord of een afkorting zonder alias; een mail is één keer goed te keuren; een genegeerde mail eerst "Terughalen"; een bestaand contract toont "nu X → wordt Y" en overschrijft niets vanzelf; een tarief met een ingangsdatum in de toekomst blijft "gepland".
- Nog open uit 4D (naar 4E-3): handmatig opslaan van een inzet schrijft de tariefhistorie nog niet via `legTariefVast` (B-100); `updateContract` controleert einddatum ≥ startdatum nog niet (B-081); de PDF-grens voor het taalmodel is 20 MB.

## Stand na het overnemen van 4C (2 december 2026)

- typecheck en lint schoon; 55 testbestanden, 303 tests geslaagd.
- Geen migratie. Nieuwe sleutels in `instellingen`: `reminder:ronde`, `maandoverzicht:laatste`.
- "Vandaag" is nu overal de Nederlandse datum (Europe/Amsterdam).

## Stand na het overnemen van 4A en 4B (2 december 2026)

- `pnpm typecheck` en `pnpm lint` schoon; `pnpm test`: 49 bestanden, 262 tests geslaagd; `pnpm build` geslaagd; rooktest 18 van 18 pagina's.
- Next.js 16.4.6. Let op: `next dev`/`next build` stopt bij een versie met een bekend lek één keer met een melding; daarom is de upgrade naar de nieuwste patch nodig om de testserver te kunnen starten.
- Twee tests waren afhankelijk van de datum van vandaag of van het oude instellingenformulier; die zijn aangepast.

## Stand na golf 0 (11 november 2026)

- `pnpm typecheck`: schoon. `pnpm lint`: schoon. `pnpm test`: 42 bestanden, 192 tests geslaagd. `pnpm build`: geslaagd.
- Rooktest (`docs/qa/harness/rooktest.cjs`): 18 van 18 pagina's laden zonder HTTP-, console- of netwerkfouten op de testdatabase.
- Facturatie in de browser gecontroleerd: vinkje *Gefactureerd* slaat direct op (geen Opslaan-knop meer op de pagina), blijft staan na herladen, teller in de kop loopt mee ("1 van 7 gefactureerd"); opmerking slaat op bij Enter/verlaten.

## Omgeving opnieuw opzetten

```bash
pnpm install --frozen-lockfile
docs/qa/harness/setup.sh <databasemap> <poort>      # verse testdatabase + next dev (ingelogd als j.deweert@ci-engineers.com)
node docs/qa/harness/rooktest.cjs http://localhost:<poort> [map-voor-screenshots]
```

- `docs/qa/harness/seed.ts`: verzonnen maar realistische stand (6 klanten, 9 medewerkers, 5 contracten, 9 inzetten in alle statussen, acties, 13 periodes met facturatieregels, tevredenheidsuitnodigingen en -reacties). `pnpm seed:demo` voegt 6 inbox-items toe om te beoordelen.
- PGlite laat één proces per databasemap toe en `next dev` één server per checkout: elke browser-agent werkt in een eigen git-worktree met eigen databasemap en poort.
- `NODE_USE_ENV_PROXY=1` is nodig om vanuit Node bij CBS en Microsoft Forms te komen (staat in `setup.sh`).

## Wat lokaal niet te testen is (open risico's)

| Onderwerp | Waarom niet | Wat Justin bij eerste gebruik controleert |
|---|---|---|
| Echt mailen / Outlook-concept | geen Graph-sleutels in de testomgeving | eerste uitnodiging: komt hij aan, staat de gedeelde mailbox in Reply-To |
| LLM-stappen (classificatie, extractie, antwoord lezen) | geen Anthropic-sleutel; getest met vaste uitkomsten | eerste echte antwoord op een uitnodiging |
| JSON van Power Automate | flow bestaat nog niet; aannames (geen antwoord-ID in de JSON, datumformaat, HTML→tekst) staan in `rapporten/1B.md` | eerste reactie via de flow: verschijnt hij op Klanttevredenheid, gekoppeld aan de juiste uitnodiging |
| Vooraf invullen in Forms | instelling staat uit in het formulier | na aanzetten: opent de link met medewerker/project/organisatie ingevuld |

## Bevindingen

In orde bevonden door 2C: alle 45 server actions roepen `requireUser()` aan vóór lezen/schrijven; de vier route handlers zijn beveiligd (ook `/api/files/[id]`); gewone gebruiker kan zichzelf geen admin maken; dev-bypass en cron zonder secret staan op Vercel dicht; SQL geparametriseerd; geen geheimen in repo of client-bundel.

Status: `gevonden` → `bevestigd` → `gefixt` → `hertest`, of `voorgelegd` / `geen probleem`.
Ernst: blokkerend / hoog / middel / laag / smaak.

| ID | Ernst | Gebied | Bevinding | Bron | Status | Commit |
|---|---|---|---|---|---|---|
| B-001 | middel | Klanttevredenheid | Excel-upload staat 10 MB toe, maar server actions zijn begrensd op 4 MB (`next.config.ts`): een bestand tussen 4 en 10 MB faalt zonder nette melding. | orchestrator, 2C-7 | gefixt na de hertest: de browser weigert een te groot bestand met een melding (hertest A vond nog een kaal foutscherm) | c82e61f |
| B-002 | laag | Testomgeving | Vanuit Node komt de app alleen bij CBS/Forms met `NODE_USE_ENV_PROXY=1`; geldt alleen voor deze testomgeving, niet voor Vercel. | orchestrator | geen probleem | |
| B-003 | blokkerend | Klanttevredenheid | Antwoord op het jaarlijkse formulier wordt alleen op het onderwerp herkend, en dat is voor alle klanten gelijk: een antwoord van klant B wordt bij klant A verwerkt (verkeerde ontvanger, vinkje jaarlijks verhuist). | 1A-1, 1B-1, 2C-3, aangetoond (geldt ook voor twee uitnodigingen met hetzelfde medewerkeronderwerp) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-004 | hoog | Klanttevredenheid | Jaarlijkse datum wordt niet echt gevalideerd ("02-29", "13-40"): met 02-29 faalt de hele planning ~37 dagen per jaar, ook voor medewerkerformulieren. | 1A-2, 1B-16, 3A-5, aangetoond (veld is MM-DD terwijl de rest van de app DD-MM toont; "15-01" wordt stil omgedraaid getoond; regex-foutmelding in beeld) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-005 | hoog | Klanttevredenheid | Faalt het verwerken van een formulierreactie halverwege, dan is de reactie daarna "al ingelezen" en blijft hij voorgoed los van uitnodiging, klant en medewerker. | 1A-3, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-006 | hoog | Klanttevredenheid | Wordt de startdatum van een inzet gecorrigeerd, dan ontstaat een tweede open uitnodiging voor dezelfde inzet. | 1A-4, 1B-8, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-007 | hoog | Klanttevredenheid | Doorverwijzing "mail Jan Peters, jan.peters@…" komt uit bij bestaand contact "Jan de Vries" (naam-match op één woord); het opgegeven adres gaat verloren. | 1A-5, 1B-9, aangetoond (ook: bestaand contact krijgt e-mail/rol van een ander; nieuw adres van bekend contact genegeerd) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-008 | middel | Klanttevredenheid | Uitnodiging zonder actie (en actie zonder uitnodiging) als de twee inserts niet samen slagen; geen concept mogelijk, nooit "geen reactie". | 1A-6, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-009 | middel | Klanttevredenheid | Status van actie en uitnodiging lopen uiteen: actie handmatig afgerond laat de uitnodiging open; heropenen + versturen na een ingevuld formulier maakt er "geen reactie" van. | 1A-7, 1B-11, aangetoond (afgeronde/genegeerde acties laten de uitnodiging open, die blijft meedoen bij herkenning op onderwerp) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-010 | middel | Klanttevredenheid | Na een doorverwijzing zonder e-mailadres telt de eerste mail aan de nieuwe persoon als herinnering → te vroeg "geen reactie". | 1A-8, 1B-7, aangetoond (de nieuwe persoon krijgt ook de herinneringstekst) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-011 | middel | Klanttevredenheid | Inzet verhuist naar een andere klant: uitnodiging, actie en projectleider blijven bij de oude klant; reactie en nieuw contact komen bij de oude klant. | 1A-9, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 33bfcb1 |
| B-012 | middel | Klanttevredenheid | Excel-import van oude reacties zonder uitnodiging "leert" ervan: maakt contacten aan en kan de vaste ontvanger / het vinkje jaarlijks overschrijven. | 1A-10, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-013 | middel | Klanttevredenheid | Antwoord op de interne vraag "wie is je projectleider" landt bij de inzet van een collega op hetzelfde project (zelfde onderwerp). | 1A-11, 1B-13, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-014 | middel | Klanttevredenheid | Na "Als concept in mijn Outlook" kan nergens worden vastgelegd dat de mail verstuurd is: uitnodiging blijft "klaar", geen opvolging. | 1A-12, 1B-12, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-015 | laag | Klanttevredenheid | Alleen een voornaam in het formulier kan aan de uitnodiging van een naamgenoot koppelen als de organisatie niet herkend wordt. | 1A-13 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid c03cee4 |
| B-016 | laag | Klanttevredenheid | Scores niet begrensd (aanbeveling buiten 0–10, sterren > 5); een uitschieter laat de Excel-import halverwege stoppen. | 1A-14 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-017 | laag | Klanttevredenheid | Opnieuw verwerken van een half toegepast antwoord: mail valt door naar de contractverwerking; notitie/logboek dubbel. | 1A-15 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-018 | hoog | Klanttevredenheid | Ontvanger wordt alleen bij het klaarzetten bepaald; een later aangevinkt contact of gekozen projectleider wordt niet opgepakt in het concept. | 1A-16, 3A-4, in de browser gezien (gekozen projectleider komt niet in uitnodiging/concept; ernst → hoog) | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-019 | laag | Klanttevredenheid | "Als concept in mijn Outlook" legt de ontvanger al vast als projectleider terwijl er nog niets verstuurd is. | 1A-17 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-020 | laag | Klanttevredenheid | Dezelfde reactie kan dubbel binnenkomen (flow-mail zonder antwoord-ID naast Excel-import). | 1A-18, 1B-15, aangetoond (ook: terugval-ID hangt af van sleutelvolgorde; onderwerp "Forms-reactie (12)" geeft ID "(12)") | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-021 | laag | Klanttevredenheid | Tijden uit de Excel-export worden als UTC gelezen (1–2 uur verschil). | 1A-19 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-022 | laag | Migratie 0011 | Nancy-update mist "Hage, Nancy" en klanten die alleen via een alias "Hattum en Blankevoort" heten; `ADD VALUE` zonder `IF NOT EXISTS`. Migratie zelf slaagt op leeg en als upgrade; `drizzle-kit check` in orde. | 1A-20, aangetoond | niet gedaan: migratie 0011 is al gemerged; Nancy Hage zo nodig met de hand aanvinken op de klantpagina |  |
| B-023 | laag | Klanttevredenheid | Koppelen kijkt naar maximaal 500 uitnodigingen per soort. | 1A-21 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid c03cee4 |
| B-024 | hoog | Klanttevredenheid | Interne afzenders tellen als klant: een reply-all van een collega in de thread verandert de status; zonder (juist) intern domein wordt een collega klantcontact en vaste ontvanger. | 1B-2, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-025 | hoog | Klanttevredenheid | Een vraag of afwezigheidsmelding na een herinnering sluit de uitnodiging de volgende dag als "geen reactie". | 1B-3, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-026 | hoog | Klanttevredenheid | Klant herkennen op één gedeeld woord: reactie van "Gemeente Amsterdam" sluit de uitnodiging van "Gemeente Rotterdam" af. | 1B-4, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid c03cee4 |
| B-027 | hoog | Klanttevredenheid | Dezelfde medewerker bij twee klanten (of twee medewerkers "Paul") wordt willekeurig gekoppeld; het bedoelde project-filter bestaat niet. | 1B-5, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid c03cee4 |
| B-028 | hoog | Klanttevredenheid | Zolang vooraf invullen uit staat hangt het koppelen aan een vrij ingetypte naam: leeg veld of tikfout ("Janssen") geeft geen koppeling → herinnering en "geen reactie" terwijl het formulier is ingevuld. | 1B-6, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid c03cee4 |
| B-029 | hoog | Klanttevredenheid | Contactpersoon van de inzet zonder rol wordt ontvanger; dat is meestal het contract-/factuurcontact, niet de projectleider. | 1B-10, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-030 | middel | Klanttevredenheid | Flow-mail lezen (eerste `{` tot laatste `}`) breekt op een accolade in een handtekening/disclaimer of een regelafbreking in een antwoord. | 1B-14, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-031 | middel | Klanttevredenheid | Onderwerp met "[EXTERN]" of "Automatisch antwoord:" wordt niet herkend; omgekeerd wordt een contractmail die als antwoord in de thread komt door de module afgehandeld. | 1B-17, deels beredeneerd | deels gefixt: tags en automatische antwoorden herkend; een contractmail die als antwoord in de thread komt wordt nog door de module afgehandeld | qa-fix/tevredenheid ad8b3c5 |
| B-032 | middel | Klanttevredenheid | "Doorgestuurd" na een herinnering leidt tot "geen reactie" zonder dat de nieuwe persoon een herinnering kreeg. | 1B-18, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-033 | middel | Klanttevredenheid | Een handmatig ingevuld nieuw e-mailadres wordt geen contact en wordt dus niet onthouden voor de volgende ronde. | 1B-19, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-034 | laag | Klanttevredenheid | Rolherkenning: "Office manager" telt als leidinggevende, "Directeur" niet. | 1B-20 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 1b93db3 |
| B-035 | laag | Klanttevredenheid | Begroeting: "Hage, Nancy" wordt "Goedemiddag Hage,,"; 's avonds staat er "Goedemiddag". | 1B-21 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-036 | laag | Klanttevredenheid | Randgevallen in de planning (zie rapport 1B-22). | 1B-22 | niet gedaan (randgevallen planning, laag) |  |
| B-037 | laag | Klanttevredenheid | Excel-tijden als tekst of serieel getal worden niet gelezen. | 1B-23 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-038 | laag | Klanttevredenheid | Flow-mail met "RE: FW:", "Antw:" of "Doorst:" voor het onderwerp wordt niet herkend. | 1B-24 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-039 | blokkerend | Regels | Eén ongeldige "MM-DD" (indexatiemoment van een contract of in de instellingen; ook dag-maand i.p.v. maand-dag, "02-30") laat de hele dagelijkse run crashen: geen acties, geen opruiming, voor iedereen. "01-07" wordt stil 7 januari. Hangt samen met B-004. | 2A-1, 3B-29, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 9388c3a |
| B-040 | hoog | Acties | Einde-besluit met mail (verlengen of beëindigen): de mail-actie wordt bij de volgende dagelijkse run afgerond/genegeerd voordat de mail verstuurd is. | 2A-2, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-041 | hoog | Indexatie | Achteraf-indexatie bij een raamcontract met meerdere nadere overeenkomsten hangt af van de volgorde van de inzetten: staat een NOVK van dit jaar vooraan, dan komt er voor niemand een aanvraag. | 2A-3, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-042 | hoog | Indexatie | Indexatie twee keer verwerken stapelt het percentage (100 → 104,60 → 109,41) met dubbele historieregels. | 2A-4, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-043 | hoog | Indexatie | De correctie-actie noemt andere weken dan het verzoek aan de klant (week 46/47 tegenover week 44, laatst afgesloten periode). | 2A-5, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-044 | hoog | Acties | Een verstuurde verlengingsactie blijft na het besluit voorgoed in "wacht" en in de wekelijkse mail. | 2A-6, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-045 | middel | Regels | Opzegtermijn langer dan de voorlooptijd voor verlenging: actie verschijnt te laat, met een uiterste datum in het verleden. | 2A-7, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-046 | middel | Regels | Dubbele "Tariefverhoging voorstellen" rond de jaarwisseling (sleutel met jaartal). | 2A-8, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-047 | middel | Regels | "Einddatum controleren" (elk kwartaal) en "Contract opvragen" (elk jaar) stapelen: nieuwe actie terwijl de vorige nog openstaat; genegeerde komt op 1 januari terug. | 2A-9, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-048 | middel | Herinneringen | Acties van een inactieve gebruiker of placeholder-gebruiker komen in geen enkele wekelijkse mail. | 2A-10, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 4b748ef |
| B-049 | middel | Herinneringen | Eén mislukte mail stopt de wekelijkse mail voor alle volgende gebruikers; een gemiste dag (digest/maandoverzicht) wordt niet ingehaald. | 2A-11, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 4b748ef |
| B-050 | middel | Conceptmail | Versturen controleert niet of de mail nog een concept is: dubbelklik verstuurt twee keer. (Outlook-concept zonder "verstuurd": zie B-014.) | 2A-12, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 4b748ef |
| B-051 | middel | Conceptmail | Indexatie vooraf, aangevraagd ná het indexatiemoment: CBS-cijfer van het verkeerde jaar wordt opgehaald, mail gaat zonder percentage. | 2A-13, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-052 | laag | Datums | Datums rekenen in servertijd (UTC): tussen 00:00 en 01:00/02:00 NL-tijd is "vandaag" nog gisteren; `periodeVoorDatum` op 1 januari onder NL-tijdzone. | 2A-14, 2A-16, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 4b748ef |
| B-053 | laag | Indexatie | Verzoek in de laatste week van periode 13 noemt "vanaf periode 14 (week 53)". | 2A-15, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-054 | laag | Indexatie | Achteraf: na gedeeltelijke verwerking komt de rest niet terug; bewust "afgerond" zonder verwerking wordt tot 1 maart dagelijks heropend. | 2A-17, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-055 | laag | Indexatie | Kwartaal uit vrije tekst mist "Q 1", "4e kw", "jan." (valt stil terug op Q2); "CAO K1" geeft ten onrechte Q1. | 2A-18, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-056 | laag | Datums | Weeklabel "week 53" wordt geaccepteerd in een jaar zonder week 53. | 2A-19, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/regels 4b748ef |
| B-057 | laag | Indexatie | CBS-jaarmutatie van precies 0,0 % geldt bij een storing als "geen cijfer". | 2A-20, beredeneerd | gefixt, hertest ok (2 dec) | qa-fix/regels 40659d4 |
| B-058 | blokkerend | Veiligheid | Bijlage met naam `*.pdf` wordt opgeslagen met het type dat de afzender opgeeft en inline geserveerd zonder `nosniff`/CSP: een externe mail met een HTML-bestand als "pdf" voert script uit op het app-domein zodra een medewerker hem opent. | 2C-1, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/veiligheid 57f1a79 |
| B-059 | hoog | Veiligheid / Klanttevredenheid | Geen controle op de afzender: iemand van buiten kan met een mail "Forms-reactie" nepscores injecteren en een uitnodiging afsluiten, met "wij doen niet mee" een uitnodiging laten overslaan, of de ontvanger/vaste projectleider omleiden naar een eigen adres. Wordt zonder menselijke tussenkomst toegepast. Hangt samen met B-003, B-024. | 2C-2, aangetoond | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid ad8b3c5 |
| B-060 | hoog | Veiligheid | `next` 16.3.4 heeft openbare advisories (o.a. DoS via server actions zonder login, `/_next/image`); upgrade naar ≥ 16.4.1. | 2C-4, `pnpm audit` | gefixt: next 16.4.6 (16.4.1 was op 2 dec zelf weer als kwetsbaar gemeld); geen meldingen meer voor next zelf | fde8924 + orchestrator |
| B-061 | middel | Toegang | Toegang intrekken werkt niet: `users.actief` wordt nergens gecontroleerd en ALLOWED_EMAILS alleen bij inloggen; een sessie blijft 30 dagen rollend geldig. | 2C-5 | gefixt, hertest ok (2 dec) | qa-fix/veiligheid dc68429 |
| B-062 | middel | Toegang | Instellingen zijn niet admin-only en worden niet gelogd: elke gebruiker kan de ontvangers van het maandoverzicht (alle tarieven) op een extern adres zetten en het direct versturen; idem standaard-cc en Forms-link (regex laat elk domein en `javascript:` door). | 2C-6, deels aangetoond | gefixt, hertest ok (2 dec) | qa-fix/veiligheid 02fef48 |
| B-063 | laag | Veiligheid | Open redirect na login via `callbackUrl`; tenantcheck faalt open als de instelling/claim ontbreekt; SQL-tekst in foutmeldingen aan de gebruiker; geen beveiligingsheaders; audit-log mist rol-/mailbox-/instellingwijzigingen en verwijderingen. | 2C-7 | gefixt (hertest 2 dec: open redirect, headers en SQL-tekst ok; tenantcontrole zonder AZURE_TENANT_ID bewust alleen een waarschuwing); tenantcontrole: afgedwongen zodra AZURE_TENANT_ID is ingesteld, zonder instelling alleen een waarschuwing in de log (bewust niet dichtgezet om buitensluiten te voorkomen) | qa-fix/veiligheid 7746bb5 + orchestrator |
| B-064 | laag | Afhankelijkheden | `postal-mime` 3.0.0 (CPU-DoS met .eml van buiten) en `xlsx` 0.18.5 (alleen via upload door een ingelogde medewerker). | 2C-7 | deels: postal-mime 4.2.1, zod, ws, @vercel/blob, @azure/identity, shadcn bijgewerkt (72 → 24 meldingen, alleen nog via onderliggende pakketten); xlsx heeft geen gepatchte versie op npm | orchestrator |
| B-065 | blokkerend | Beoordelen | Alleen dezelfde achternaam is genoeg om een medewerker automatisch te kiezen: een contract voor "Walter Terpstra" overschreef de inzet van Karin Terpstra (functie, tarief, data); geen score of waarschuwing in beeld. Ook bij planning en indexatie. | 2B-1, aangetoond | gefixt, hertest ok (2 dec) | 76c78d7 |
| B-066 | blokkerend | Beoordelen | Dubbel goedkeuren is mogelijk (geen controle of de mail al verwerkt is; "opnieuw verwerken" zet ook een verwerkte mail terug): 2 contracten, 2 inzetten, dubbele tariefregels. | 2B-2, aangetoond | gefixt, hertest ok (2 dec) | 7b2911e |
| B-067 | hoog | Intake | Een mislukte bijlage-download breekt de sync af; die mail en de al ingelezen mails van dezelfde run blijven voorgoed op "nieuw" en worden nooit verwerkt. | 2B-3, aangetoond | gefixt, hertest ok (2 dec) | 1be6778 |
| B-068 | hoog | Beoordelen | Goedkeuren op een bestaand contract overschrijft te veel: nummer wordt alias (oude nummer onvindbaar), status beëindigd → actief, tarievenbrief overschrijft startdatum/titel/samenvatting, indexatiemoment en termijnen overschreven; de beoordelaar ziet de huidige waarden niet. | 2B-4, aangetoond | gefixt, hertest ok (2 dec) | 7b2911e |
| B-069 | hoog | Tarieven | Een tarief dat pas later ingaat (tarievenbrief 2027 in november 2026) wordt meteen het huidige tarief; een late brief of oude bon zet een nieuwer tarief terug. | 2B-5, aangetoond | gefixt, hertest ok (2 dec) | 612fec7 |
| B-070 | hoog | Medewerkers | Naamgenoten vallen samen: "Jan de Vries" en "Johan de Vries" (en "J. van den Berg"/"Jan van der Berg") krijgen dezelfde genormaliseerde naam met unieke index; "Nieuwe medewerker" kiezen koppelt toch aan de bestaande. Zelfde oorzaak als B-007. | 2B-6, aangetoond | gefixt, hertest ok (2 dec) | 76c78d7 |
| B-071 | hoog | Excel-import | Opnieuw importeren overschrijft tarief, status, einddatum en notities zonder historie, maakt een dubbele inzet na een gecorrigeerde startdatum en wist de opmerking op facturatieregels. | 2B-7, aangetoond | gefixt: herimport overschrijft geen handmatig gewijzigde gegevens (dubbele inzet na gecorrigeerde startdatum bewust niet uitgebouwd) | 623d246 |
| B-072 | middel | Facturatie | Geen facturatieregels voor een inzet die vooruit op "beëindigd" is gezet terwijl de einddatum nog weken later ligt. | 2B-8, aangetoond | gefixt, hertest ok (2 dec) | 623d246 |
| B-073 | middel | Facturatie | Inzet zonder startdatum krijgt regels in alle open periodes, ook van vorig jaar; regels buiten een gecorrigeerde looptijd blijven staan. | 2B-9, aangetoond | gefixt, hertest ok (2 dec) | 623d246 |
| B-074 | middel | Intake | "Opnieuw verwerken" gooit de tekst van eerder uitgepakte ingesloten berichten weg. | 2B-10, aangetoond | gefixt, hertest ok (2 dec) | 1be6778 |
| B-075 | middel | Intake | Een ongeldig geworden delta-link (Graph 410) blijft opgeslagen: de dagelijkse sync faalt daarna elke keer. | 2B-11, aangetoond | gefixt, hertest ok (2 dec) | 1be6778 |
| B-076 | middel | Intake | .docx-contracten komen nooit bij het LLM; grote PDF's overschrijden de limiet of worden stil overgeslagen. | 2B-12, beredeneerd | gefixt: melding bij Word-bijlage en te grote PDF (geen docx-lezer; hertest ok, 2 dec) | 1be6778 |
| B-077 | middel | Beoordelen | Goedkeuren maakt een dubbel project aan bij een net andere projectnaam en haalt de inzet van het bestaande project af. | 2B-13, aangetoond | gefixt, hertest ok (2 dec) | 76c78d7 |
| B-078 | middel | Indexatie | Indexatiebon over meerdere contracten wordt niet in één keer toegepast (half toegepast bij een fout). | 2B-14, beredeneerd | gefixt, hertest ok (2 dec) | 7b2911e |
| B-079 | middel | Beoordelen | Klant herkennen op één gedeeld woord, een afkorting ("Brouwer Aannemers Maastricht" → BAM) of ondanks een andere KvK; alias staat vooringevuld. Zelfde oorzaak als B-026. | 2B-15, aangetoond | gefixt, hertest ok (2 dec) | 76c78d7 |
| B-080 | middel | Contracten | Goedkeuren verplaatst een contract naar een andere klant zonder de inzetten; bij verhuizen blijven contactpersonen van de oude klant gekoppeld. Hangt samen met B-011. | 2B-16, beredeneerd | gefixt, hertest ok (2 dec) | 7b2911e |
| B-081 | middel | Validatie | Einddatum vóór startdatum, negatief tarief en ongeldige e-mail worden geaccepteerd; contact bijwerken doet bij ongeldige invoer stil niets; klant hernoemen naar een bestaande naam crasht. | 2B-17, 3B-3, 3B-4, 3B-9, 3B-25, in de browser bevestigd (klant/startdatum/tarief leeg te maken; hernoemen naar bestaande klantnaam geeft een Engelse foutpagina; KvK "abc" en factuur-e-mail "geen-mailadres" opgeslagen) | gefixt, hertest ok (2 dec): server weigert tarief ≤ 0, einddatum vóór start (inzet en contract) en ongeldig e-mailadres; meldingen in gewoon Nederlands | 612fec7, 623d246, f574218 |
| B-082 | laag | Facturatie | "Periodes aanvullen" meldt altijd "0 regel(s) toegevoegd". | 2B-18, aangetoond | gefixt, hertest ok (2 dec): knop weg | 4d6fb30 |
| B-083 | laag | Medewerkers | Uit dienst zetten zet de einddatum van álle lopende inzetten op de uitdienstdatum, ook als die eerder lag of de inzet nog moet starten. | 2B-19, beredeneerd | gefixt, hertest ok (2 dec) | 623d246 |
| B-084 | laag | Excel-import | "31-02-2026" draait de hele import terug; "€ 1.234,50" en "95,-" worden stil leeg. | 2B-20, aangetoond | gefixt, hertest ok (2 dec) | 623d246 |
| B-085 | laag | Intake | Ontdubbelen laat twee al goedgekeurde dubbele mails staan. | 2B-21, beredeneerd | gefixt, hertest ok (2 dec) | 1be6778 |
| B-086 | blokkerend | Inzetten | Een inzet opslaan faalt voor elke inzet waar "startdatum nog niet definitief" niet is aangevinkt: melding "startdatumVoorlopig: Invalid input: expected nonoptional, received undefined". Met het vinkje lukt het, maar dan wordt de startdatum stil voorlopig. | 3A-2, 3B-1, in de browser; bevestigd: staat sinds 11-09-2026 ook op productie (zod 4 behandelt een ontbrekend veld niet als undefined) | gefixt, hertest ok (2 dec) | zie commit "Inzet opslaan" |
| B-087 | hoog | Hele app | Op een smal scherm (telefoon, 390 px) is er geen menu: de zijbalk verdwijnt en er is geen hamburger; brede pagina's scrollen zijwaarts. | 3A-1, 3B-36, 3C-F18, in de browser | gefixt, hertest ok (2 dec) | be90c75 |
| B-088 | middel | Conceptmail | Na het wisselen van ontvanger blijft de aanhef op de oude naam staan ("Goedemiddag Erik," aan Sanne). | 3A-3 | gefixt na de hertest: de aanhef gaat in het tekstveld meteen mee bij een andere ontvanger (was: pas na opslaan) | c82e61f |
| B-089 | middel | Conceptmail | Verstuur-knoppen zijn grijs zonder zichtbare uitleg (alleen bij hover "Graph niet geconfigureerd"); Opslaan accepteert een leeg of ongeldig adres zonder melding. | 3A-6, 3A-7, 3C-F6 | gefixt, hertest ok (2 dec) | 80b4c41 |
| B-090 | middel | Klanttevredenheid | Uitleg over "vooraf invullen" is jargon en spreekt zichzelf tegen (context zegt "vooraf ingevuld", melding zegt "staat uit"). | 3A-8 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-091 | middel | Klanttevredenheid | Tabel "Openstaande uitnodigingen" loopt uit beeld, ook op 1400 px: "Laatste", "Mail" en "Overslaan" liggen achter horizontaal scrollen. | 3A-9 | gefixt, hertest ok (2 dec) | febf0d9 |
| B-092 | middel | Klanttevredenheid | "Overslaan" werkt direct, zonder bevestiging en zonder terugweg. | 3A-10 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid fec20c3 |
| B-093 | middel | Klanten | Contact bewerken is onvindbaar (achter een klik op de naam), geeft geen terugkoppeling na Opslaan; twee contacten kunnen tegelijk het vinkje jaarlijks hebben. | 3A-11 | gefixt, hertest ok (2 dec) | febf0d9 |
| B-094 | middel | Klanttevredenheid | Excel-import zegt niets over niet-herkende reacties: "Onbekende Medewerker"/"Onbekende Bouw BV" komen als gewone regels in de cijfers per medewerker en klant. | 3A-12 | gefixt, hertest ok (2 dec) | qa-fix/tevredenheid 0aae330 |
| B-095 | middel | Inbox | Verwerkte tevredenheidsmails staan kaal in de Inbox (classificatie leeg, ontvangen "—"); "Opnieuw verwerken" erop geeft een fout; wat de app automatisch deed is maar half te volgen (logboek noemt nieuw contact/wissel van projectleider niet; afgeronde actie houdt oude tekst). | 3A-13, 3A-14 | ok (eindcontrole orchestrator): verwerkte tevredenheidsmails tonen soort "Klanttevredenheid" en "Verwerkt" met toelichting | f7f75ee, 62fbffb |
| B-096 | smaak | Klanttevredenheid | Vier wegen naar de te versturen formulieren (menu Klanttevredenheid, Dashboard, Acties, actiekaart); projectleider kiezen is een omweg via het inzetformulier met 20+ velden; drie overlappende velden op de inzet (contactpersoon, projectleider, leidinggevende). → meenemen in 3D. | 3A-6, 3A-15, 3A-16 | deels: eigen blok op Dashboard en Acties (04ba816); de overige routes blijven (Justin koos "alleen via Acties" niet) | 04ba816 |
| B-097 | laag | Hele app | Ruwe waarden in beeld ("einde_opdracht", "jaarlijks_cbs"), getalnotatie wisselend ("€ 92.5" naast "€ 104,00"; gemiddelden met punt), "Choose File No file chosen", NPS bij één reactie (100/−100) zonder uitleg. | 3A-17 t/m 3A-20, 3B-32, 3B-37, 3B-38, 3B-39 (ook ISO-datums op meerdere plekken, "1 inzet(ten)") | gefixt: schermen (80b4c41), toelichtingen van acties (15a284b), correctie-actie, beoordeelscherm Inbox (a03c2ff). Bestaande acties houden hun oude tekst tot ze worden herschreven; datumvelden volgen de taal van de browser | 80b4c41, 15a284b, a03c2ff |
| B-098 | hoog | Dashboard | Getallen kloppen onderling niet: "Mails te beoordelen" tegel 5 / menu 6 / lijst 6; "Open acties" tegel 12 / menu 14; "Loopt af binnen 90 dagen" tegel 1 met subtekst 2. | 3B-2, 3C-F12, in de browser (oorzaak: de tegel telt de lijst die op 12 is afgekapt) | gefixt, hertest ok (2 dec) | be90c75 |
| B-099 | middel | Inzetten | Zoeken vindt het contractnummer niet terwijl het zoekveld "contract…" belooft; ook contactpersoon en "nieuw zuid" (zonder streepje) geven 0. | 3B-6 | gefixt, hertest ok (2 dec) | 5fdcfe6 |
| B-100 | middel | Inzetten | Tariefhistorie: tarief 0 geaccepteerd, het oorspronkelijke tarief komt nooit in de historie, twee regels met dezelfde ingangsdatum mogelijk. | 3B-5 | hertest deels → gefixt: geen twee regels op één ingangsdatum bij handmatig wijzigen | 612fec7, f16f67c |
| B-101 | middel | Inzetten | Klant wisselen op een inzet: keuzelijsten tonen tot het opslaan mensen van de oude klant, het contract van de oude klant blijft gekoppeld, de actietitel noemt de oude klant. Hangt samen met B-011, B-080. | 3B-7 | gefixt (test tests/inzet-opslaan.test.ts; in de browser nagelopen in de eindcontrole) | f0bcf08 |
| B-102 | middel | Medewerkers | Uit dienst melden beëindigt de inzetten zonder bevestiging of lijst van wat geraakt wordt; "Weer in dienst" herstelt ze niet en zegt dat niet. Hangt samen met B-083. | 3B-8, 3B-20 | gefixt, hertest ok (2 dec): logica (623d246) en bevestigingsvenster dat zegt wat er gebeurt (95c365d) | 623d246, 95c365d |
| B-103 | middel | Acties | Na beëindigen of verlengen op de inzetpagina blijven "Einde beoordelen" en "Tariefverhoging voorstellen" openstaan; na verlengen verschijnt een nieuwe "Einde beoordelen". Hangt samen met B-040, B-044. | 3B-13 | gefixt, hertest ok (2 dec) | qa-fix/regels 2d64111 |
| B-104 | middel | Hele app | Foutmeldingen zijn technisch of Engels (veldnaam + regex/zod-tekst) en het formulier gooit de invoer weg bij een fout. | 3B-11, 3B-26 | gefixt, hertest ok (2 dec) | 80b4c41 |
| B-105 | middel | Inzetten | Geen manier om handmatig een inzet, medewerker of contract aan te maken, en nergens uitleg hoe het dan moet; lege lijst toont ontwikkelaarstekst ("pnpm import:excel"). | 3B-16, 3B-18, 3B-43 | gefixt, hertest ok (2 dec): knop "Nieuwe inzet"; contract en medewerker los aanmaken bewust niet | 5fdcfe6 |
| B-106 | middel | Inzetten / Contracten | Verstreken einddatum is in de lijst niet te zien (status blijft "Actief", ook bij het contract); "Lopend" omvat ook geplande inzetten; contract "te beoordelen" heeft geen banner of link naar de bronmail. | 3B-17, 3B-19, 3B-31, 3C-F5 | deels: verstreken einddatum is rood in de lijst Inzetten; contractstatus die uit de datums volgt is het vervolgproject | 5fdcfe6 |
| B-107 | middel | Klanten | Contactpersoon verwijderen zonder bevestiging, ook als hij contactpersoon van een inzet is (staat daarna stil op "—"); klant "VHB" kan naast de klant met alias VHB worden aangemaakt. | 3B-21, 3B-25 | gefixt, hertest ok (2 dec) | febf0d9 |
| B-108 | smaak | Dashboard / lijsten | Tegels leiden niet naar de lijst achter het getal; geen filter "loopt af binnen N dagen"; contractenlijst zonder zoeken/filter/sorteren; geen kruimelpad of terug-link. | 3B-10, 3B-28, 3B-35 | hertest deels: tegels klikken door; "Loopt af binnen 90 dagen" sorteert maar filtert niet; geen kruimelpad (niet gedaan) | 04ba816 |
| B-109 | smaak | Inzetten | Inzetformulier heeft ~20 velden, met overlap (contactpersoon / projectleider / leidinggevende; contractnummer-tekst naast gekoppeld contract) en weinig gebruikte velden; einde-besluit staat op twee plekken, zonder bevestiging na vastleggen; zeven indexatievelden op het contract zonder uitleg. → meenemen in 3D. | 3B-14, 3B-15, 3B-30, 3B-33, 3B-34 | gefixt, hertest ok (2 dec): 9 velden in beeld, rest onder "Meer velden" | 5fdcfe6 |
| B-110 | laag | Hele app | Tarief wordt daarna met punt getoond ("95.50"); "1.000,50" geweigerd met alleen "Ongeldig tarief"; afgekapte placeholders en knop buiten de kaart bij contact toevoegen; consolewaarschuwing van het formuliercomponent; geen skip-link; intro verwijst naar het oude Excel-tabblad. | 3B-12, 3B-24, 3B-40, 3B-41, 3B-42 | gefixt, hertest ok (2 dec) | 80b4c41 |
| B-111 | hoog | Acties | "Handmatige actie toevoegen" werkt nooit. | 3C-F1, in de browser | gefixt, hertest ok (2 dec) | be90c75 |
| B-112 | hoog | Beoordelen / Indexatie | Indexatiebon verwerken kan tarieven verlagen en koppelt aan de verkeerde klant. | 3C-F2, in de browser | gefixt, hertest ok (2 dec): bon raakt alleen inzetten van de klant van de bon; verlagen alleen na uitdrukkelijk aanvinken, ook op de server | qa-fix/regels, 76c78d7 |
| B-113 | hoog | Beoordelen / Tarieven | Tarievenbrief zet een tarief met een ingangsdatum vóór de start van de inzet; werkopdracht overschrijft tarief € 118 → € 88 zonder waarschuwing en laat verouderde acties staan. Hangt samen met B-068, B-069. | 3C-F3, 3C-F4 | hertest ok; restant gefixt: een verouderd tariefvoorstel sluit ook na een tarief met ingangsdatum in het verleden. De server dwingt het verlagingsvinkje alleen bij de indexatiebon af | 612fec7, 606e979 |
| B-114 | middel | Inbox | Een genegeerde mail blijft bewerkbaar en kan nog worden goedgekeurd; er is geen "Terughalen". Hangt samen met B-066. | 3C-F9 | gefixt, hertest ok (2 dec) | 7b2911e |
| B-115 | middel | Facturatie | In een periode staan medewerkers die er niet horen. Hangt samen met B-072, B-073. | 3C-F7 | gefixt, hertest ok (2 dec) | 623d246 |
| B-116 | middel | Acties | Het indexatieformulier op een actie is twee keer te verwerken (zie B-042); toewijzen vergt twee handelingen en geeft geen terugkoppeling; kaart "Bewaking: indexatie en CBS" is onbegrijpelijk voor een niet-technische gebruiker. | 3C-F8, F13, F20 | gefixt, hertest ok (2 dec): dubbel verwerken (4C), toewijzen als keuzelijst die direct opslaat, terugkoppeling met "Ongedaan maken" | qa-fix/regels, be90c75 |
| B-117 | middel | Facturatie | Geen bevestiging dat een vinkje is opgeslagen, geen "alles afvinken"; "Periode afronden" doet zichtbaar niets. | 3C-F10, F11 | gefixt, hertest ok (2 dec) | 4d6fb30 |
| B-118 | middel | Instellingen | Accepteert onzin zonder foutmelding; knoppen die een koppeling nodig hebben zijn uitgeschakeld zonder uitleg; technische en Engelse termen. | 3C-F14, F15, F16 | hertest deels: validatie en uitleg werken; het blok Bewakingsregels heeft nog 12 velden (niet verder ingekort) | 80b4c41 |
| B-119 | laag | Inbox | Planningsmail: kolommen smal en afgekapt; afzendernamen wisselend ("Weert, Justin de" naast "Nancy Hage"); "Afzender als contactpersoon toevoegen" maakt een dubbel contact. | 3C-F21, F26, F27 | gefixt, hertest ok (2 dec): dubbel contact (76c78d7); lijst leesbaar op 1400 px en als kaartjes op 390 px, afzenders als "Voornaam Achternaam" (f7f75ee) | 76c78d7, f7f75ee |
| B-120 | hoog | Instellingen | Opslaan van één instellingenformulier zet alle ANDERE instellingen terug op de standaard (zod 4 vult bij `partial()` de standaardwaarden in): wie "Bewakingsregels" opslaat wist o.a. de standaard-cc en de afzendernaam en zet de tevredenheidsinstellingen terug; wie het blok Klanttevredenheid opslaat zet de bewakingsregels terug. Speelt nu op productie. | 4C, door de orchestrator bevestigd met zod | gefixt, hertest ok (2 dec) | qa-fix/regels 9388c3a |

## Voorstellen uit 3D (eenvoud en helderheid)

Volledige uitwerking per voorstel (nu / voorstel / winst / ingreep / risico) in `rapporten/3D.md`. Status: `open` → `gedaan` / `voorgelegd` → `akkoord` of `niet doen`.

**Zonder overleg (alleen woorden/weergave, er verdwijnt niets) → onderdeel 4E**

| ID | Voorstel | Status |
|---|---|---|
| D5 | Dashboard: tegels die doorklikken naar Inbox en Acties i.p.v. kopielijsten (lost ook de verkeerde tellers op, B-098) | gedaan (04ba816) |
| D7 | Forms-instellingen op één plek | gedaan (febf0d9) |
| D9 | Contactpersoon bewerken zichtbaar maken (potlood/knop), met terugkoppeling | gedaan (febf0d9), zonder het label "via Inbox/formulier" en zonder "Tekst kopiëren" |
| D10 | Kleine herhalingen op detailpagina's weg | gedaan (5fdcfe6) |
| R10 | Op een verwerkte mail tonen wat eruit voortkwam, met links | gedaan (f7f75ee): blok "Verwerkt op … door …" met links naar contract, inzetten, medewerker en acties |
| M2 | Contractformulier: ~10 velden in beeld, indexatie en voorwaarden in uitklapblokken | gedaan (febf0d9) |
| M4a/b | Inbox-beoordelen: bovenaan alleen wat verandert (oud → nieuw), rest ingeklapt; lijst standaard op "Te beoordelen" | open |
| M5 | Instellingen: technische koppelingen in één ingeklapt blok "Koppelingen en beheer" | gedaan (febf0d9) |
| M6 | Klanttevredenheid: resultaten voorop | gedaan (febf0d9) |
| M7 | "Nieuwe klant" als knop i.p.v. altijd open formulier | gedaan (febf0d9) |
| W1 | Eén woord per begrip (zeven woorden voor "klaar", vier voor goedkeuren) | gedaan op Dashboard en Acties (0ea99d8); overige pagina's in 4E-2 |
| W2 | "Indexatie verwerken" niet én knop én soort actie | gedaan (0ea99d8) |
| W3 | Knoppen die zeggen wat ze doen ("Regels nu uitvoeren", "Vastleggen", "Opnieuw verwerken", …) | gedaan: "Acties bijwerken" (0ea99d8), Inbox: "Goedkeuren: …", "Opnieuw laten lezen", "Nieuwe mails ophalen" (f7f75ee) |
| W6 | Menu: volgorde naar gebruik, in twee groepen | gedaan (be90c75) |
| W7 | Uitleg korter en zonder jargon | gedaan (f7f75ee) |
| F3 | Knop "Periodes aanvullen" weg (de nachtelijke run doet het al; knop meldt altijd 0, B-082) | gedaan (4d6fb30) |
| F4 | Factuureisen van de klant als hint per regel op de facturatiepagina | gedaan (4d6fb30) |

**Keuze van Justin (er verdwijnt een veld, route of status, of het datamodel verandert) → onderdeel 4F**

| ID | Voorstel | Status |
|---|---|---|
| D1 | Drie velden "wie bij de klant" op een inzet (contactpersoon, projectleider, leidinggevende) → één veld Projectleider | niet gekozen (2 dec): niet doen |
| D2 | "Contractnummer (tekst)" → keuzelijst om een contract te koppelen | niet gekozen (2 dec): niet doen |
| D3 | Einde van een inzet vastleggen: zeven plekken → één blok | niet gekozen (2 dec): niet doen |
| D4 | Indexatie-/tariefformulier op vier plekken → alleen actie + inbox | niet gekozen (2 dec): niet doen |
| D6 | Tevredenheidsformulieren versturen alleen via Acties; Klanttevredenheid toont resultaten | niet gekozen (2 dec): niet doen |
| D8 | "Contract opvragen" en "Overeenkomst opvragen" → één soort actie | gedaan: één label in de UI (0ea99d8) en de dagelijkse controle maakt geen tweede actie naast een bestaande (40b2d30) |
| B3 | Tarief: de historie is de bron; op de inzet een knop "Tarief wijzigen" | akkoord als vervolgproject (uitwerken, niet in deze PR) |
| B4 | Inzetstatus volgt uit de datums (5 statussen waarvan 4 voor de app hetzelfde zijn) | akkoord als vervolgproject (uitwerken, niet in deze PR) |
| B5/B6 | Contractstatus en beoordelingsstatus uitrekenen i.p.v. bijhouden | akkoord als vervolgproject (uitwerken, niet in deze PR) |
| R7 | Ontvanger van het tevredenheidsformulier kies je op de mailpagina (en die wordt onthouden) | niet gekozen (2 dec): niet doen |
| R11 | Knop "Nieuwe inzet" (5 velden) zonder dat er een mail voor nodig is (B-105) | gedaan (5fdcfe6) |
| M1 | Inzetformulier: 20 velden → 9 in beeld, rest onder "Meer" | gedaan (5fdcfe6) |
| M3 | Acties: één kaart per inzet, kwartaalcontroles als afvinklijst, toewijzen als keuzelijst die direct opslaat | gedaan (31a348b) |
| M4c | Inbox-beoordelen: velden die nooit gebruikt worden weg | niet gekozen (2 dec): niet doen |
| M8 | Medewerkers en Inzetten samenvoegen | akkoord als vervolgproject (uitwerken, niet in deze PR) |
| W4 | Statuslijsten inkorten | niet gekozen (2 dec): niet doen |
| W5 | Drie soorten actie die nooit worden aangemaakt uit de lijst | gedaan (0ea99d8) |
| F1 | Facturatie opent direct de huidige periode, pijltjes vorige/volgende | gedaan (4d6fb30) |
| F2 | "Periode afronden/Heropenen" en de periodestatus weg | niet gekozen (2 dec): niet doen |
| F5 | Ongebruikte kolommen in de facturatieregels opruimen | niet gekozen (2 dec): niet doen |

## Besluiten van Justin

- Reikwijdte: hele app. Bevindingen: fixen en hertesten; smaak en grotere ontwerpkeuzes voorleggen.
- Facturatie: twee vinkjes (urenbon ontvangen, gefactureerd) die direct opslaan, plus opmerking. De overige velden uit beeld; gegevens blijven in de database.
- Automatische actie "Urenbon opvragen": helemaal weg; openstaande worden bij de dagelijkse run gesloten.
- 2 december, keuzelijst 3D. In deze PR: facturatie opent direct de huidige periode (F1); Acties één kaart per inzet (M3); dubbele actiesoorten samen (D8, W5); inzetformulier korter (M1); knop "Nieuwe inzet" (R11). Als vervolgproject uitwerken: inzetstatus uit de datums (B4), tarief via de historie (B3), contractstatus uitrekenen (B5/B6), Medewerkers en Inzetten samen (M8). Niet doen: afronden/heropenen weghalen, oude facturatiekolommen verwijderen, einde en indexatie op één plek, tevredenheid alleen via Acties, één veld Projectleider, contract kiezen uit lijst.
- 2 december: **klanttevredenheidsacties in een apart venster** op het Dashboard én op de pagina Acties, niet meer tussen de gewone acties (onderdeel 4E).
