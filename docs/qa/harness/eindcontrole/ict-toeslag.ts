/**
 * Eindcontrole stap 5, voorbereiding (server moet uit staan: PGlite laat één proces per map toe).
 *
 * Zet in de testdatabase wat nodig is om de ICT-toeslag na te lopen: een nadere overeenkomst onder het raamcontract
 * VHB-RAM-2022-005 met twee lopende inzetten (een modelleur met ICT-opslag en een constructeur), en de mail met de brief
 * "tarieven 2027" (per functie een tarief zonder en inclusief ICT-toeslag) om te beoordelen. Schrijft de id's naar
 * <bestand> (JSON) voor stap5.cjs.
 *
 * Gebruik: DATABASE_URL=pglite://<map> pnpm exec tsx docs/qa/harness/eindcontrole/ict-toeslag.ts <bestand>
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { addDays } from "date-fns";
import { eq } from "drizzle-orm";

async function main() {
  const [bestand] = process.argv.slice(2);
  const { db } = await import("@/lib/db");
  const s = await import("@/lib/db/schema");
  const { todayIso, toIsoDate } = await import("@/lib/format");
  const today = todayIso();
  const start = toIsoDate(addDays(new Date(`${today}T12:00:00`), -60));

  const raam = await db.query.contracten.findFirst({ where: eq(s.contracten.nummer, "VHB-RAM-2022-005") });
  if (!raam?.klantId) throw new Error("Raamcontract VHB-RAM-2022-005 ontbreekt in de testdatabase.");
  const [novk] = await db
    .insert(s.contracten)
    .values({ nummer: "VHB-RAM-2022-005 NOVK-020", titel: "Nadere overeenkomst eindcontrole", soort: "nadere_overeenkomst", klantId: raam.klantId, parentContractId: raam.id, startdatum: start, einddatumType: "einde_opdracht" })
    .returning();
  const maak = async (naam: string, functie: string, tarief: string, opslag: string | null) => {
    const [m] = await db.insert(s.medewerkers).values({ naam, naamGenormaliseerd: naam.toLowerCase() }).returning();
    const [i] = await db
      .insert(s.inzetten)
      .values({ medewerkerId: m.id, klantId: raam.klantId, contractId: novk.id, functie, tarief, tariefGeldigVanaf: start, tariefOpslag: opslag, tariefOpslagToelichting: opslag ? "ICT-opslag" : null, startdatum: start, einddatumType: "einde_opdracht", status: "actief" })
      .returning();
    await db.insert(s.tarieven).values({ inzetId: i.id, bedrag: tarief, geldigVanaf: start, reden: "initieel", bron: "Eindcontrole" });
    return i.id;
  };
  // Zoals de echte inzetten: het tarief op de inzet is al inclusief € 3,60 ICT-toeslag.
  const tom = await maak("Tom Toeslag", "Modelleur", "95.10", "3.60");
  const kees = await maak("Kees Kaal", "Constructeur", "118.10", null);

  const extractie = JSON.parse(readFileSync(path.join(process.cwd(), "tests", "fixtures", "extraction-vhb-tarieven-2027.json"), "utf8"));
  const [mail] = await db
    .insert(s.emailsIn)
    .values({
      graphMessageId: "eindcontrole-vhb-tarieven-2027",
      vanEmail: "nhage@vhbinfra.nl",
      vanNaam: "Nancy Hage",
      onderwerp: "VHB-RAM-2022-005, tarieven 2027 (eindcontrole)",
      ontvangenOp: new Date(),
      bodyText: "Goedemorgen, hierbij de volledig ondertekende brief m.b.t. tarieven 2027.",
      classificatie: "verlenging_of_tarievenbrief",
      verwerkstatus: "te_beoordelen",
      extractieJson: extractie,
    })
    .returning();
  writeFileSync(bestand, JSON.stringify({ today, mailId: mail.id, raamId: raam.id, tom, kees }));
  console.log(`[I0] klaargezet: mail "tarieven 2027" met 5 functies (zonder en incl. ICT); Tom Toeslag (Modelleur, € 95,10 incl. € 3,60 ICT) en Kees Kaal (Constructeur, € 118,10) onder VHB-RAM-2022-005`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
