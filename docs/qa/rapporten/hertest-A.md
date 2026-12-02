# Hertest A (3d74ae5): klanttevredenheid en toegang/veiligheid

Probes: `qa/hertestA/probe-a.test.ts` en `probe-b.test.ts` (tijdelijk in `tests/` gedraaid en verwijderd). Browserscripts `*.js` en screenshots in `qa/hertestA/shots/`. Bestaande testsuites (13 bestanden, 116 tests) draaien groen, maar zijn niet als bewijs gebruikt.

| ID | Oordeel | Hoe getest | Wat ik zag |
|---|---|---|---|
| B-001 | nog stuk | browser | Excel van 6 MB uploaden: de hele pagina valt om in een Next-foutscherm "Body exceeded 4mb limit". De 4 MB-melding in de action wordt nooit bereikt, want Next weigert eerder. Er is geen controle in de browser. |
| B-003 | ok | probe | Twee klanten met hetzelfde onderwerp: antwoord van klant B gaat naar B. Klant A blijft ongewijzigd. Carla wordt contact van B. |
| B-004 | ok | browser + probe | Instellingen heeft nu dag en maand. 30 feb en 31 apr geven een nette melding. 29 feb wordt 28 feb. Maand 13 is niet kiesbaar. De planning crasht niet meer bij ruwe "02-29" of "13-40". |
| B-005 | ok | probe | Met een trigger die de update laat falen blijft er geen reactie achter (transactie). Na herverwerken is de reactie gekoppeld en de uitnodiging "ingevuld". |
| B-006 | ok | probe | Startdatum 01-10 naar 06-10: één uitnodiging, ronde verschoven. Na versturen en verschuiven geen tweede. |
| B-007 | ok | probe | "Jan Peters jan.peters@" wordt een nieuw contact. Ontvanger is Jan Peters. "Jan de Vries" blijft zonder e-mail of rol. |
| B-008 | ok | probe | Bestaande actie met dezelfde sleutel: de uitnodiging wordt eraan gekoppeld. |
| B-009 | ok | probe | Actie afgerond of genegeerd geeft "overgeslagen". Heropenen geeft "klaar". Een ingevulde uitnodiging blijft ingevuld na heropenen en versturen. |
| B-010 | ok | probe | Doorverwijzing zonder adres: concept aan Kees is een gewone uitnodiging, herinneringen blijven 0. |
| B-011 | ok | probe | Na `verhuisContractNaarKlant` zijn uitnodiging en actie bij klant B. Ontvanger is leeg. Bart wordt contact van B. |
| B-012 | ok | probe | Een oude Excel-reactie zonder uitnodiging verandert geen vinkjes en maakt geen contacten. |
| B-013 | ok | probe | Twee collega's op één project: antwoord van Cees landt alleen bij Cees. Dirk blijft leeg. |
| B-014 | ok | browser | "Verstuurd vanuit Outlook" op de mailpagina zet de uitnodiging op "Verstuurd" met ontvanger Sanne. De status "in_outlook" heb ik in de DB gezet, want Graph is er niet. |
| B-015 | ok | probe | Alleen "Jan" met twee Jannen en een onbekende organisatie koppelt niet. |
| B-016 | ok | probe | NPS 15 en een beoordeling van 100 geven null. De import stopt niet. |
| B-017 | ok | probe | Een deels toegepast antwoord kan niet meer ontstaan (transactie). Dezelfde mail twee keer expliciet verwerken schrijft nog een extra logregel. Geen echte fout. |
| B-018 | ok | probe | Een na het klaarzetten gekozen projectleider komt in het concept (piet@). De actietekst wordt bijgewerkt. |
| B-019 | ok | probe | "Als concept in Outlook" legt de ontvanger niet vast als projectleider. Pas bij verstuurd gebeurt dat. |
| B-020 | ok | probe | "Forms-reactie (12)" geeft id 12. De sleutelvolgorde maakt niet uit. |
| B-021 | ok | probe | Excel-tijd 3-11-2026 10:00 wordt 09:00Z (Nederlandse tijd). |
| B-022 | niet te testen | n.v.t. | Bewust niet gedaan (migratie 0011 is al gemerged). |
| B-023 | ok | code gelezen + probe | Kandidaten zijn alle open uitnodigingen plus de ingevulde van de laatste 400 dagen, zonder limiet van 500. De koppeling werkte in al mijn probes. |
| B-024 | ok | probe | Een reply-all van een collega verandert niets. Zonder intern domein wordt een collega geen contact. |
| B-025 | ok | probe | Een vraag of afwezigheidsmelding na een herinnering sluit de uitnodiging niet de volgende dag. |
| B-026 | ok | probe | "Gemeente Amsterdam" koppelt niet aan Rotterdam, niet bij medewerker- en niet bij jaarlijkse reacties. Rotterdam zelf koppelt wel. |
| B-027 | ok | probe | Jan Smit bij 2 klanten met een onbekende organisatie, en twee Pauls: er wordt niet gekoppeld. |
| B-028 | ok | probe | Een leeg medewerkerveld met organisatie Rotterdam en één verstuurde uitnodiging koppelt. De tikfout "Jan Smt" met een passende klant koppelt. Onherkenbare reacties blijven los en zijn handmatig te koppelen (browser). |
| B-029 | ok | probe | Inzetcontact zonder rol wordt geen ontvanger. |
| B-030 | ok | probe | Accolade in de handtekening en een regelafbreking in een antwoord worden gelezen. |
| B-031 | deels | probe + code | Tags ([EXTERN]) en "Automatisch antwoord:" worden herkend. Een mail met een contractbijlage als antwoord in de thread wordt nog steeds door de module afgehandeld (bekende restant). |
| B-032 | ok | probe | "Doorgestuurd" na een herinnering geeft geen "geen reactie". De teller gaat naar 0. |
| B-033 | ok | probe | Een echt verstuurd nieuw adres wordt een contact. |
| B-034 | ok | probe | Office manager: nee. Directeur en Projectdirecteur: ja. |
| B-035 | ok | probe | "Hage, Nancy" wordt "Goedemiddag Nancy,". 's Avonds staat er "Goedenavond". |
| B-036 | niet te testen | n.v.t. | Bewust niet gedaan (randgevallen planning, laag). |
| B-037 | ok | probe | Tijd als tekst "20-1-2027 10:00:00" en als serieel getal worden gelezen. |
| B-038 | ok | probe | "RE: FW: Forms-reactie" en "Antw: Doorst: …" worden herkend. |
| B-058 | ok | probe op route (curl) | Bijlage `evil.pdf` met HTML-inhoud en mime text/html: `application/octet-stream`, `attachment`, `nosniff` en CSP sandbox. Een echte PDF komt inline. De opslag bij intake kan ik niet testen (Graph). |
| B-059 | ok | probe | Een flow-mail van een extern adres geeft 0 reacties en status "genegeerd". Een intern adres zonder ingesteld domein: 0. Een intern adres met domein: gekoppeld. Een "weigert" van een onbekende externe afzender doet niets. |
| B-060 | ok | `package.json` + `pnpm audit` | next 16.4.6. Geen advisories meer op next zelf. |
| B-061 | ok | browser/curl + bestaande test | Met `actief=false` geeft elke pagina een 307 naar /login en de file-route 401. Dat is getest via de dev-bypass-gebruiker. De ALLOWED_EMAILS-controle heb ik alleen via de bestaande test gezien. |
| B-062 | ok | browser | Als niet-admin zijn de maandoverzicht-velden en de standaard-cc uitgegrijsd en de Klanttevredenheid-knop is disabled. Opslaan van regels laat de ontvangers ongemoeid. Opslaan van stijl laat de cc ongemoeid (DB nagekeken). Een Forms-link naar evil.example en een ongeldige datum worden geweigerd. Instellingswijzigingen staan in audit_log. Een rechtstreekse POST naar de action heb ik niet gedaan; de server-check is alleen via de bestaande test en de code gezien. |
| B-063 | deels | curl + code | `/login?callbackUrl=https://evil…` en `//evil` gaan naar `/`. Headers (nosniff, X-Frame-Options, Referrer-Policy) staan er. Een niet-UUID-id geeft 404 in plaats van SQL-tekst. Audit-log werkt voor instellingen. De tenantcontrole is zonder AZURE_TENANT_ID nog niet afgedwongen (bewust). |
| B-064 | deels | `pnpm audit` | postal-mime 4.2.1 en zod 4.6.7. xlsx 0.18.5 heeft nog 2 hoge meldingen (geen patch beschikbaar). Er staan nog veel meldingen via shadcn, undici, vite en eslint. |
| B-088 | deels | browser | Na het wisselen van ontvanger blijft de aanhef in het tekstveld op "Nancy" staan. Pas na "Opslaan" wordt hij "Goedemiddag Sanne,". Hij wordt dus op de server hersteld, niet direct op het scherm. |
| B-090 | ok | browser | De uitleg en de melding zeggen nu beide dat de link het formulier leeg opent en hoe je vooraf invullen aanzet. |
| B-092 | ok | browser | Overslaan toont een bevestiging. Annuleren laat de rij staan. OK verplaatst hem naar "Afgeronde uitnodigingen" met "Terugzetten" (werkt). |
| B-094 | ok | browser + probe | Excel-upload meldt "1 niet aan een klant te koppelen". Onder "Per klant" staat "Niet herkend (1): telt niet mee". |
| B-096 | deels | browser | Eigen blok "Klanttevredenheid" op Dashboard en Acties werkt. De overige routes en velden blijven (zoals vermeld). |
| B-120 | ok | browser + DB | In het scherm en in `instellingen` (DB) bleven na het opslaan van elk van de drie formulieren de cc, afzendernaam, handtekening, stijl, tevredenheid en bewakingsregels staan. Dat geldt ook voor een opslag door een niet-admin. |

