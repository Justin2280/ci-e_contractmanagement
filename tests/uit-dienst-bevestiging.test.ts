import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// B-102: de bevestiging vóór "uit dienst melden" zegt vooraf wat er met de inzetten gebeurt. Die voorspelling moet
// precies kloppen met wat het uit dienst melden daarna echt doet.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { zetMedewerkerUitDienst } = await import("@/lib/review/approve");
const { uitDienstGevolgen } = await import("@/app/(app)/medewerkers/[id]/uit-dienst-gevolgen");

describe("bevestiging uit dienst melden (B-102)", () => {
  let medewerkerId: string;
  let klantId: string;

  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(S.medewerkers).values({ naam: "Sander van Dalen", naamGenormaliseerd: "dalen van sander" }).returning();
    klantId = k.id;
    medewerkerId = m.id;
  });

  it("voorspelt welke inzetten eindigen, welke niet doorgaan en welke blijven zoals ze zijn", async () => {
    const maak = async (velden: Partial<typeof S.inzetten.$inferInsert>) =>
      (await db.insert(S.inzetten).values({ medewerkerId, klantId, status: "actief", einddatumType: "vast", ...velden }).returning())[0];
    const zonderEinde = await maak({ startdatum: "2025-01-01", einddatumType: "einde_opdracht", einddatum: null });
    const langer = await maak({ startdatum: "2025-06-01", einddatum: "2027-03-31" });
    const eerder = await maak({ startdatum: "2025-01-01", einddatum: "2026-12-01" });
    const later = await maak({ startdatum: "2027-01-04", einddatum: "2027-12-31", status: "contract_wachten" });
    await maak({ startdatum: "2024-01-01", einddatum: "2024-12-31", status: "beeindigd" });

    const lopend = (await db.query.inzetten.findMany({ where: eq(S.inzetten.medewerkerId, medewerkerId) })).filter((i) => i.status !== "beeindigd");
    const voorspeld = uitDienstGevolgen(
      lopend.map((i) => ({ id: i.id, label: i.id, startdatum: i.startdatum, einddatum: i.einddatum, einddatumType: i.einddatumType })),
      "2026-12-15",
    );
    expect(voorspeld.beeindigd.map((i) => i.id).sort()).toEqual([zonderEinde.id, langer.id].sort());
    expect(voorspeld.gaatNietDoor.map((i) => i.id)).toEqual([later.id]);
    expect(voorspeld.ongewijzigd.map((i) => i.id)).toEqual([eerder.id]);

    const echt = await db.transaction((tx) => zetMedewerkerUitDienst(tx, medewerkerId, "2026-12-15"));
    expect(echt.aangepast.filter((a) => !a.nietGestart).map((a) => a.id).sort()).toEqual(voorspeld.beeindigd.map((i) => i.id).sort());
    expect(echt.aangepast.filter((a) => a.nietGestart).map((a) => a.id)).toEqual(voorspeld.gaatNietDoor.map((i) => i.id));
  });
});
