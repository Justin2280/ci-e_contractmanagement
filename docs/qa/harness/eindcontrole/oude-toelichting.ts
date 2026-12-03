/**
 * Eindcontrole stap 4, voorbereiding (server moet uit staan: PGlite laat één proces per map toe).
 *
 *   zet <bestand>   geeft twee lopende inzetten een einddatum over 28 dagen en een actie "Verlenging uitvragen" met de
 *                   OUDE, bevroren toelichting ("Inzet eindigt op jjjj-mm-dd (over 60 dagen)."): één open, één verstuurd.
 *                   Schrijft de namen naar <bestand> (JSON) voor stap4.cjs.
 *   lees <bestand>  toont wat er na de run in de database staat bij die twee acties.
 *
 * Gebruik: DATABASE_URL=pglite://<map> pnpm exec tsx docs/qa/harness/eindcontrole/oude-toelichting.ts zet|lees <bestand>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { addDays } from "date-fns";
import { and, eq, inArray, ne } from "drizzle-orm";

async function main() {
  const [modus, bestand] = process.argv.slice(2);
  const { db } = await import("@/lib/db");
  const { acties, inzetten } = await import("@/lib/db/schema");
  const { todayIso, toIsoDate } = await import("@/lib/format");

  if (modus === "lees") {
    const { actieIds } = JSON.parse(readFileSync(bestand, "utf8")) as { actieIds: string[] };
    for (const a of await db.query.acties.findMany({ where: inArray(acties.id, actieIds), orderBy: (t, { asc }) => [asc(t.createdAt)] })) {
      console.log(`[T4] in de database (${a.status}): ${a.omschrijving} | uiterlijk ${a.vervaldatum}`);
    }
    return;
  }

  const today = todayIso();
  const einde = toIsoDate(addDays(new Date(`${today}T12:00:00`), 28));
  const uiterlijk = toIsoDate(addDays(new Date(`${today}T12:00:00`), 14));
  const lopend = await db.query.inzetten.findMany({ where: and(ne(inzetten.status, "beeindigd")), with: { medewerker: true, klant: true }, orderBy: (t, { asc }) => [asc(t.createdAt)] });
  const gekozen = lopend.filter((i) => i.klant && i.startdatum && i.startdatum < today && !/Epker|Prins|Eindcontrole/.test(i.medewerker.naam)).slice(0, 2);
  if (gekozen.length < 2) throw new Error("Te weinig lopende inzetten in de testdatabase.");
  const actieIds: string[] = [];
  for (const [n, i] of gekozen.entries()) {
    await db.update(inzetten).set({ einddatum: einde, einddatumType: "vast" }).where(eq(inzetten.id, i.id));
    await db.delete(acties).where(and(eq(acties.inzetId, i.id), inArray(acties.soort, ["verlenging_uitvragen", "einde_beoordelen", "einddatum_controleren"])));
    const [a] = await db
      .insert(acties)
      .values({
        soort: "verlenging_uitvragen",
        titel: `Verlenging uitvragen: ${i.medewerker.naam} bij ${i.klant!.naam}`,
        // Zoals de app hem vroeger schreef en liet staan: datum als jjjj-mm-dd en een aantal dagen van de dag van aanmaken.
        omschrijving: `Inzet eindigt op ${einde} (over 60 dagen).`,
        vervaldatum: uiterlijk,
        dedupeKey: `verlenging_uitvragen:${i.id}:${einde}`,
        inzetId: i.id,
        medewerkerId: i.medewerkerId,
        status: n === 0 ? "open" : "verstuurd",
      })
      .returning();
    actieIds.push(a.id);
  }
  writeFileSync(bestand, JSON.stringify({ today, einde, namen: gekozen.map((i) => i.medewerker.naam), inzetIds: gekozen.map((i) => i.id), actieIds }));
  console.log(`[T0] vandaag ${today}; einddatum ${einde} (28 dagen); oude tekst gezet bij: ${gekozen[0].medewerker.naam} (open) en ${gekozen[1].medewerker.naam} (verstuurd)`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
