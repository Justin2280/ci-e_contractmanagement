# Hertest C (schermen en gebruiksgemak), commit 3d74ae5, 2 dec 2026

Shots: /tmp/claude-0/-home-user-ci-e-contractmanagement/43d3ab7c-42be-50a2-af56-26fb80ee2428/scratchpad/qa/hertestC/shots/ (hierna `shots/`). Scripts in dezelfde map.

## 1. Bevindingen

| ID | Oordeel | Wat ik deed | Wat ik zag | Screenshot |
|---|---|---|---|---|
| B-086 | ok | Inzet Paul openen, zonder vinkje "startdatum nog niet definitief" Opslaan; daarna nog 6 keer opgeslagen met wijzigingen | "Opgeslagen", vinkje blijft uit, geen "startdatumVoorlopig"-fout | inz-2-opslaan |
| B-087 | ok | 390x844 alle 11 hoofdpagina's + 13 detailpagina's; menuknop geopend, alle 10 links aangeklikt | Menuknop "Menu" linksboven, lade met alle 10 links, sluit met X/Escape/na klik; scrollWidth = 390 overal | mob-menu, mob-na-klik-acties |
| B-089 | ok | Conceptmail Boris: Aan leeg en "geen-mailadres" + Opslaan; kijken naar knoppen | Zichtbare uitleg bij de uitgeschakelde knoppen ("werken pas als de koppeling … is ingesteld … sla op, kopieer en verstuur zelf"); oranje melding "Ontvanger ontbreekt of is geen geldig e-mailadres. Opslaan kan wel; versturen pas als …", rode rand. Opslaan blijft toegestaan (bedoeld). Versturen zelf niet te testen (geen Graph) | ml-2-ongeldig |
| B-091 | ok | /tevredenheid op 1400 en 390 | "Openstaande uitnodigingen" past in de kaart, kolommen Ronde, Status, Doen zichtbaar; geen horizontaal scrollen. "Mail"/"Overslaan" zijn nog kleine tekstlinks (zie nieuwe punten) | tevredenheid-1400, tevredenheid-390 |
| B-093 | ok | Klant VHB: Bewerken (Erik), telefoon wijzigen, Opslaan; vinkje jaarlijks bij Erik zetten; Verwijderen; Nieuwe klant | Knop "Bewerken" per contact, "Opgeslagen."; vinkje verhuist van Nancy naar Erik (maar 1 badge); Verwijderen vraagt inline "Petra Jansen verwijderen? Ja, verwijderen" | kl-2-vhb, kl-5-na-bewerken, kl-6-verwijder |
| B-095 | niet te testen (deels gezien) | Seed bevat geen verwerkte tevredenheidsmail; wel een planningsmail goedgekeurd | Blok "Verwerkt op 02-12-2026 door Dev gebruiker." met links naar inzetten/medewerkers en regel "Overgeslagen: …" werkt voor planningsmail. Tevredenheidsmail (soort/ontvangen leeg, Opnieuw verwerken) niet kunnen herhalen | ib-verwerkt-1400 |
| B-097 | deels | Hele app doorzocht (zie punt 9) | Meeste ruwe waarden weg uit schermen; nog stuk: Inbox-detail (ISO-datums, "€ 96.00", "634.25 uur", "tot einde_opdracht", "tot ntb"), Medewerkerpagina gemiddelden "2.64"/"4.45", oude acties "(einde_opdracht)"/"(ntb)" (bekend) | ib-Indexatie-1400, mw-4-uit-dienst |
| B-098 | ok | Dashboard-tegels vs menu vs lijsten, ook na wijzigingen | Open acties tegel = menubadge = lijstkop; Mails 6/6/6; "Loopt af binnen 90 dagen" 2 = 2 rijen in blok; tevredenheid telt niet mee (3 apart) | dashboard-1400 |
| B-099 | ok | Zoeken op /inzetten: "VHB-NOVK", "JOB161110", "Huizer", "nieuw zuid" | 1, 1, 1 en 5 resultaten (5 = alle Nieuw-Zuid-inzetten incl. mijn testinzetten) | |
| B-100 | deels | Tarief "0", leeg, "1.000,50", daarna 104,00 | 0 geweigerd ("vul een bedrag in, bv 95,50"); nieuwe inzet krijgt "Begintarief"; maar handmatig opslaan op Paul gaf een regel "Handmatig gewijzigd" met dezelfde ingangsdatum (01-01-2025) als de bestaande "Indexatie"-regel; en bij 1.000,50 stond bovenaan de historie nog € 104,00 terwijl het tarief 1000,50 was. Leeg tarief geeft "Opgeslagen" (wat gebeurt er dan: onduidelijk) | inz-4-na-bedrag |
| B-101 | niet getest | Niet in mijn rapport-pad bekeken (alleen klant op inzet) | - | |
| B-102 | ok | Medewerkers > Paul > "Uit dienst melden…"; Annuleren; daarna bevestigen; Weer in dienst | Venster: "Paul … uit dienst per 02-12-2026. 1 lopende inzet wordt op die datum beëindigd: … (nu tot 28-03-2027). Open acties … gesloten. Met 'Weer in dienst' zet je dit later terug." Na Annuleren niets gewijzigd. Bevestigd: inzet Beëindigd; Weer in dienst: "1 inzet hersteld", einddatum 28-03-2027 en status Actief terug | mw-3-uitdienst |
| B-104 | ok | Fouten: tarief "abc", einddatum vóór start (Vaste datum), instellingen -5 en dag 45, lege/spatie-titel actie | Nederlandse meldingen ("De einddatum ligt vóór de startdatum.", "moet minimaal 7 zijn", "Datum voor het jaarlijkse formulier is niet geldig. Kies … 15 januari.", "Vul een titel in."); invoer blijft staan. Leeg verplicht veld toont de browser-eigen tekst (in mijn Chromium Engels "Please fill out this field."; in een Nederlandse browser vermoedelijk Nederlands) | inz-5b-einddatum-fout, in-2-onzin2 |
| B-105 | ok | /inzetten "Nieuwe inzet": bestaande medewerker (Jelle Schenk, 99,25) en nieuwe naam (Testpersoon Hertest, 1.050,00) | Beide komen uit op de nieuwe inzet met "Begintarief" in de historie (€ 99,25 / € 1.050,00 vanaf 15-12-2026); leeg formulier wordt tegengehouden | nw-nieuwnaam |
| B-106 | deels | Inzetlijst, contractlijst en -detail | Verstreken einddatum rood met "verstreken" (Epker 22-11-2026); status blijft "Actief" (bekend). Contract 041802483-010594 heeft in de lijst "Te beoordelen" maar op de detailpagina status "Actief" en "Geen bron-e-mail", geen banner/link naar de bronmail | inzetten-1400, co-4-teb |
| B-107 | ok | Verwijderen met bevestiging; klant "VHB" aanmaken | Bevestiging aanwezig; "VHB is al bekend als andere naam van klant Van Hattum en Blankevoort b.v." (geweigerd). Verwijderen van een contact dat contactpersoon van een inzet is: niet apart getest | kl-8-vhb |
| B-108 | deels | Dashboardtegels, lijsten | Tegels zijn links (Open acties > /acties, Mails > /inbox, Lopende > /inzetten); "Loopt af binnen 90 dagen" opent /inzetten?sort=einde (gesorteerd, niet gefilterd op 90 dagen). Inzetten heeft zoeken/filter/sorteren; Contracten nog niet (geen zoeken/filter/sorteren). Geen kruimelpad/terug-link op detailpagina's | contracten-1400 |
| B-109 | ok | Inzetformulier Paul | In beeld: Klant, Project, Functie, Status, Uurtarief+geldig vanaf, Startdatum, Einddatum, Actiehouder, Projectleider (9-10); rest onder "Meer velden" | inz-4-na-bedrag, inz-6-meer-velden |
| B-110 | ok | Bedrag "1.000,50", tarief na opslaan, placeholders, contact toevoegen, Excel-veld | "1.000,50" geaccepteerd (veld toont daarna "1000,50"; historie "€ 1.000,50"); "Bestand kiezen / Geen bestand gekozen"; geen consolewaarschuwingen. Skip-link "Naar de inhoud" bovenaan aanwezig. Tarief in inzetformulier toont "104,00" (komma) | |
| B-111 | ok | Handmatige actie met en zonder datum, lege/spatie-titel, afronden, Alle, Heropenen | Zonder datum: "Actie "Hertest zonder datum" toegevoegd." (rij met "geen datum"); met datum 20-12-2026 en toelichting werkt, blijft na herladen; spaties: "Vul een titel in."; Afgerond > in Alle "Heropenen" > "Weer open: …" | act-10-zonder-datum, act-12-alle-met-afgerond |
| B-116 | ok | /acties: toewijzen via keuzelijst, herladen; Afgerond en Negeren met Ongedaan maken; Acties bijwerken | Toewijzing toont "Opgeslagen" en blijft na herladen; Afgerond/Negeren geven melding "Afgerond: … / Genegeerd: …" met "Ongedaan maken" (werkt); "Acties bijgewerkt (…): 0 nieuw, 0 weer open, 1 vanzelf afgerond." Dubbel verwerken indexatieformulier niet getest | act-1-toewijzen, act-2-afgerond |
| B-117 | ok | Facturatie, zie punt 1 | Vinkje toont "opgeslagen", "Iedereen gefactureerd" met bevestiging, "Periode afronden" geeft badge "Afgerond" en knop "Heropenen" | fact-1, fact-4, fact-7 |
| B-118 | deels | Instellingen: validatie, uitleg, termen | Validatie en meldingen werken; uitgeschakelde knoppen/koppelingen hebben uitleg ("Niet ingesteld — vraag de beheerder …"). Technische termen weg uit koppelingenblok. Rest: zie nieuwe punten (veel velden in Bewakingsregels) | in-2-onzin2, in-3-koppelingen |
| B-119 | ok | Planningsmail Han de Jong op 1400 en 390; goedgekeurd | Lijst leesbaar op 1400 (kolommen Ontvangen/Van/Onderwerp/Soort/Status) en als kaartjes op 390; afzender "Nancy Hage", "Han de Jong", "Justin de Weert"; "Afzender is al contactpersoon" (uitgegrijsd, geen dubbel contact aanbieden) | inbox-1400, inbox-390, ib-4-1400 |