## Volledige keten (browser, admin)
Instellingen jaarlijks 5 dec gezet. Acties bijwerken maakte 5 jaarlijkse uitnodigingen en meer. Ze staan in het aparte blok "Klanttevredenheid" op Dashboard (8) en Acties. Concept maken voor VHB gaf "Goedemiddag Nancy" (ontvanger Nancy Hage). Ontvanger wijzigen naar Sanne en Opslaan gaf aanhef Sanne. Daarna "Verstuurd vanuit Outlook" gaf status "Verstuurd" op Klanttevredenheid (logregel "Uitnodiging verstuurd aan s.devries@…"). Een echt .xlsx (gemaakt met het xlsx-pakket) met Sanne gaf "1 aan een uitnodiging gekoppeld" en de uitnodiging werd "Ingevuld door Sanne de Vries". Een onbekende reactie werd handmatig gekoppeld via "Koppel aan uitnodiging" en dat werkte.

## Nieuwe fouten en regressies
1. **B-001 is niet opgelost.** Zie de tabel. Stappen: /tevredenheid, "Koppeling met Microsoft Forms", een .xlsx van 6 MB kiezen, "Excel inlezen". Resultaat: de hele pagina geeft een foutscherm in plaats van een melding.
2. Kleine zaken (laag):
   - Op de reactiepagina staat "Uitnodiging: Ingevuld, aangeschreven ?" als de ontvanger onbekend was.
   - Voor een e-mailadres als "info@" wordt de aanhef "Goedemiddag Info,".
   - De conceptlink bevat de vooraf-invulparameter voor de organisatie, terwijl de tekst zegt dat het formulier leeg opent. Onschadelijk.
3. Een niet-admin kan de Forms-links en de maandoverzicht-instellingen alleen via het scherm niet wijzigen. De server-check heb ik niet via een rechtstreekse POST geprobeerd.

## Niet te testen
- Echt versturen, "Als concept in mijn Outlook" en de Graph-sync. De status "in_outlook" is in de DB gezet.
- Het opslaan van een bijlage bij intake. Alleen de file-route is getest.
- De LLM-classificatie. Een stub is gebruikt.
- Echte Entra-sessies en de tenantcontrole. Alleen via de dev-bypass.
- De Forms-definitie ophalen via Forms zelf.

De server is gestopt. De DB-gebruiker `j.deweert` is in mijn testdatabase op niet-actief gezet, dat is wegwerpdata. `git status` is schoon.
