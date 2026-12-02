# Hertest B tarieven via de historie (c0afaaf tegen 0c0833a)

Uitgevoerd door een agent (Sonnet) die niets aan deze code heeft gebouwd, op commit `c0afaaf` (de overgenomen branch `vv/tarieven`) tegen `0c0833a` (de versie ervoor). Scripts en screenshots stonden in de tijdelijke werkmap van de sessie; er is voor de hertest geen code in de repo gewijzigd. De bevindingen zijn daarna door de orchestrator verwerkt: zie "8. Verwerking" onderaan.

## 1. Verschiltest oud tegen nieuw

Opzet: verse database per versie (seed + seed-demo), daarna 480 matrix-inzetten (489 met de seed). Matrix: tarief gevuld/leeg × geldig vanaf leeg/2025-06-01/2027-02-01 × start 2024-03-01/2027-02-15/leeg × 10 historietypes (geen, beginregel, begin+latere regel, hoger, lager, gepland 15-12, gepland 01-01, twee gepland, regel vóór start, alleen gepland) × beëindigd ja/nee × contract met jaarlijkse indexatie ja/nee. `runDailyRules` op 2026-12-02, 2026-12-15, 2027-01-01, 2027-03-01, met een snapshot na elke run.

**Antwoord op de hoofdvraag: nee, in de nieuwe versie verandert `inzetten.tarief` nergens zonder dat een geplande regel ingaat.**
- Run 02-12 en 01-03: 0 wijzigingen van de kopie in nieuw.
- Run 15-12: 18 wijzigingen, run 01-01: 12. Elke wijziging komt overeen met een historieregel met precies dat bedrag en die datum binnen het venster (automatisch gecontroleerd: 0 onverklaard).
- Oud veranderde bij de eerste run (02-12, waarop geen enkele geplande regel ingaat) 84 inzetten stil: 58 met een ander bedrag en 26 alleen de datum. Over alle runs: 132 inzetten met een ander bedrag en 26 alleen met een andere datum, tegen 24 in nieuw (allemaal een ingaande geplande regel).

| Verschil oud / nieuw | Aantal | Verklaring |
|---|---|---|
| Oud zet het bedrag stil op de historie bij hoger/lager-historie (bv. kopie 100 wordt 120 of 80) | 48 per type bij 01-03 | Bewust: de harde regel. Nieuw laat staan, lijst Tarieven nalopen. |
| Oud vult een leeg tarief stil uit de historie; nieuw laat het leeg (maandoverzicht toont "—" in plaats van "€ 100,00") | 12 per historietype | Bewust, zelfde reden. Het blijft zichtbaar op de nalooplijst. |
| Oud zet alleen `tariefGeldigVanaf` stil (kopie 100, datum leeg wordt datum van de historie) | 26 | Bewust. Het bedrag blijft gelijk, nieuw laat de datum leeg. |
| Oud activeert een geplande regel ook als de kopie niet klopte met de historie; nieuw alleen als de kopie klopte op haar eigen datum | 4 tot 8 inzetten per run | Bewust. |
| Beginregels in nieuw (55 na de eerste run: 32 historietype "geen", 12 "alleen-gepland", 4 "voor-start", 7 seed) | 55 | Bewust. Ze veranderen geen tarief. |
| Acties | identiek | Alleen de volgorde van de namen in de omschrijving van één indexatie-actie verschilt (opgesomde volgorde van een query zonder ORDER BY); als verzameling gelijk (120 namen). Soort, dedupe-sleutel en status gelijk in alle 4 runs. |
| Facturatieregels | identiek in alle runs | n.v.t. |
| Maandoverzicht | tekst gelijk op het tarief na | 58, 86, 94 en 108 regels met een ander tarief, uitsluitend de stil gewijzigde inzetten van hierboven. |
| Run-uitkomst | `voorstellen` 227/226/230/259 in beide versies, `aangemaakt` gelijk | n.v.t. |