## 2. De negen punten

1. **Facturatie: werkt.** /facturatie opent direct periode 12 (2026, weken 45-48, 05-11 t/m 02-12) met vorige/volgende (links werken; eerste klik in dev duurt door compilatie). Melding "In periode 11 staan nog 7 mensen open → Ook nog open: periode 10 (5), periode 9 (5) en 8 eerdere periodes" met links. Twee vinkjes direct opgeslagen ("opgeslagen"), na herladen gelijk. Opmerking slaat op bij verlaten veld, blijft na herladen. "Iedereen gefactureerd" vraagt "Alle 6 openstaande regels … zetten?" met Ja/Annuleren; daarna 7 van 7. "Alle periodes" (/facturatie/overzicht, "Naar de periode van nu"), afronden en heropenen werken. Op 390 passen vinkjes, Opmerking is half afgesneden binnen de tabel (scrollt binnen kader).
2. **Klanttevredenheid apart: werkt.** Dashboard-blok "Klanttevredenheid 3" naast "Acties" en op /acties eigen blok onderaan. Tegel "Open acties", menu-badge "Acties" en lijstkop komen overeen (12 = 12 = 12; later 15/15/15 na mijn testacties en 11/11 na goedkeuren planningsmail). Eenmalig zag ik in het begin kopjes Nu doen 11 + Binnenkort 2 = 13 tegenover tegel/badge 12 (de verstuurde "Verlenging uitvragen" van Epker stond in "Nu doen" maar werd vlak daarna "vanzelf afgerond"; kopje "Wacht op reactie 0" terwijl die kaart toen in Nu doen stond). Op de weergave "Alle" staan de tevredenheidsacties tussen de gewone (geen eigen blok) en is de lijst plat, niet per inzet.
3. **Acties: werkt.** Eén kaart per inzet (Andre Epker 3 acties in één kaart). Toewijzen = keuzelijst, direct "Opgeslagen", blijft. Afgerond/Negeren met melding en "Ongedaan maken". Handmatige actie met/zonder datum werkt; lege titel: browserbubbel (Engels in mijn browser), spaties: "Vul een titel in.". Weergave "Alle" met "Heropenen". Knop "Acties bijwerken" meldt resultaat.
4. **Inzet: werkt, met kanttekening tariefhistorie.** Zie B-086/100/104/105/109. "Nieuwe inzet" (7 velden) werkt voor bestaande en nieuwe naam, komt uit op de nieuwe inzet met beginregel. Zoeken op contractnummer en "nieuw zuid" werkt. Kanttekening: dubbele ingangsdatum in tariefhistorie (B-100) en historie loopt achter op het tarief.
5. **Klant en contract: werkt.** Contactpersoon Bewerken/Verwijderen met bevestiging, "Nieuwe klant" als knop (?nieuw=1), contractformulier ~10 velden + uitklapblokken "Indexatie" en "Facturatie en voorwaarden"; indexatiemoment als dag + maandkeuzelijst ("1 januari"). Niet getest: einddatum vóór startdatum op contract met "Vaste datum".
6. **Instellingen: werkt.** Dagelijks bovenaan (Bewakingsregels, Klanttevredenheid, Schrijfstijl), daaronder "Zelden nodig" met ingeklapt Koppelingen en beheer. Test B-120: afzendernaam/cc, inhaaldagen en bewakingsdagen apart opgeslagen: alle drie bleven staan na herladen. Uitgeschakelde knoppen zeggen waarom ("Niet beschikbaar: de koppeling met de mailbox is niet ingesteld (vraag de beheerder)"). Wel nog 12+ velden in Bewakingsregels.
7. **Inbox en Medewerkers: werkt.** Lijst leesbaar op beide breedtes. Verwerkte mail toont "Verwerkt op … door …" met links en "Overgeslagen: …". "Uit dienst melden…" toont eerst een venster (zie B-102).
8. **Menu en smal scherm: werkt.** Menuknop op 390, lade met alle pagina's, geen zijwaartse scroll op 24 geteste pagina's. Volgorde: Dashboard, Inbox, Acties, Inzetten, Medewerkers, Klanten, Contracten, Facturatie, Klanttevredenheid | Instellingen. Dev-overlay-knop ("N") overlapt "Uitloggen" (alleen dev).
9. **Woorden en notatie: werkt grotendeels niet overal.** Resterende plekken:
   - Inbox-detail (alle contract/indexatie-mails): "tot einde_opdracht" (Nieuw-Zuid bij Indexatie-mail), "tot ntb" (Frans Berrier, Walter), ISO-datums "2024-01-01–2026-11-22", "tot 2027-01-16", "2026-10-23–ntb" in de klantlijst; "Einddatum (bij vast)"; "Soort einde: Vast" naast "Vaste datum" elders.
   - Inbox Indexatie-akkoord: "634.25 uur", "954.75 uur" (punt), "correctie € 1708,29" (geen duizendtal), "Tarief in het systeem (€ 96.00) wijkt af van het oude tarief op de bon (€ 89.78)" (punt).
   - Inbox Werkopdracht: "Bevestig eerst de tariefverlaging(en) hierboven." ("(en)").
   - Inbox: "Indexatiemoment (MM-DD)" met placeholder "01-01" en "(MM-DD)" bij aanvraagmoment (Nederlander typt dag-maand; de contractpagina doet dit wel goed).
   - /medewerkers/[id] klanttevredenheid: gemiddelden "2.64", "4.45" (punt); op /tevredenheid "2,6/4,5".
   - /acties (bestaande actietekst): "Inzet zonder vaste einddatum (einde_opdracht)" en "(ntb)", ook in /acties/[id]/mail ("(ntb)"). Bekend: oude acties houden oude tekst.
   - /inzetten/[id] kop: "Opzegtermijn: onbekend · Indexatie: Onbekend" (hoofdletterverschil; "Geen" voor niets).
   - Datumvelden tonen mm/dd/yyyy in mijn Engelse browser (browserinstelling).
   - Woorden: "Soort einde" (Inbox) vs "Einde" (inzet); "N.t.b." vs "Nog niet bekend (n.t.b.)"; "Tot einde opdracht"/"Onbepaald"/"N.t.b." op de lijst terwijl het formulier "Vaste datum" gebruikt (consistent, wel veel varianten).

