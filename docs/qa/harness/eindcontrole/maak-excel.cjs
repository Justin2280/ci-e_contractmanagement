/* eslint-disable @typescript-eslint/no-require-imports */
// Maakt een Excel-export zoals Microsoft Forms die levert (medewerkerformulier), met twee reacties:
// één die bij een bekende medewerker en klant hoort en één die nergens bij hoort.
//   node maak-excel.cjs <uitvoer.xlsx>
const path = require("path");
const fs = require("fs");
const ROOT = path.resolve(__dirname, "../../../..");
const XLSX = require(path.join(ROOT, "node_modules/xlsx"));
const src = fs.readFileSync(path.join(ROOT, "lib/tevredenheid/standaard-formulieren.ts"), "utf8");
const blok = src.slice(src.indexOf("STANDAARD_FORM_MEDEWERKER"), src.indexOf("STANDAARD_FORM_JAARLIJKS"));
const titels = [...blok.matchAll(/titel: "((?:[^"\\]|\\.)*)", type: "(\w+)"/g)].map((m) => [m[1].replace(/\\"/g, '"'), m[2]]);
const kop = ["ID", "Begintijd", "Tijd van voltooien", "E-mail", "Naam", ...titels.map((t) => t[0])];
const rij = (id, naam, func, org, mw, proj, ster, nps, goed) => [
  id,
  "2026-11-12 09:00:00",
  "2026-11-12 09:07:00",
  "anonymous",
  "",
  ...titels.map(([t, type]) => {
    if (t === "Uw naam") return naam;
    if (t === "Uw functie") return func;
    if (t === "Uw organisatie") return org;
    if (t === "Medewerker die u beoordeelt") return mw;
    if (t === "Projectnaam") return proj;
    if (type === "Rating") return ster;
    if (type === "NPS") return nps;
    if (t.startsWith("Wat ging goed")) return goed;
    if (t.startsWith("Wat kan beter")) return "Meer afstemming vooraf.";
    return "Ja, zeker.";
  }),
];
const data = [
  kop,
  rij(101, "Petra Jansen", "Projectmanager", "Van Hattum en Blankevoort", "Frans Berrier", "THI Kelder Den Haag", 4, 9, "Snel ingewerkt."),
  rij(102, "Karel Onbekend", "Uitvoerder", "Onbekende Bouw BV", "Onbekende Medewerker", "Project X", 3, 7, "Prima."),
];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), "Sheet1");
XLSX.writeFile(wb, process.argv[2]);
console.log(`${titels.length} vragen, 2 reacties → ${process.argv[2]}`);
