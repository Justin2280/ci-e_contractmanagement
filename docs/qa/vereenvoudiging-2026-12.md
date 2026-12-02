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
| A3 | Medewerkers en Inzetten samen: één menu-item, schakelaar Per inzet / Per medewerker, filter "geen inzet"; branch `vv/medewerkers-inzetten` vanaf 3c619ba | Opus | bezig (gestart 2 dec) |
| A4 | Overnemen, volledige controle, hertest door een agent die niets heeft gebouwd (verschiltest oud tegen nieuw op 3c619ba loopt al; rapport in de werkmap `vv/hertest/rapport.md`), eindcontrole in de draaiende app, PR A klaar voor merge | orchestrator + Sonnet | bezig |
| B1 | Tarief via de historie: knop "Tarief wijzigen", gepland tarief in beeld, alle routes via de historie, server weigert verlaging zonder akkoord, controlelijst afwijkingen (na merge van PR A) | Opus | open |
| B2 | Overnemen, controle, hertest, eindcontrole, PR B klaar voor merge | orchestrator + Sonnet | open |

## Omgeving

Zelfde gereedschap als de testronde: `docs/qa/harness/setup.sh <db> <poort>`, `node docs/qa/harness/rooktest.cjs http://localhost:<poort>`, `docs/qa/harness/eindcontrole/run.sh <werkmap> [poort]`. Controles: `pnpm exec tsc --noEmit -p .`, `pnpm exec eslint .`, `pnpm exec vitest run`, `DATABASE_URL="" pnpm build`.

## Stand na A1 en A2 (2 december 2026)

- typecheck en lint schoon; 80 testbestanden, 478 tests; build geslaagd; `git diff origin/main --stat -- lib/db` leeg (geen schemawijziging).
- Bewuste gedragswijzigingen uit A2 (elk met een test, zie het rapport in de PR-beschrijving): een geplande inzet en een inzet met verstreken einde tellen niet meer als lopend; "contract opvragen" kijkt naar "geen contract gekoppeld" in plaats van de status `contract_wachten` en komt pas na de ingestelde termijn; een nieuwe inzet uit een inzetafspraak krijgt de opgeslagen status `actief`; het formulier zet geen status meer.
- De opgeslagen waarden `in_contact`, `verlengen` en `contract_wachten` blijven geldig om te lezen; alleen `beeindigd` heeft nog betekenis. Opruimen van de enum is een latere, losse stap.