## 3. Nieuwe fouten en nieuwe punten

Fouten/regressies
- (middel) Tariefhistorie: handmatig opslaan van een tarief maakt een regel "Handmatig gewijzigd" met dezelfde ingangsdatum (01-01-2025) als de bestaande regel "Indexatie"; gelijke regel € 104,00 / € 104,00 is zelfs twee keer mogelijk. Stappen: /inzetten/Paul > tarief 1.000,50 > Opslaan; daarna 104,00 > Opslaan. Bovenste historieregel toont dan niet het huidige tarief (zie B-100).
- (laag) Leeg uurtarief opslaan op een bestaande inzet geeft "Opgeslagen" (terwijl 0 en "abc" wel een melding geven).
- (laag) Contract 041802483-010594: lijst toont "Te beoordelen", detailpagina status "Actief" zonder banner of link naar de bronmail (B-106).
- (laag) Eerste klik op "vorige periode"/"Alle periodes"/menu in dev lijkt even niets te doen door compilatie (waarschijnlijk alleen dev).

Nieuwe punten voor gebruiksgemak
- (middel) /contracten: tabel breder dan het kader op 1400 px; Looptijd, Opzegtermijn, Indexatie en Status liggen achter horizontaal scrollen (zelfde fout als B-091 op een andere pagina); geen zoeken/filter/sorteren; elke regel zegt "geen document".
- (middel) Acties, weergave "Alle": plat, niet per inzet, tevredenheidsacties niet apart; "Open" en "Alle" lijken twee verschillende indelingen.
- (middel) Inbox-beoordeelformulier voor contracten/werkopdrachten is nog erg lang (ca. 40 velden, MM-DD-velden); M4a (oud → nieuw bovenaan) staat nog open.
- (laag) /tevredenheid: "Mail" en "Overslaan" zijn kleine tekstlinks; "Mail" is niet duidelijk ("Concept maken" zoals op Acties?). Overslaan vraagt wel bevestiging.
- (laag) /facturatie: waarschuwing noemt "periode 11" terwijl je in 12 zit; kopje "Wacht op reactie 0" met tekst "Niets apart: …" is ruis.
- (laag) Dashboard: tegel "Loopt af binnen 90 dagen" opent /inzetten?sort=einde, geen filter op 90 dagen.
- (laag) Geen kruimelpad of "terug naar lijst" op detailpagina's.
- (laag) Toast "Afgerond: Indexatie 2026 aanvragen … — achteraf, correctie vanaf 01-01" toont de technische actietitel met "01-01".
- (laag) Inzetlijst: statusbadge "Contract afwachten" valt op 1400 buiten de tabel (bekend); op /facturatie 390 is het Opmerking-veld afgesneden.

## 4. Consolefouten en mislukte verzoeken

Alle 11 hoofdpagina's op 1400 en 390 en alle bezochte detail- en actiepagina's (ca. 90 routes in de sweep): geen console-errors of -warnings, geen HTTP 4xx/5xx. Alleen `net::ERR_ABORTED` op eigen navigatie/prefetch (`?_rsc=...`, herladen tijdens een verzoek), geen gebruikersimpact. Geen dode interne links gevonden in de sweep (90 routes, alle geladen).

Niet getest: echt versturen (Graph), taalmodel, tevredenheidsmail-verwerking (B-095 deel), B-101 (klant wisselen op inzet).

Git: worktree op 3d74ae5, `git status` schoon, server gestopt.