Resterende schrijvers van `inzetten.tarief`/`tariefGeldigVanaf` buiten `lib/inzetten/tarieven.ts`: geen. Grep (`lib`, `app`, `scripts`, op `.set(`/`.values(`/`insert(inzetten)`/`update(inzetten)`) levert alleen `tarieven.ts` (regel 76 `activeerGeplandeTarieven`, regel 177 `herberekenHuidigTarief`). `inzetten`-updates elsewhere (einde, planning, verhuis, tevredenheid, `updateInzet`, `approve` patch, `apply-inzetafspraak` patch, Excel-reimport) bevatten geen tarief. `scripts/` schrijft niets.

## 2. Routes (probe, `_hertest-routes.test.ts`, 31 tests: 25 ok, 6 mislukt; zie bevindingen)

| Route | Resultaat |
|---|---|
| `wijzigTarief`: vandaag / toekomst gepland / lager zonder en met akkoord | ok (kopie volgt historie; weigering met `verlaging:true`; niets gewijzigd bij weigering) |
| `wijzigTarief`: twee wijzigingen zelfde datum | ok (één regel per datum, tweede verbetert) |
| `wijzigTarief`: twee keer klikken, ook gelijktijdig (`Promise.all`) | ok (tweede: "stond er al", één regel) |
| `wijzigTarief`: datum vóór start | ok (begrensd, melding) |
| `wijzigTarief`: bedrag 0, -5, abc, leeg, spaties, 1e3 | ok (geweigerd, Nederlandse melding) |
| `wijzigTarief`: "1.000,50" | ok (1000,50). "1,000.50" wordt ook als 1000,50 gelezen |
| `wijzigTarief`: ongeldige datum "2026-02-30" | werkt, melding te algemeen (bevinding L2) |
| `wijzigTarief`: onbekende of kapotte inzet-id | ok |
| `verbeterTarief` lager zonder akkoord, datum-botsing, bedrag 0, regel van andere inzet, twee keer dezelfde | ok |
| `trekTariefIn`: geldende regel, enige regel, regel van andere inzet, twee keer | ok (alle geweigerd, andere inzet onaangetast) |
| `createInzet` "1.000,50" met toekomstige start | ok (kopie 1000.50 per start, één beginregel); 0, abc, -3, leeg geweigerd |
| `updateInzet` | ok (rakt tarief niet, ook als een oud formulier tarief meestuurt; ook door de eigen tests) |
| Goedkeuren werkopdracht en tarievenbrief: lager zonder akkoord, met akkoord, toekomst gepland, run zet op datum, afwijking blijft | ok |
| Goedkeuren: verlaging t.o.v. een gepland hoger tarief | **fout** (B1) |
| Goedkeuren werkopdracht met `tariefHistorie` met lagere regel | **fout** (B2) |
| Inzetafspraak: nieuw = beginregel, gepland, lager zonder akkoord geweigerd, met akkoord, afwijking blijft | ok |
| Inzetafspraak: verlaging t.o.v. gepland hoger tarief | **fout** (B1) |
| Indexatieformulier: gepland, direct, twee keer stapelt niet, afwijking blijft (met melding), negatieve indexatie wordt overgeslagen | ok |
| Indexatiebon: lager wordt overgeslagen, hoger via historie, afwijking blijft | ok |
| Excel-import: nieuw = beginregel, herimport met ander tarief verandert niets (geteld), leeg tarief wordt gevuld, afwijkende inzet blijft ook na run | ok. Tarief 0 in het bestand wordt als 0,00 vastgelegd (L3, niet nieuw) |
| Knoppen nalopen: "inzet klopt", "historie klopt", twee keer, verkeerd gezien tarief, leeg tarief (alleen "historie klopt"), beëindigde inzet | ok |
| Dagelijkse run bij een afwijking (ook met een ingaand gepland tarief) en `runDailyRules` met willekeurige historie | ok (kopie onveranderd) |
| Kopie zonder datum + gepland tarief, op de datum | **fout** (B3) |

## 3. Browser (1400 en 390 breed; verse database via `setup.sh` op poort 3262)

