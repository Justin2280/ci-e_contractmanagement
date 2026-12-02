import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: "u1", email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { facturatiePeriodes, facturatieRegels, inzetten, klanten, medewerkers } = await import("@/lib/db/schema");
const { allesGefactureerd } = await import("@/app/(app)/facturatie/actions");
const { kiesHuidigePeriode, buren, openInEerderePeriodes } = await import("@/lib/facturatie/scherm");

const P = (jaar: number, nummer: number, startdatum: string, einddatum: string, status: "open" | "afgerond" = "open") => ({ id: `${jaar}-${nummer}`, jaar, nummer, startdatum, einddatum, status });

describe("facturatie: welke periode staat open", () => {
  const periodes = [P(2026, 12, "2026-11-05", "2026-12-02"), P(2025, 13, "2025-12-04", "2025-12-31"), P(2026, 1, "2026-01-01", "2026-01-28"), P(2026, 13, "2026-12-03", "2026-12-31")];

  it("kiest de periode waarin vandaag valt", () => {
    expect(kiesHuidigePeriode(periodes, "2026-11-20")?.id).toBe("2026-12");
    expect(kiesHuidigePeriode(periodes, "2026-12-03")?.id).toBe("2026-13");
  });

  it("valt terug op de laatst begonnen periode, of de eerste als er nog niets begonnen is", () => {
    expect(kiesHuidigePeriode(periodes, "2027-03-01")?.id).toBe("2026-13");
    expect(kiesHuidigePeriode(periodes, "2020-01-01")?.id).toBe("2025-13");
    expect(kiesHuidigePeriode([], "2026-01-01")).toBeNull();
  });

  it("bladert op datum, ook over de jaargrens", () => {
    expect(buren(periodes, "2026-1")).toEqual({ vorige: periodes[1], volgende: periodes[0] });
    expect(buren(periodes, "2025-13").vorige).toBeNull();
    expect(buren(periodes, "2026-13").volgende).toBeNull();
  });

  it("telt open regels in eerdere, niet-afgeronde periodes (nieuwste eerst)", () => {
    const lijst = [
      { ...P(2026, 10, "2026-09-10", "2026-10-07"), regels: [{ gefactureerd: false }, { gefactureerd: true }] },
      { ...P(2026, 11, "2026-10-08", "2026-11-04"), regels: [{ gefactureerd: false }, { gefactureerd: false }, { gefactureerd: false }] },
      { ...P(2026, 9, "2026-08-13", "2026-09-09", "afgerond"), regels: [{ gefactureerd: false }] },
      { ...P(2026, 8, "2026-07-16", "2026-08-12"), regels: [{ gefactureerd: true }] },
      { ...P(2026, 12, "2026-11-05", "2026-12-02"), regels: [{ gefactureerd: false }] },
      { ...P(2026, 13, "2026-12-03", "2026-12-31"), regels: [{ gefactureerd: false }] },
    ];
    expect(openInEerderePeriodes(lijst, "2026-11-05").map((p) => [p.nummer, p.open])).toEqual([
      [11, 3],
      [10, 1],
    ]);
  });
});

describe("facturatie: iedereen gefactureerd", () => {
  let periodeId: string;
  let anderePeriodeId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [p] = await db.insert(facturatiePeriodes).values({ jaar: 2026, nummer: 3, startdatum: "2026-02-26", einddatum: "2026-03-25", weken: "9-12" }).returning();
    const [q] = await db.insert(facturatiePeriodes).values({ jaar: 2026, nummer: 4, startdatum: "2026-03-26", einddatum: "2026-04-22", weken: "13-16" }).returning();
    periodeId = p.id;
    anderePeriodeId = q.id;
    for (const naam of ["Anna", "Bert", "Cor"]) {
      const [m] = await db.insert(medewerkers).values({ naam, naamGenormaliseerd: naam.toLowerCase() }).returning();
      const [i] = await db.insert(inzetten).values({ medewerkerId: m.id, klantId: k.id, status: "actief", startdatum: "2026-01-01", einddatumType: "onbepaald" }).returning();
      await db.insert(facturatieRegels).values({ periodeId: p.id, inzetId: i.id, gefactureerd: naam === "Anna", opmerking: naam === "Bert" ? "bon volgt" : null });
      await db.insert(facturatieRegels).values({ periodeId: q.id, inzetId: i.id });
    }
  });

  it("vinkt alle regels van de periode af en laat andere periodes en velden met rust", async () => {
    const r = await allesGefactureerd({ periodeId });
    expect(r).toMatchObject({ ok: true });
    expect(r?.message).toMatch(/2/);
    const regels = await db.query.facturatieRegels.findMany({ where: eq(facturatieRegels.periodeId, periodeId) });
    expect(regels.every((x) => x.gefactureerd)).toBe(true);
    expect(regels.find((x) => x.opmerking)?.opmerking).toBe("bon volgt");
    expect(regels.every((x) => !x.urenbonOntvangen)).toBe(true);
    const ander = await db.query.facturatieRegels.findMany({ where: eq(facturatieRegels.periodeId, anderePeriodeId) });
    expect(ander.some((x) => x.gefactureerd)).toBe(false);
  });

  it("weigert een onbekende periode", async () => {
    expect((await allesGefactureerd({ periodeId: "geen-uuid" }))?.ok).toBe(false);
    expect((await allesGefactureerd({ periodeId: "00000000-0000-4000-8000-000000000000" }))?.ok).toBe(false);
  });
});
