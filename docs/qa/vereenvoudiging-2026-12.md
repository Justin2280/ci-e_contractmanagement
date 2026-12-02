# Vereenvoudigingen (vervolg op de testronde): voortgang

Bron van waarheid voor hervatten. Lees dit bestand en ga verder bij het eerste onderdeel dat niet `klaar` is. De uitwerking per onderdeel staat in `vervolg-vereenvoudiging.md`; de afwijkingen daarvan staan hieronder bij "Besluiten".

## Besluiten van Justin (2 december 2026)

- De vier vereenvoudigingen mogen worden uitgevoerd.
- PR #25 (testronde) is eerst gemerged (2 dec, 14:23 UTC); dit werk begint op de nieuwe `main`.
- **Twee PR's**: eerst de statussen en Medewerkers/Inzetten samen (PR A), daarna apart de tarieven (PR B).
- Migraties draaien op productie **vanzelf bij elke deploy**.

## Ontwerpregel die daaruit volgt

Omdat de database bij elke deploy wordt bijgewerkt (mogelijk ook bij een preview van een PR), mag een migratie in deze PR's nooit iets weghalen of omzetten waar de nu draaiende versie op leunt:

- alleen toevoegen (kolommen, waarden); **niets verwijderen, geen kolom hernoemen, geen bestaande waarden herschrijven**;
- de nieuwe statussen worden **uitgerekend** uit wat er al staat (datums en de bestaande status); de oude waarden blijven in de database staan;
- het opruimen van kolommen die niet meer gebruikt worden (`contracten.review_status`, oude inzetstatussen) is een latere, losse stap, pas nadat alles een tijd live staat.

Gevolg: PR A heeft **geen migratie** nodig. De twijfelgevallen uit het document (inzetten die op "In contact" of "Verlengen" stonden) worden niet vooraf omgezet maar in de app getoond om na te lopen.

## Onderdelen