| Punt | Resultaat |
|---|---|
| Inzetpagina toont tarief als tekst "€ 101,00 per uur sinds 01-01-2025" en knop Tarief wijzigen; formulier heeft geen tariefvelden | ok |
| Tarief wijzigen: "abc" | ok: "Nieuw tarief: vul een bedrag groter dan 0 in, bijvoorbeeld 95,50", invoer "abc" blijft staan, dialoog blijft open |
| Vandaag (105): "Vastgelegd: € 105,00 per uur vanaf 02-12-2026", pagina toont € 105,00 sinds 02-12-2026 | ok |
| Toekomst (110 per 01-01-2027): "Gepland: ... Tot dan blijft het huidige tarief gelden", tarief blijft 105, historie toont blok GEPLAND | ok |
| Lager (90): knop "Tarief vastleggen" uitgeschakeld met "Bevestig eerst dat het tarief omlaag gaat." tot het vinkje; daarna € 90,00 | ok |
| Datum vóór start: "De ingangsdatum lag vóór de start van de inzet en is 01-06-2023 geworden." | ok |
| Historie: "geldt nu" bij de juiste regel | ok |
| Regel verbeteren (95,00 naar 96,50): "Verbeterd: € 95,00 per 01-06-2023 is nu € 96,50", bron "verbeterd door" | ok |
| Gepland tarief intrekken: bevestiging "Gepland tarief intrekken?", daarna weg; bij een geldende regel geen Intrekken-knop | ok |
| Opslaan van het inzetformulier verandert het tarief niet (functie gewijzigd, tarief € 90,00 vóór en na) | ok |
| Lijst Inzetten: teken "↗" en "(gepland: € 99,00 vanaf 01-02-2027)" | ok |
| Melding "3 inzetten hebben een tarief dat niet klopt met de historie" en lijst `/inzetten?status=tarief` | ok |
| Knop "Tarief op de inzet klopt" (Jelle): tarief blijft € 99,00, inzet van de lijst; "Historie klopt" (Paul 110 naar 120, Andre leeg naar 118): tarief aangepast, inzet van de lijst; daarna "Niets meer na te lopen" | ok |
| Inbox werkopdracht Andre Epker 118 naar 88: Goedkeuren uitgeschakeld tot het vinkje "het tarief gaat omlaag"; daarna goedgekeurd en tarief € 88,00 sinds 08-09-2026 gelijk aan de historie | ok |
| Inbox inzetafspraak (Frans Berrier): goedgekeurd, inzet met € 95,10 en één beginregel | ok met kanttekening (L1) |
| Nieuwe inzet met "1.000,50": inzet toont € 1.000,50 per uur vanaf 04-01-2027, historie één beginregel; "abc" geeft de melding en behoudt invoer | ok |
| Maandoverzicht-voorbeeld (Instellingen) toont hetzelfde tarief als de inzetpagina, gepland tarief niet (Sander € 90,00, Andre € 88,00, Paul € 120,00) | ok. Bedrag boven de 1000 staat er als "€ 1000,50/uur" zonder punt (L4) |
| Conceptmail ("Tarief: € 95,10 / 120,00 / 88,00 / 97,00") tonen het tarief van de inzet | ok |
| Facturatie | niet te vergelijken: de facturatiepagina toont geen tarief |
| 390 breed: inzetpagina, dialoog (358 breed), verbeter-dialoog, lijst als kaarten, lijst nalopen met knop; geen horizontale scroll | ok |
| Consolefouten en mislukte verzoeken | geen consolefouten. Alleen afgebroken RSC-verzoeken bij een reload direct na een actie. `/inzetten/nieuw` geeft 500 (zie L5) |

## 4. Bestaande controles

- `pnpm exec tsc --noEmit -p .`: exit 0.
- `pnpm exec vitest run`: 83 bestanden, 537 tests, alles groen (zonder mijn probe).
- `git diff 0c0833a --stat -- lib/db`: leeg.

## 5. Bevindingen

**B1 (middel). De server weigert een verlaging t.o.v. een gepland hoger tarief niet bij goedkeuren en inzetafspraak.** `approve.ts` (werkopdracht en tarievenbrief) en `apply-inzetafspraak.ts` vergelijken het nieuwe tarief alleen met het tarief op de inzet (de kopie) en geven daarna `verlagingAkkoord: true` door aan `legTariefVast`. Stappen: inzet met kopie 100,00 en historie 100,00 (2025-01-01) + 120,00 (2027-01-01 gepland); keur een tarievenbrief goed met 110,00 per 2027-06-01 zonder akkoord. Resultaat: toegepast, historie krijgt 110,00 per 2027-06-01, dus een verlaging van 120 naar 110 zonder akkoord. "Tarief wijzigen" weigert dezelfde invoer wel ("Het tarief gaat omlaag"). Probe-uitvoer: `afgewezen: false [["2025-01-01","100.00"],["2027-01-01","120.00"],["2027-06-01","110.00"]]` voor tarievenbrief en voor inzetafspraak. Oplossing: dezelfde controle als `legTariefVast` (tarief op de ingangsdatum) gebruiken.

