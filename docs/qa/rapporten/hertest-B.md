# Hertest B (commit 3d74ae5): regels, indexatie, datums, beoordelen, intake, tarieven, facturatieregels
Methode: volledige suite 72 bestanden / 411 tests groen; eigen probe `_hertest-b.test.ts` (kopie naast dit bestand, uit de repo verwijderd); browser-runs met Playwright (b*.js, shots/).

| ID | oordeel | hoe getest | wat ik zag |
|---|---|---|---|
| B-039 | ok | browser + probe | Contractformulier: 31 februari -> "Februari heeft geen 31 dagen..." en niet opgeslagen; 1 juli wel. Probe: contracten met "31-12"/"15-09"/"13-40" rechtstreeks in de database: run crasht niet, waarschuwing in het log, acties voor andere inzet gemaakt. "Acties bijwerken" 2x in browser: 2e keer "niets te veranderen", geen dubbelen |
| B-040 | ok | probe + bestaande test einde-acties-qa | Verlengen/beëindigen met mail: mail-actie blijft na 2 runs open |
| B-041 | ok | probe | Raam met NOVK's (geërfde indexatie), beide volgordes: 1 aanvraag per raam, nieuwe NOVK-inzet apart uitgesloten |
| B-042 | ok | probe + browser | 2x verwerken: tarief 104,60, 1 historieregel. Bon in browser: tweede keer "Al afgehandeld" |
| B-043 | ok | probe | Correctie-actie: "t/m week 44 (periode 11, afgesloten 04-11-2026) ... vanaf periode 12 (week 45)" |
| B-044 | ok | probe | Verstuurde verlengingsactie wordt na het besluit afgerond |
| B-045 | ok | probe | Opzeg 90 dgn: actie op 1 okt met uiterlijk 02-10 (niet meer na de deadline) |
| B-046 | ok | probe (DB, 6 runs rond de jaarwisseling) | Maximaal 1 open "Tariefverhoging voorstellen" |
| B-047 | ok | probe + bestaande test | Maar 1 open "Einddatum controleren" na 4 kwartalen; Contract opvragen via bestaande test (niet zelf) |
| B-048 | ok (bestaande test) | herinneringen-qa.test.ts gelezen en gedraaid | Niet zelf onafhankelijk geprobeerd (geen mail) |
| B-049 | ok (bestaande test) | idem | Mislukte mail stopt de rest niet; gemiste dag wordt ingehaald |
| B-050 | ok (bestaande test) | concept-versturen.test.ts gedraaid | Niet zelf onafhankelijk |
| B-051 | ok (bestaande test) | kwartaal.test.ts | CBS-jaar conceptmail |
| B-052 | ok | bestaande test onder TZ=Europe/Amsterdam + probe | datums-tijdzone, periods: groen; 1 jan 2027 -> periode 1 van 2027 |
| B-053 | ok | probe 2026-12-28 | "vanaf periode 1 van 2027" |
| B-054 | ok (bestaande test) | indexatie-qa.test.ts | Niet zelf |
| B-055 | ok | probe | "Q 1"=1, "4e kw"=4, "jan. 2022"=1, "CAO K1"=null |
| B-056 | ok | probe | 2027-W53 geweigerd, 2026-W53 geaccepteerd |
| B-057 | ok (bestaande test) | cbs.test.ts | Niet zelf |
| B-065 | ok | probe + bestaande test + browser | Walter~Karin Terpstra: geen voorselectie, waarschuwing; Karins inzet onaangeroerd. Browser planning: "Klaes Van Dulst" niet gekoppeld |
| B-066 | ok | browser + probe | Browser: na goedkeuren "Verwerkt op 02-12-2026 door Dev gebruiker" + links (contract, inzet, actie), knop wordt "Al afgehandeld" (disabled). Probe: 2 gelijktijdig -> 1 geslaagd, 1 "Deze mail is al verwerkt..."; 3e poging ook geweigerd; 1 contract |
| B-067 | ok (bestaande test) | intake-robuust.test.ts gelezen | Volgt het rapportpad (M0 ok, M1 503, M2); geen Graph hier |
| B-068 | ok | browser | Werkopdracht en tarievenbrief: scherm toont "nu -> wordt" en "Blijft staan"; titel/start/einddatum/nummer blijven; VHB-RAM-2022-005 behoudt nummer |
| B-069 | ok (bestaande test) | tarieven-historie.test.ts gelezen | Scenario's gelijk aan rapport (2027-brief, late brief, oude bon); in browser werkopdracht met datum in verleden goed in historie |
| B-070 | ok | probe + bestaande test | "Jan de Vries"/"Johan de Vries" en "van den/van der Berg" verschillende genormaliseerde namen |
| B-071 | deels | bestaande test (excel) | Handmatig tarief/status/einddatum/notities/opmerking blijven; dubbele inzet na gecorrigeerde startdatum bewust niet opgelost (zoals index zegt) |
| B-072 | ok | probe + browser | Beëindigd-vooruit inzet: regels t/m 2026-12 |
| B-073 | ok | probe | Zonder startdatum: alleen vanaf aanmaakdatum; startdatum gecorrigeerd -> regels vóór 10 verdwijnen |
| B-074 | ok (bestaande test) | intake-robuust | |
| B-075 | ok (bestaande test) | intake-robuust | |
| B-076 | ok (bestaande test) | intake-robuust | Melding bij Word/te grote PDF (geen docx-lezer, zoals index) |
| B-077 | ok (bestaande test) | beoordelen-koppelen | |
| B-078 | ok (bestaande test) | beoordelen-eenmalig | |
| B-079 | ok | probe | Gemeente Amsterdam~Rotterdam score 2 maar "sterk"=false; BAM-afkorting 0; andere KvK 0; geen voorselectie |
| B-080 | ok (bestaande test) | beoordelen-eenmalig | |
| B-081 | ok | browser + bestaande tests | Inzet: einddatum vóór start -> "De einddatum ligt vóór de startdatum.", tarief -5 -> "vul een bedrag in", niet opgeslagen. Ongeldig factuur-e-mail niet opgeslagen (geen zichtbare melding gezien) |
| B-082 | ok | grep + browser | Knop "Periodes aanvullen" bestaat niet meer |
| B-083 | ok | browser | Boris uit dienst: einddatum -> uitdienstdatum; Weer in dienst: actief en einddatum 16-01-2027 terug |
| B-084 | ok (bestaande test) | regels-medewerkers-excel | |
| B-085 | ok (bestaande test) | intake-robuust | |
| B-103 | ok | probe + bestaande test | Na verlengen met mail: oude acties dicht, geen tweede open "Einde beoordelen" |
| B-112 | ok | browser + bestaande test | Bon: regel met lager tarief staat uit ("Lager dan nu; niet vanzelf aangevinkt"); Boris zonder inzet bij die klant: "geen lopende inzet bij de klant van de bon", niet aangepast; aangevinkt wel toegepast. Server: bestaande test |
| B-113 | deels | browser + bestaande test | Werkopdracht: waarschuwing "tarief gaat omlaag 118 -> 88", goedkeuren pas na aanvinken; bon met ingangsdatum 2020 begrensd op start inzet (2024-12-02 / 2024-02-01). MAAR: "Tariefverhoging voorstellen" voor Epker blijft open met oude tekst (huidig tarief 118) en blijft dat na 3 runs; server dwingt verlagingsvinkje bij werkopdracht niet af (bekend) |
| B-114 | ok | browser + bestaande test | Genegeerd: "Terughalen", goedkeurknop disabled "Al afgehandeld"; na terughalen weer te beoordelen |
| B-115 | ok | browser + probe | Periode 12: alleen lopende inzetten; Frans Berrier (nieuw, start 2 nov) verschijnt na run; Boris na uit/in dienst nog erin |
| B-116 | ok | browser + bestaande test | Dubbel verwerken weg; toewijzen = keuzelijst die direct opslaat met "Opgeslagen"; kaart heet nu "Indexatie en CBS" met leesbare zin. "Ongedaan maken" niet gezien na toewijzen (alleen "Opgeslagen") |

