# Hertest 3c619ba (inzet- en contractstatus uitgerekend)

Zie het eindrapport in het antwoord van de agent; samenvatting:
- Verschiltest: 2009 inzetten (2000 extra + 9 seed), 4 datums. Alleen verschil: contract_opvragen voor oude status contract_wachten (bewust). Facturatie, uitnodigingen en dashboard (behalve bewuste telling) identiek.
- Browser: alle punten werken; geen consolefouten behalve Base UI-waarschuwing na "Einde vastleggen" (waarschijnlijk bestaand).
- tsc schoon, vitest 80/478 groen, lib/db diff leeg.
Scripts en uitvoer: verschil.ts, run.sh, uit-oud.json, uit-nieuw.json, analyse*.py, t*.js, shots/.
