import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// De SQL-voorwaarden in lib/inzetten/fase-sql.ts moeten precies hetzelfde uitrekenen als inzetFase(), zodat een
// lijst of telling in de database niets anders laat zien dan de badge op de inzet.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { inzetten, klanten, medewerkers, contracten } = await import("@/lib/db/schema");
const { INZET_FASEN, contractOntbreekt, inzetFase, isActueel } = await import("@/lib/inzetten/fase");
const { contractOntbreektOp, faseOp, looptOp, nietBeeindigdOp, oudeStatusNalopenSql, zonderEindbesluit } = await import("@/lib/inzetten/fase-sql");

const T = "2026-12-02";
const STATUSSEN = ["actief", "verlengen", "in_contact", "contract_wachten", "beeindigd"] as const;
const STARTS = [null, "2025-01-01", T, "2026-12-03"];
const EINDES: Array<[string, string | null]> = [
  ["vast", "2026-06-30"],
  ["vast", "2026-12-01"],
  ["vast", T],
  ["vast", "2026-12-03"],
  ["vast", null],
  ["einde_opdracht", null],
  ["ntb", "2025-06-30"],
  ["onbepaald", null],
];

describe("fase in SQL = fase in de code", () => {
  let mId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(medewerkers).values({ naam: "Piet", naamGenormaliseerd: "piet" }).returning();
    const [c] = await db.insert(contracten).values({ nummer: "C1", klantId: k.id }).returning();
    mId = m.id;
    const rijen = [];
    for (const status of STATUSSEN)
      for (const startdatum of STARTS)
        for (const [einddatumType, einddatum] of EINDES)
          for (const contractId of [null, c.id])
            rijen.push({ medewerkerId: m.id, klantId: k.id, status, startdatum, einddatumType: einddatumType as "vast", einddatum, contractId });
    await db.insert(inzetten).values(rijen);
  });

  const alle = () => db.query.inzetten.findMany({ where: eq(inzetten.medewerkerId, mId) });
  const ids = async (where: Parameters<typeof and>[0]) => (await db.query.inzetten.findMany({ where: and(eq(inzetten.medewerkerId, mId), where) })).map((r) => r.id).sort();

  it("elke fase levert dezelfde inzetten op", async () => {
    const rows = await alle();
    expect(rows.length).toBe(STATUSSEN.length * STARTS.length * EINDES.length * 2);
    for (const fase of INZET_FASEN) {
      const verwacht = rows.filter((r) => inzetFase(r, T) === fase).map((r) => r.id).sort();
      expect(verwacht.length, fase).toBeGreaterThan(0);
      expect(await ids(faseOp(fase, T)), fase).toEqual(verwacht);
    }
    expect(await ids(looptOp(T))).toEqual(rows.filter((r) => inzetFase(r, T) === "loopt").map((r) => r.id).sort());
  });

  it("de fasen sluiten elkaar uit en dekken alles", async () => {
    const rows = await alle();
    const perFase = await Promise.all(INZET_FASEN.map((f) => ids(faseOp(f, T))));
    expect(perFase.flat().sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it("niet beëindigd (Actueel) en contract ontbreekt", async () => {
    const rows = await alle();
    expect(await ids(nietBeeindigdOp(T))).toEqual(rows.filter((r) => isActueel(r, T)).map((r) => r.id).sort());
    expect(await ids(contractOntbreektOp(T))).toEqual(rows.filter((r) => contractOntbreekt(r, T)).map((r) => r.id).sort());
  });

  it("zonder eindbesluit = de oude lopende statussen; na te lopen = in contact en verlengen", async () => {
    const rows = await alle();
    expect(await ids(zonderEindbesluit())).toEqual(rows.filter((r) => ["actief", "verlengen", "in_contact", "contract_wachten"].includes(r.status)).map((r) => r.id).sort());
    expect(await ids(oudeStatusNalopenSql())).toEqual(rows.filter((r) => ["verlengen", "in_contact"].includes(r.status)).map((r) => r.id).sort());
  });
});