## Nieuwe fouten / opmerkingen
1. (B-113-restant) Na goedkeuren werkopdracht met terugwerkend tarief (88 per 08-09-2026, tarief was 118) blijft de actie "Tariefverhoging voorstellen" open met verouderde tekst. Oorzaak: opruimen sluit alleen als de tariefdatum later is dan de aanmaakdatum van de actie. Stappen: werkopdracht goedkeuren -> Acties bijwerken 2x -> /acties.
2. Nieuwe inzet via inzetafspraak (start 2 nov) krijgt direct "Loopt deze inzet nog zoals afgesproken?" met uiterlijk 15-10-2026 (over tijd), vóór de start. Cosmetisch.
3. Indexatiebon "Verwerkt": Jelle Schenk staat zowel bij verwerkte inzetten als in "Overgeslagen: ... Jelle Schenk" (waarschijnlijk tweede bonregel); verwarrend.
4. Weer in dienst zonder bevestiging; eerder gesloten acties ("Verlenging uitvragen") blijven "Genegeerd" tot de engine ze zelf weer maakt.
Geen crashes in het serverlog.

## Niet te testen
Echte mail/Graph, echte LLM-extractie, sync/webhook (B-067, B-074..076, B-085 alleen via bestaande tests met nagebootste Graph); mail versturen (B-048..051 alleen bestaande tests); een ongeldig e-mailadres bij klant gaf geen zichtbare foutmelding (niet opgeslagen).
