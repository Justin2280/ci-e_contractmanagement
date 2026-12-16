# Onafhankelijke hertest, 16 december 2026: dubbele regels en het huidige tarief (PR #30)

Uitgevoerd door een aparte tester (Sonnet) in een eigen werkmap op commit `f400044`, poort 3220, zonder de code te wijzigen. De tester had de opdracht het kapot te krijgen.

## Wat is uitgevoerd

- De functie voor het samenvoegen: 31 gevallen (los testbestand).
- In de draaiende app: de opgeslagen lezing met tien regels; de tabel wijzigen (bedrag, regels weg, regel erbij) en goedkeuren; de contractpagina.
- De keuze "huidig tarief ook verbeteren": bedragen 0, leeg, -3, 60, 3,6, 3.60, 50, 50,01, abc; goedkeuren op vier mails; de inzetpagina, de lijst Inzetten, Facturatie en de database (inzetten, tarieven, auditlog); twee tabbladen tegelijk; een tweede brief op dezelfde inzetten.
- Smal scherm (390 px) en consolefouten: geen bevindingen, nul consolefouten.

Niet uitgevoerd: een bedrag boven € 50 rechtstreeks naar de server (de client weigert het al; dat pad heeft een eigen test), en een lezing door het echte taalmodel.

## Bevindingen en wat ermee is gedaan

| # | Bevinding | Ernst | Opgelost |
|---|---|---|---|
| 1 | Noemt de tabel geen tarief inclusief toeslag (kolom leeggemaakt) en staat de keuze aan, dan werd het huidige tarief verbeterd zonder dat er een opslag op de inzet kwam. Een tweede brief telde de toeslag dan nog eens op (€ 91,50 → € 95,10 → € 98,70). | fout | Ja. De opslag op de inzet is nu altijd het bedrag dat bij het huidige tarief is opgeteld; een volgende brief slaat de inzet dan over. Test erbij. |
| 2 | Wijkt de toeslag in de tabel (bv. € 4,00) af van het ingevulde bedrag voor het huidige tarief (€ 3,60), dan kwam € 4,00 als opslag op de inzet terwijl er € 3,60 was opgeteld. | fout | Ja, zelfde oplossing: op de inzet staat wat er is opgeteld. Het scherm zegt dat nu ook ("dit bedrag komt als ‘Waarvan opslag’ op de inzet"). Zie de kanttekening hieronder. |
| 3 | Bij een uitgevinkte inzet stond nog "→ wordt € … (toeslag erbij)", terwijl er bij goedkeuren niets aan verandert. | klein | Ja. Er staat nu "blijft zo zolang deze inzet niet is aangevinkt (aangevinkt wordt het € …)". Opgenomen in de eindcontrole ([I12]). |
| 4 | Twee functies met elk twee echte niveaus en toevallig hetzelfde verschil (Constructeur 110 en 120, Modelleur 90 en 100) werden samengevoegd tot "kaal en inclusief toeslag". Ook "Specialist met ICT-ervaring" telde als toeslag. | klein | Ja. Zonder aanwijzing in de naam zijn nu minstens drie paren nodig met een verschil van hoogstens een tiende van het tarief; "met ICT-ervaring" telt niet meer als toeslag. Tests erbij. |

## Kanttekening bij punt 2

Een inzet heeft één veld "Waarvan opslag". Is de toeslag van het nieuwe jaar anders dan die van het huidige jaar, dan klopt dat veld vanaf de ingangsdatum van het nieuwe tarief niet meer en moet het op de inzet worden aangepast. Bij de brief van Van Hattum en Blankevoort speelt dit niet zolang de toeslag voor beide jaren € 3,60 is.

## Gecontroleerd en in orde

Samenvoegen blijft uit bij: één paar zonder aanwijzing, verschil 0, verschil van een kwart of meer, ongelijke verschillen, drie of meer regels per functie, twee jaren. Volgorde (inclusief eerst) maakt niet uit. Het tariefverloop: alleen de regel die nu geldt wordt verbeterd, oudere regels blijven staan. Een inzet zonder tariefregels krijgt eerst zijn beginregel. Een verlaging zonder akkoord wordt door de server geweigerd en draait de hele goedkeuring terug. Twee keer goedkeuren van dezelfde mail kan niet. Het auditlog bevat per goedkeuring welke huidige tarieven zijn verbeterd (van, naar, vanaf).