**B2 (middel). Een lager tarief via de `tariefHistorie` van een werkopdracht heeft geen akkoord nodig.** Alleen `persoon.tarief` wordt tegen de kopie gecontroleerd; regels uit `tariefHistorie` gaan zonder controle de historie in en `herberekenHuidigTarief` zet daarna de kopie. Stappen: kopie en historie 118,00; werkopdracht met `tarief` 118 en `tariefHistorie` [100,00 per 2026-01-01] zonder akkoord. Resultaat: goedgekeurd, kopie wordt 100,00 per 2026-01-01. Met `tarief: null` en historie [90,00 per 2026-01-01]: kopie wordt 90,00. Oud gedrag was gelijk, maar het opgegeven uitgangspunt ("de SERVER dwingt dat af, ook bij werkopdracht") geldt hier dus niet. Realistisch pad: het document noemt het tarief niet maar wel een tarieventabel.

**B3 (middel, laag als productie dit niet heeft). Een tarief met lege `tarief_geldig_vanaf` gaat niet in op de datum van een gepland tarief.** Inzet met tarief 100,00, datum leeg, historie 100,00 (2024-01-01) + 110,00 (2026-12-15 gepland). Op 02-12 klopt alles; op 15-12 en daarna blijft de kopie 100,00 (datum leeg), want `controleerKopie` kan zonder kopiedatum geen `gaat_in` vaststellen en meldt een afwijking. De inzet staat op de lijst Tarieven nalopen, dus het is zichtbaar, maar de bedoelde verhoging gaat niet automatisch in (onderfacturatie tot iemand kiest). Oud activeerde die wel. In de matrix: 12 inzetten per historietype van de typen met een geplande regel. Voorstel: de datum van de beginregel (of startdatum) als kopiedatum behandelen wanneer de kopie al klopt met de beginregel.

**L1 (laag). Beginregel kan na een inzetafspraak ná de startdatum van de inzet liggen.** Bestaande inzet (Frans Berrier, start 23-12-2026, tarief 95,10 zonder datum); de inzetafspraak zet de start op 02-11-2026 met hetzelfde tarief. `zorgVoorBeginregel` draait vóór de wijziging van de start en legt de regel op 23-12-2026; er volgt geen nieuwe regel omdat het tarief gelijk is. Resultaat: historie "23-12-2026 € 95,10 begintarief" bij een inzet die per 02-11-2026 loopt. Gevolg: voor datums tussen start en de regel is `tariefOpDatum` leeg, dus een verlaging op die datums wordt niet als verlaging herkend.

**L2 (laag).** "2026-02-30" als ingangsdatum geeft de algemene melding "Er ging iets mis bij het opslaan of ophalen van gegevens" in plaats van "vul een geldige datum in". "9999-12-31" wordt als gepland tarief geaccepteerd (intrekbaar). Bedragen vanaf 1.000.000 krijgen de melding "groter dan 0" (misleidend). "12,345" wordt 12,35.

**L3 (laag, niet nieuw).** Excel-import legt een tarief van 0 vast als beginregel (0,00).

**L4 (laag, niet nieuw).** Het maandoverzicht toont "€ 1000,50/uur" zonder duizendtalpunt, de inzetpagina "€ 1.000,50".

**L5 (laag, waarschijnlijk niet nieuw).** `/inzetten/<geen-uuid>` geeft HTTP 500 ("Failed query ... params: nieuw,1") in plaats van 404. Niet vergeleken met oud.

