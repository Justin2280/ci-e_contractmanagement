import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// QA 2A/3B: acties rond het einde van een inzet die verdwijnen of blijven hangen
// (B-040, B-044, B-103, B-047, B-046).

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { runDailyRules } = await import("@/lib/rules/run");
const { besluitEindeInzet } = await import("@/lib/inzetten/einde");

let klantId: string;
let medewerkerId: string;

async function nieuweInzet(velden: Partial<typeof S.inzetten.$inferInsert>) {
  const [i] = await db
    .insert(S.inzetten)
    .values({ medewerkerId, klantId, startdatum: "2025-01-01", einddatumType: "vast", status: "actief", contractnummerTekst: "X", ...velden })
    .returning();
  return i;
}
const actiesVan = (inzetId: string) => db.query.acties.findMany({ where: eq(S.acties.inzetId, inzetId) });
const actie = (id: string) => db.query.acties.findFirst({ where: eq(S.acties.id, id) });

describe("acties rond het einde van een inzet", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false });
    const [k] = await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(S.medewerkers).values({ naam: "Paul", naamGenormaliseerd: "paul" }).returning();
    klantId = k.id;
    medewerkerId = m.id;
  });

  it("B-040: de mail-actie van een einde-besluit overleeft de volgende dagelijkse run (verlengen en beëindigen)", async () => {
    const a = await nieuweInzet({ einddatum: "2026-10-31" });
    const b = await nieuweInzet({ einddatum: "2026-10-31" });
    await runDailyRules({ today: "2026-11-10" });
    const rA = await besluitEindeInzet({ inzetId: a.id, besluit: "verlengen", datum: "2027-06-30", mail: "bevestig_verlenging" }, null, db);
    const rB = await besluitEindeInzet({ inzetId: b.id, besluit: "beeindigen_einddatum", mail: "bevestig_beeindiging" }, null, db);
    await runDailyRules({ today: "2026-11-11" });
    await runDailyRules({ today: "2026-11-20" });
    expect((await actie(rA.mailActieId!))?.status).toBe("open");
    expect((await actie(rB.mailActieId!))?.status).toBe("open");
    // B-103: na verlengen geen nieuwe "Einde beoordelen" voor de oude datum; alleen de mail-actie staat open, met een duidelijke titel.
    // (Een lopend tariefvoorstel mag blijven: dat hoort juist bij de verlenging.)
    const openA = (await actiesVan(a.id)).filter((x) => ["open", "conceptmail_klaar", "verstuurd"].includes(x.status) && x.soort !== "indexatie_voorstellen");
    expect(openA.map((x) => x.id)).toEqual([rA.mailActieId]);
    expect(openA[0].titel).toContain("Bevestiging van de verlenging");
    expect((await actiesVan(a.id)).some((x) => x.dedupeKey === `einde_beoordelen:${a.id}:2026-10-31` && x.status === "open")).toBe(false);
  });

  it("B-044: na het besluit sluit ook een verstuurde verlengingsactie (en blijft niet in 'wacht op reactie')", async () => {
    const c = await nieuweInzet({ einddatum: "2026-12-15" });
    const d = await nieuweInzet({ einddatum: "2026-12-15" });
    await runDailyRules({ today: "2026-11-11" });
    for (const i of [c, d]) await db.update(S.acties).set({ status: "verstuurd", opvolgenOp: "2026-11-25" }).where(eq(S.acties.inzetId, i.id));
    await besluitEindeInzet({ inzetId: c.id, besluit: "verlengen", datum: "2027-12-31", mail: "geen" }, null, db);
    await besluitEindeInzet({ inzetId: d.id, besluit: "beeindigen_einddatum", mail: "geen" }, null, db);
    for (const i of [c, d]) {
      const rows = await actiesVan(i.id);
      expect(rows.filter((x) => x.soort === "verlenging_uitvragen").map((x) => x.status)).toEqual(["afgerond"]);
    }
    await runDailyRules({ today: "2026-11-26" });
    expect((await actiesVan(c.id)).filter((x) => x.status === "verstuurd" && x.soort !== "indexatie_voorstellen")).toHaveLength(0);
  });

  it("B-044: met de verstuurde verlengingsactie als mail-actie blijft alleen die open, weer als concept te maken", async () => {
    const e = await nieuweInzet({ einddatum: "2026-12-16" });
    await runDailyRules({ today: "2026-11-11" });
    const verlenging = (await actiesVan(e.id)).find((x) => x.soort === "verlenging_uitvragen")!;
    await db.update(S.acties).set({ status: "verstuurd", opvolgenOp: "2026-11-25" }).where(eq(S.acties.id, verlenging.id));
    const r = await besluitEindeInzet({ inzetId: e.id, besluit: "verlengen", datum: "2027-12-31", mail: "bevestig_verlenging", actieId: verlenging.id }, null, db);
    expect(r.mailActieId).toBe(verlenging.id);
    const na = (await actie(verlenging.id))!;
    expect(na.status).toBe("open");
    expect(na.opvolgenOp).toBeNull();
    await runDailyRules({ today: "2026-11-12" });
    expect((await actie(verlenging.id))?.status).toBe("open");
  });

  it("B-103: beëindigen sluit ook 'Tariefverhoging voorstellen' en 'Einde beoordelen' van die inzet meteen", async () => {
    const f = await nieuweInzet({ einddatum: "2026-11-01" });
    await db.insert(S.acties).values([
      { soort: "einde_beoordelen", titel: "Einde beoordelen", inzetId: f.id, status: "open", dedupeKey: `einde_beoordelen:${f.id}:2026-11-01` },
      { soort: "indexatie_voorstellen", titel: "Tariefverhoging voorstellen", inzetId: f.id, status: "open", dedupeKey: `indexatie_voorstellen:${f.id}:2026` },
    ]);
    await besluitEindeInzet({ inzetId: f.id, besluit: "beeindigen_einddatum", mail: "geen" }, null, db);
    expect((await actiesVan(f.id)).filter((x) => x.status === "open")).toHaveLength(0);
  });

  it("B-047: een nieuwe kwartaalcheck pas als de vorige van dezelfde inzet is afgehandeld", async () => {
    const g = await nieuweInzet({ einddatum: null, einddatumType: "onbepaald" });
    await runDailyRules({ today: "2026-08-01" });
    await runDailyRules({ today: "2026-10-02" });
    await runDailyRules({ today: "2027-01-05" });
    const checks = (await actiesVan(g.id)).filter((x) => x.soort === "einddatum_controleren");
    expect(checks).toHaveLength(1);
    await db.update(S.acties).set({ status: "afgerond", afgerondOp: new Date("2027-01-06T10:00:00Z") }).where(eq(S.acties.id, checks[0].id));
    await runDailyRules({ today: "2027-01-07" });
    expect((await actiesVan(g.id)).filter((x) => x.soort === "einddatum_controleren" && x.status === "open")).toHaveLength(1);
  });

  it("B-047: 'Contract opvragen' stapelt niet over de jaarwisseling en een genegeerde komt niet binnen 90 dagen terug", async () => {
    const h = await nieuweInzet({ einddatum: null, einddatumType: "ntb", contractnummerTekst: null, startdatum: "2026-10-01" });
    await runDailyRules({ today: "2026-12-01" });
    await runDailyRules({ today: "2027-01-02" });
    let rows = (await actiesVan(h.id)).filter((x) => x.soort === "contract_opvragen");
    expect(rows).toHaveLength(1);
    await db.update(S.acties).set({ status: "genegeerd", afgerondOp: new Date("2027-01-03T10:00:00Z") }).where(eq(S.acties.id, rows[0].id));
    // Bewust genegeerd: niet de volgende dag(en) en ook niet bij de jaarwisseling meteen terug.
    await runDailyRules({ today: "2027-01-04" });
    await runDailyRules({ today: "2027-03-01" });
    rows = (await actiesVan(h.id)).filter((x) => x.soort === "contract_opvragen");
    expect(rows.filter((x) => x.status === "open")).toHaveLength(0);
    // Na 90 dagen mag de vraag weer komen.
    await runDailyRules({ today: "2027-04-10" });
    expect((await actiesVan(h.id)).filter((x) => x.soort === "contract_opvragen" && x.status === "open")).toHaveLength(1);
  });

  it("B-046: geen tweede 'Tariefverhoging voorstellen' rond de jaarwisseling zolang de vorige openstaat", async () => {
    const j = await nieuweInzet({ einddatum: "2027-01-20", tarief: "90.00", tariefGeldigVanaf: "2025-01-10" });
    await runDailyRules({ today: "2026-12-01" });
    await runDailyRules({ today: "2027-01-05" });
    const voorstellen = (await actiesVan(j.id)).filter((x) => x.soort === "indexatie_voorstellen");
    expect(voorstellen).toHaveLength(1);
  });
  it("hertest B: een tariefvoorstel is achterhaald zodra het tarief daarna is vastgelegd, ook met een ingangsdatum in het verleden", async () => {
    // Werkopdracht goedgekeurd op 2 december met een tarief dat al per 8 september geldt: het voorstel van vóór die tijd is niet meer waar.
    const k = await nieuweInzet({ einddatumType: "einde_opdracht", tarief: "118.00", tariefGeldigVanaf: "2024-01-01", startdatum: "2024-01-01" });
    await runDailyRules({ today: "2026-12-01" });
    const voor = (await actiesVan(k.id)).filter((x) => x.soort === "indexatie_voorstellen" && x.status === "open");
    expect(voor).toHaveLength(1);
    await db.update(S.acties).set({ createdAt: new Date("2026-12-01T06:00:00Z") }).where(eq(S.acties.id, voor[0].id));
    await db.update(S.inzetten).set({ tarief: "88.00", tariefGeldigVanaf: "2026-09-08" }).where(eq(S.inzetten.id, k.id));
    await db.insert(S.tarieven).values({ inzetId: k.id, bedrag: "88.00", geldigVanaf: "2026-09-08", reden: "handmatig", bron: "Werkopdracht", createdAt: new Date("2026-12-02T12:00:00Z") });
    await runDailyRules({ today: "2026-12-02" });
    expect((await actie(voor[0].id))!.status).toBe("afgerond");
    expect((await actiesVan(k.id)).filter((x) => x.soort === "indexatie_voorstellen" && x.status === "open")).toHaveLength(0);
  });
});
