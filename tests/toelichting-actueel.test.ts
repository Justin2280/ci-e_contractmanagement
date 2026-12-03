import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// De toelichting van een actie werd alleen bij het aanmaken geschreven: "Inzet eindigt op 2026-12-31 (over 60 dagen)"
// stond er op 3 december nog steeds. De dagelijkse run houdt de toelichting van open acties nu actueel, en het aantal
// dagen wordt bij het tonen uitgerekend.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { runDailyRules } = await import("@/lib/rules/run");
const { toelichtingVoorWeergave } = await import("@/lib/rules/tekst");

let klantId: string;
let userId: string;
let nr = 0;

async function inzetMetVerlengingsactie(velden: Partial<typeof S.inzetten.$inferInsert> = {}) {
  const [m] = await db.insert(S.medewerkers).values({ naam: `Persoon ${++nr}`, naamGenormaliseerd: `persoon ${nr}` }).returning();
  const [i] = await db
    .insert(S.inzetten)
    .values({ medewerkerId: m.id, klantId, startdatum: "2025-09-29", einddatum: "2026-12-31", einddatumType: "vast", status: "actief", contractnummerTekst: "X", ...velden })
    .returning();
  await runDailyRules({ today: "2026-11-01" });
  const actie = (await db.query.acties.findMany({ where: eq(S.acties.inzetId, i.id) })).find((a) => a.soort === "verlenging_uitvragen")!;
  return { inzet: i, actie };
}
const actieNu = async (id: string) => (await db.query.acties.findFirst({ where: eq(S.acties.id, id) }))!;

describe("de toelichting van een open actie blijft actueel", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false, verlengingDagenVooraf: 60 });
    klantId = (await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning())[0].id;
    userId = (await db.insert(S.users).values({ email: "j@ci-engineers.com", naam: "Justin" }).returning())[0].id;
  });

  it("nieuw aangemaakt: de opgeslagen tekst noemt geen aantal dagen; het scherm rekent het uit", async () => {
    const { actie } = await inzetMetVerlengingsactie();
    expect(actie.omschrijving).toBe("Inzet eindigt op 31-12-2026.");
    expect(toelichtingVoorWeergave(actie.omschrijving, "2026-11-01")).toBe("Inzet eindigt op 31-12-2026 (over 60 dagen).");
    expect(toelichtingVoorWeergave(actie.omschrijving, "2026-12-03")).toBe("Inzet eindigt op 31-12-2026 (over 28 dagen).");
  });

  it("een open actie met de oude tekst wordt bij de volgende run ververst; uiterste datum, status en toewijzing blijven", async () => {
    const { actie } = await inzetMetVerlengingsactie();
    await db.update(S.acties).set({ omschrijving: "Inzet eindigt op 2026-12-31 (over 60 dagen).", toegewezenUserId: userId, vervaldatum: "2026-12-17" }).where(eq(S.acties.id, actie.id));
    await runDailyRules({ today: "2026-12-03" });
    const na = await actieNu(actie.id);
    expect(na.omschrijving).toBe("Inzet eindigt op 31-12-2026.");
    expect(na).toMatchObject({ status: "open", vervaldatum: "2026-12-17", toegewezenUserId: userId, titel: actie.titel });
  });

  it("ook 'concept klaar' wordt ververst; een verstuurde vraag wordt niet herschreven maar toont wel het juiste aantal dagen", async () => {
    const a = await inzetMetVerlengingsactie();
    const b = await inzetMetVerlengingsactie();
    const oud = "Inzet eindigt op 2026-12-31 (over 60 dagen).";
    await db.update(S.acties).set({ omschrijving: oud, status: "conceptmail_klaar" }).where(eq(S.acties.id, a.actie.id));
    await db.update(S.acties).set({ omschrijving: oud, status: "verstuurd" }).where(eq(S.acties.id, b.actie.id));
    await runDailyRules({ today: "2026-12-03" });
    expect((await actieNu(a.actie.id)).omschrijving).toBe("Inzet eindigt op 31-12-2026.");
    const verstuurd = await actieNu(b.actie.id);
    expect(verstuurd).toMatchObject({ omschrijving: oud, status: "verstuurd" });
    expect(toelichtingVoorWeergave(verstuurd.omschrijving, "2026-12-03")).toBe("Inzet eindigt op 31-12-2026 (over 28 dagen).");
  });

  it("de zin over de opzegtermijn volgt de datum: eerst 'uiterlijk … duidelijkheid', daarna 'de opzegdatum is al verstreken'", async () => {
    const [c] = await db.insert(S.contracten).values({ nummer: `C-${++nr}`, klantId, opzegtermijnDagen: 30 }).returning();
    const { actie } = await inzetMetVerlengingsactie({ contractId: c.id });
    expect(actie.omschrijving).toBe("Inzet eindigt op 31-12-2026. Opzegtermijn 30 dagen: uiterlijk 01-12-2026 duidelijkheid.");
    await runDailyRules({ today: "2026-12-03" });
    expect((await actieNu(actie.id)).omschrijving).toBe("Inzet eindigt op 31-12-2026. Opzegtermijn 30 dagen: de opzegdatum is al verstreken; zo snel mogelijk duidelijkheid.");
  });

  it("een afgeronde of genegeerde actie blijft zoals hij was", async () => {
    const { actie } = await inzetMetVerlengingsactie();
    const oud = "Inzet eindigt op 2026-12-31 (over 60 dagen).";
    await db.update(S.acties).set({ omschrijving: oud, status: "afgerond", afgerondOp: new Date("2026-11-05") }).where(eq(S.acties.id, actie.id));
    await runDailyRules({ today: "2026-12-03" });
    expect((await actieNu(actie.id)).omschrijving).toBe(oud);
  });
});