**L6 (laag, opmerking).** In de Inbox geldt bij een tarievenbrief het aanvinken van een regel met een lager bedrag zelf als akkoord (`verlagingAkkoord: toepassen && bedrag < huidigTarief`); er is geen apart vinkje. Bij een werkopdracht is het vinkje er wel (getest in de browser). Niet in de browser met een tarievenbrief geprobeerd.

## 6. Niet getest

- Tarievenbrief en indexatiebon in de browser (alleen werkopdracht en inzetafspraak; brief en bon alleen met de probe).
- Excel-upload via het scherm (alleen `importFactureerOverzicht` in de probe).
- Verschiltest op echte productiegegevens; alleen de seed en de matrix. Of inzetten met een lege `tarief_geldig_vanaf` in productie voorkomen (B3) is onbekend.
- Gelijktijdigheid met echte parallelle databaseverbindingen (PGlite is één verbinding).
- Facturatiepagina vergeleken met het tarief: die toont geen tarief.
- Mobiel: alleen de dialogen, de lijst en de nalooplijst; Inbox niet op 390.

## 7. Opruimen

Server (`next dev -p 3262`) gestopt, extra worktree `hertestB/oud` verwijderd, probe niet meer in `tests/`, `git status` schoon, worktree staat op c0afaaf.

## 8. Verwerking (orchestrator, 2 december 2026)

| Bevinding | Status | Wat er is gedaan |
|---|---|---|
| B1 verlaging t.o.v. een gepland hoger tarief (werkopdracht, tarievenbrief, inzetafspraak) | gefixt, getest | De routes geven het echte akkoord door aan `legTariefVast`, dat weigert als het bedrag lager is dan wat op de ingangsdatum geldt. De weigering komt terug als `VerlagingNietBevestigd` met de regel erbij (`lib/review/verlaging.ts`); het scherm toont dan bij die persoon of regel het vinkje. In de browser nagelopen: melding "gaat omlaag van € 95,00 naar € 88,00 per 01-06-2027", knop uit tot het vinkje, daarna goedgekeurd en gepland. |
| B2 lagere regel in de tarieventabel van een werkopdracht | gefixt, getest | Na het schrijven van de tabel vergelijkt de server wat vóór en na geldt op vandaag en op elke latere ingangsdatum (`verlagingDoorHistorie`); gaat het omlaag, dan alleen met akkoord. Een tabel die alleen het verleden aanvult (75 → 88, nu 88) vraagt geen akkoord. |
| B3 inzet zonder "tarief geldig vanaf" met een gepland tarief | gefixt, getest | Zonder datum geldt het tarief sinds het begin: is het gelijk aan de eerste historieregel, dan gaat een gepland tarief op zijn datum in. Past het niet bij de eerste regel, dan blijft het een afwijking. |
| L1 beginregel na een vervroegde start | gefixt, getest | De beginregel schuift mee naar de nieuwe startdatum (inzetafspraak, werkopdracht, inzetformulier), alleen als op de inzet geen "tarief geldig vanaf" staat; het bedrag blijft. |
| L2 meldingen bij een datum die niet bestaat of een te groot bedrag | gefixt, getest | "Vul een geldige datum in" (30 februari, en buiten 1990–2100); de hint noemt nu ook de bovengrens van 10.000. |
| L3 Excel-import legt tarief 0 vast | niet gedaan | Niet nieuw; valt buiten dit onderdeel. |
| L4 maandoverzicht toont "€ 1000,50" zonder punt | niet gedaan | Niet nieuw; schoonheidsfout. |
| L5 `/inzetten/<geen-id>` geeft een foutpagina in plaats van "niet gevonden" | niet gedaan | Niet nieuw; geldt voor alle detailpagina's. |
| L6 tarievenbrief: een lagere regel aanvinken is het akkoord | geen probleem | Zo ontworpen in de testronde (B-113): lagere regels staan niet vanzelf aan en hebben een waarschuwing. |

Daarnaast bij het zelf nalezen gevonden en gefixt (elk met een test): een gepland tarief ging niet in bij een inzet waarvan het einde al besloten is maar die nog doorloopt; "Tarief op de inzet klopt" kan het bedrag op de inzet nooit veranderen; de teller op de lijst "Tarieven nalopen" stond op 0; meldingen na goedkeuren tonen datum en bedrag in gewone notatie.
