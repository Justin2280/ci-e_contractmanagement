import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// QA 2A/3C: indexatie verwerken (B-042/3C-F8 dubbel verwerken, 3C-F2 verlagen, B-043 correctieweken,
// B-054 gedeeltelijk verwerkt / bewust afgerond).

vi.mock("@/lib/indexatie/cbs", async (orig) => ({
  ...(await orig<typeof import("@/lib/indexatie/cbs")>()),
  cbsIndexcijfer: async (jaar: number, kwartaal = 2) => ({ jaar, kwartaal, periode: `${jaar}KW0${kwartaal}`, prijsindex: 100, jaarmutatie: 4.6, bron: "test" }),
}));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { verwerkIndexatie } = await import("@/lib/indexatie/verwerk");
const { runDailyRules } = await import("@/lib/rules/run");

let klantId: string;

async function contract(nummer: string, velden: Partial<typeof S.contracten.$inferInsert> = {}) {
  const [c] = await db
    .insert(S.contracten)
    .values({ nummer, soort: "overeenkomst_van_opdracht", klantId, startdatum: "2021-01-01", einddatumType: "einde_opdracht", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", indexatieWijze: "achteraf_correctie", ...velden })
    .returning();
  return c;
}
async function inzet(contractId: string, naam: string, tarief = "100.00") {
  const [m] = await db.insert(S.medewerkers).values({ naam, naamGenormaliseerd: naam.toLowerCase() }).returning();
  const [i] = await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, contractId, startdatum: "2021-01-01", einddatumType: "einde_opdracht", status: "actief", tarief, tariefGeldigVanaf: "2025-01-01" }).returning();
  return i;
}