| # | Onderdeel | Wie | Status |
|---|---|---|---|
| A0 | Branch opnieuw gestart vanaf `main` (na merge PR #25), index, concept-PR #26 | orchestrator | klaar (2 dec) |
| A1 | Contractstatus uitrekenen (Loopt / Verlopen op … / Beëindigd / Concept); "Te beoordelen" weg uit de lijst; regel in Instellingen die laat zien of de tenantcontrole bij inloggen aan staat; branch `vv/contractstatus` (2 commits) | Opus | klaar: overgenomen (2 dec). `lib/contracts/status.ts`, `components/app/contract-status.tsx`, `tenantControle()` in `lib/auth/allowlist.ts`; geen migratie |
| A2 | Inzetstatus uit de datums (Gepland / Loopt / Einde verstreken / Beëindigd, label "Contract ontbreekt"); statusveld uit het formulier; filters en tellingen; lijst "na te lopen" voor oude statussen; branch `vv/inzetstatus` (3 commits) | Opus | klaar: overgenomen (2 dec). `lib/inzetten/fase.ts` en `fase-sql.ts`; 478 tests groen; geen migratie. Door de orchestrator erbij: uit dienst vóór de start laat geen einddatum in de toekomst staan (facturatie) |
| A3 | Medewerkers en Inzetten samen: één menu-item, schakelaar Per inzet / Per medewerker, filter "Geen inzet", `/medewerkers` verwijst door, kaartjes op smal scherm; branch `vv/medewerkers-inzetten` (3 commits) | Opus | klaar: overgenomen (2 dec); 498 tests groen |
| A4 | Overnemen, volledige controle, hertest (verschiltest oud tegen nieuw: `rapporten/hertest-vereenvoudiging-A.md`), eindcontrole in de draaiende app (`rapporten/eindcontrole-vereenvoudiging-A.log`), PR #26 klaar voor merge | orchestrator + Sonnet | klaar (2 dec) |
| B1 | Tarief via de historie: knop "Tarief wijzigen", gepland tarief in beeld, historie verbeteren en intrekken, alle routes via de historie (`legTariefVast` in `lib/inzetten/tarieven.ts`), server weigert verlaging zonder akkoord, lijst "Tarieven nalopen" voor afwijkingen; branch `vv/tarieven` (10 commits) | Opus | klaar: overgenomen op de PR-branch (2 dec, na merge van PR #26); 537 tests groen; geen migratie |
| B2 | Overnemen, controle, hertest (`rapporten/hertest-vereenvoudiging-B.md`), bevindingen verwerkt, eindcontrole in de draaiende app (`rapporten/eindcontrole-vereenvoudiging-B.log`), PR #27 klaar voor merge | orchestrator + Sonnet | klaar (2 dec) |

## Omgeving

Zelfde gereedschap als de testronde: `docs/qa/harness/setup.sh <db> <poort>`, `node docs/qa/harness/rooktest.cjs http://localhost:<poort>`, `docs/qa/harness/eindcontrole/run.sh <werkmap> [poort]`. Controles: `pnpm exec tsc --noEmit -p .`, `pnpm exec eslint .`, `pnpm exec vitest run`, `DATABASE_URL="" pnpm build`.

## Stand na A1 en A2 (2 december 2026)

- typecheck en lint schoon; 80 testbestanden, 478 tests; build geslaagd; `git diff origin/main --stat -- lib/db` leeg (geen schemawijziging).
- Bewuste gedragswijzigingen uit A2 (elk met een test, zie het rapport in de PR-beschrijving): een geplande inzet en een inzet met verstreken einde tellen niet meer als lopend; "contract opvragen" kijkt naar "geen contract gekoppeld" in plaats van de status `contract_wachten` en komt pas na de ingestelde termijn; een nieuwe inzet uit een inzetafspraak krijgt de opgeslagen status `actief`; het formulier zet geen status meer.
- De opgeslagen waarden `in_contact`, `verlengen` en `contract_wachten` blijven geldig om te lezen; alleen `beeindigd` heeft nog betekenis. Opruimen van de enum is een latere, losse stap.

## Eindstand PR A (2 december 2026)

- typecheck en lint schoon; 81 testbestanden, 498 tests; build geslaagd; rooktest 19 van 19; eindcontrole (`docs/qa/harness/eindcontrole/run.sh`, nu met stap 3 voor de statussen en Inzetten per medewerker) exit 0 zonder consolefouten.
- Hertest door een agent die niets heeft gebouwd: oude en nieuwe versie op dezelfde 2009 inzetten en vier datums. Facturatieregels en tevredenheidsuitnodigingen identiek; bij de acties verschilt alleen "contract opvragen" (bewust: kijkt naar "geen contract of contractnummer" in plaats van de status, en komt na de ingestelde termijn); de tegel "Lopende inzetten" telt alleen wat echt loopt (nagerekend). Geen onbedoelde verschillen.
- Geen migratie, geen schemawijziging (`git diff origin/main --stat -- lib/db` leeg).
- Nog open na deze PR: B1/B2 (tarief via de historie), na de merge van PR #26. Later, als losse opruimstap: `contracten.review_status` en de oude inzetstatussen uit de database halen.
- Klein, niet gedaan: een waarschuwing in de ontwikkelconsole na "Vastleggen" in het einde-blok (alleen in ontwikkelmodus; de app werkt).

## Eindstand PR B (2 december 2026)

- Branch opnieuw gestart vanaf `main` (`1afeecb`, na merge PR #26), `vv/tarieven` overgenomen, PR #27.
- typecheck en lint schoon; 83 testbestanden, 552 tests; build geslaagd; rooktest en eindcontrole zie `rapporten/eindcontrole-vereenvoudiging-B.log`. Geen migratie, geen schemawijziging (`git diff origin/main --stat -- lib/db` leeg).
- Hertest door een agent die niets heeft gebouwd (`rapporten/hertest-vereenvoudiging-B.md`): op 489 inzetten en vier datums verandert in de nieuwe versie geen enkel tarief zonder dat een gepland tarief ingaat (de oude versie veranderde er op de eerste dag 84 stil). Acties en facturatieregels identiek. Drie middelzware en een paar kleine bevindingen, verwerkt (zie "8. Verwerking" in het rapport).
- Door de orchestrator erbij, elk met een test die zonder de fix faalt:
  - een gepland tarief gaat ook in bij een inzet waarvan het einde al is besloten maar die nog tot zijn einddatum doorloopt;
  - "Tarief op de inzet klopt" kan het bedrag op de inzet nooit veranderen;
  - de server weigert elke verlaging zonder akkoord, ook lager dan een tarief dat al gepland staat en via de tarieventabel van een werkopdracht; het scherm toont dan alsnog het vinkje;
  - een inzet zonder "tarief geldig vanaf" krijgt zijn geplande tarief op de datum;
  - de beginregel schuift mee als de start wordt vervroegd en er geen "tarief geldig vanaf" op de inzet staat.
- Bewuste gedragswijzigingen van dit onderdeel: het tarief staat niet meer in het inzetformulier (alleen via "Tarief wijzigen"); de dagelijkse run trekt een verschil tussen de inzet en de historie niet meer stil gelijk (lijst "Tarieven nalopen" op de pagina Inzetten); een herimport van het Excel-overzicht overschrijft een bestaand tarief niet meer.
- Klein, niet gedaan (niet nieuw): Excel-import legt een tarief van 0 vast; het maandoverzicht toont "€ 1000,50" zonder punt; een detailpagina met een onzin-id geeft een foutpagina in plaats van "niet gevonden".
- Later, als losse opruimstap: `contracten.review_status` en de oude inzetstatussen uit de database halen.