describe("indexatie verwerken", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false });
    const [k] = await db.insert(S.klanten).values({ naam: "Nieuw-Zuid", naamGenormaliseerd: "nieuw zuid" }).returning();
    klantId = k.id;
  });

  it("B-042/3C-F8: twee keer verwerken stapelt niet; de tweede keer wordt de inzet overgeslagen en dat wordt gemeld", async () => {
    const c = await contract("NZ-1");
    const i = await inzet(c.id, "Paul");
    const invoer = { contractId: c.id, percentage: 4.6, ingangsdatum: "2026-01-01", afronding: "cent" as const, inzetIds: [i.id] };
    const r1 = await verwerkIndexatie(invoer, null, db, { today: "2026-11-11" });
    expect(r1.resultaat.map((x) => x.naar)).toEqual([104.6]);
    const r2 = await verwerkIndexatie(invoer, null, db, { today: "2026-11-11" });
    expect(r2.resultaat.filter((x) => x.naar !== null)).toHaveLength(0);
    expect(r2.overgeslagen).toEqual([expect.objectContaining({ inzetId: i.id, reden: expect.stringContaining("al geïndexeerd per 2026-01-01") })]);
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, i.id) }))!.tarief).toBe("104.60");
    const historie = await db.query.tarieven.findMany({ where: eq(S.tarieven.inzetId, i.id) });
    expect(historie.filter((t) => t.reden === "indexatie" && t.geldigVanaf === "2026-01-01")).toHaveLength(1);
  });

  it("3C-F2: een negatief percentage of een lager nieuw tarief wordt niet stil toegepast", async () => {
    const c = await contract("NZ-2");
    const a = await inzet(c.id, "Jelle", "96.00");
    const b = await inzet(c.id, "Sander", "101.00");
    const r = await verwerkIndexatie(
      { contractId: c.id, percentage: 3, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [a.id, b.id], nieuweTarieven: [{ inzetId: a.id, nieuwTarief: 92.47 }] },
      null,
      db,
      { today: "2026-11-11" },
    );
    expect(r.resultaat.find((x) => x.inzetId === b.id)?.naar).toBe(104.03);
    expect(r.resultaat.find((x) => x.inzetId === a.id)?.naar ?? null).toBeNull();
    expect(r.overgeslagen).toEqual([expect.objectContaining({ inzetId: a.id, reden: expect.stringContaining("lager") })]);
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, a.id) }))!.tarief).toBe("96.00");

    const neg = await verwerkIndexatie({ contractId: c.id, percentage: -2, ingangsdatum: "2027-01-01", afronding: "cent", inzetIds: [a.id] }, null, db, { today: "2027-02-01" });
    expect(neg.resultaat.every((x) => x.naar === null)).toBe(true);
    expect(neg.overgeslagen[0].reden).toContain("lager");
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, a.id) }))!.tarief).toBe("96.00");

    // Bewust verlagen kan wel, met de uitdrukkelijke keuze.
    const bewust = await verwerkIndexatie({ contractId: c.id, percentage: -2, ingangsdatum: "2027-01-01", afronding: "cent", inzetIds: [a.id], verlagingToestaan: true }, null, db, { today: "2027-02-01" });
    expect(bewust.resultaat[0].naar).toBe(94.08);
  });

  it("B-043: de correctie-actie noemt dezelfde weken en periode als het verzoek (t/m de laatst afgesloten periode)", async () => {
    const c = await contract("NZ-3");
    const i = await inzet(c.id, "Robert");
    await verwerkIndexatie({ contractId: c.id, percentage: 4.6, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [i.id] }, null, db, { today: "2026-11-11" });
    const corr = (await db.query.acties.findFirst({ where: eq(S.acties.dedupeKey, `indexatie_verwerken:${c.id}:2026`) }))!;
    // Verzoek op 11-11-2026: "t/m week 44 (periode 11, afgesloten 04-11-2026), vanaf periode 12 (week 45)".
    expect(corr.omschrijving).toContain("t/m week 44 (periode 11, afgesloten 04-11-2026)");
    expect(corr.omschrijving).toContain("vanaf periode 12 (week 45)");
    expect(corr.omschrijving).not.toContain("week 46");
  });

  it("B-054: na gedeeltelijke verwerking komt de rest terug; bewust afgerond zonder verwerking blijft dicht tot er iemand bijkomt", async () => {
    const c = await contract("NZ-4");
    const a = await inzet(c.id, "Klaes");
    const b = await inzet(c.id, "Semere");
    await runDailyRules({ today: "2026-10-02" });
    const key = `indexatie_aanvragen:${c.id}:2026`;
    const aanvraag = (await db.query.acties.findFirst({ where: eq(S.acties.dedupeKey, key) }))!;
    expect(aanvraag.status).toBe("open");
    // Alleen Klaes verwerkt: de aanvraag sluit, maar Semere staat nog op het oude prijspeil.
    await verwerkIndexatie({ contractId: c.id, actieId: aanvraag.id, percentage: 4.6, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [a.id] }, null, db, { today: "2026-10-02" });
    await runDailyRules({ today: "2026-10-03" });
    const na = (await db.query.acties.findFirst({ where: eq(S.acties.id, aanvraag.id) }))!;
    expect(na.status).toBe("open");
    expect(na.omschrijving).toContain("Betreft: Semere");
    expect(na.omschrijving).toContain("Al op prijspeil 2026: Klaes");
    void b;

    // Ander contract: bewust afgerond zonder verwerking (bv. klant sprak 0 % af).
    const c2 = await contract("NZ-5");
    await inzet(c2.id, "Ramkishoor");
    await runDailyRules({ today: "2026-10-03" });
    const key2 = `indexatie_aanvragen:${c2.id}:2026`;
    const a2 = (await db.query.acties.findFirst({ where: eq(S.acties.dedupeKey, key2) }))!;
    await db.update(S.acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(S.acties.id, a2.id));
    await runDailyRules({ today: "2026-10-04" });
    await runDailyRules({ today: "2026-10-05" });
    expect((await db.query.acties.findFirst({ where: eq(S.acties.id, a2.id) }))!.status).toBe("afgerond");
    // Daarna komt er een nieuwe lopende inzet (gestart vóór het indexatiemoment) bij: dan wel weer open.
    await inzet(c2.id, "Nieuwe Collega");
    await runDailyRules({ today: "2026-10-06" });
    expect((await db.query.acties.findFirst({ where: eq(S.acties.id, a2.id) }))!.status).toBe("open");
  });
});
