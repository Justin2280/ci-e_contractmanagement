import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL = "pglite://memory";

// B-104, 3C-F14: foutmeldingen op Instellingen en Contract in gewone taal, met de naam van het veld zoals op het scherm.
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "beheer@ci-engineers.com", role: "admin", actief: true }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { contracten } = await import("@/lib/db/schema");
const { DEFAULT_SETTINGS } = await import("@/lib/settings");
const { updateRegels } = await import("@/app/(app)/instellingen/actions");
const { updateContract } = await import("@/app/(app)/contracten/actions");

const TECHNISCH = /Invalid|expected|received|pattern|Too small|Too big|>=|\bnumber\b|regex|[a-z][A-Z][a-z]+:/;

function fd(velden: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(velden)) f.set(k, v);
  return f;
}

describe("leesbare meldingen op Instellingen en Contract", () => {
  let contractId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [c] = await db.insert(contracten).values({ nummer: "TEST-1" }).returning();
    contractId = c.id;
  });

  it("Instellingen: te klein getal en weekdag buiten 1–7", async () => {
    const s = DEFAULT_SETTINGS;
    const r = await updateRegels(
      null,
      fd({
        verlengingDagenVooraf: "-5",
        indexatieWekenVooraf: String(s.indexatieWekenVooraf),
        indexatieAchterafAanvraagMomentDag: "15",
        indexatieAchterafAanvraagMomentMaand: "9",
        opvolgenNaDagen: String(s.opvolgenNaDagen),
        indexatieVoorstelNaMaanden: String(s.indexatieVoorstelNaMaanden),
        contractOpvragenDagenNaStart: String(s.contractOpvragenDagenNaStart),
        reminderWeekdag: "9",
        eindeBeoordelenDagenNa: String(s.eindeBeoordelenDagenNa),
        maandoverzichtOntvangers: s.maandoverzichtOntvangers,
        maandoverzichtDag: String(s.maandoverzichtDag),
      }),
    );
    expect(r?.ok).toBe(false);
    expect(r?.message).toContain("Verlenging uitvragen (dagen vóór einddatum): moet minimaal 7 zijn");
    expect(r?.message).toContain("Weekdag van de herinneringsmail: vul een getal van 1 (maandag) tot en met 7 (zondag) in");
    expect(r?.message).not.toMatch(TECHNISCH);
  });

  it("Contract: opzegtermijn die geen getal is", async () => {
    const r = await updateContract(
      null,
      fd({ id: contractId, nummer: "TEST-1", titel: "", soort: "overig", status: "actief", klantId: "", projectId: "", parentContractId: "", startdatum: "", einddatum: "", einddatumType: "vast", opzegtermijnDagen: "een maand", opzegtermijnToelichting: "", verlengingAfspraak: "", intermediair: "", eindklant: "", indexatie: "onbekend", indexatieToelichting: "", betalingstermijnDagen: "", facturatieFrequentie: "", factuurEisen: "", getekendOp: "", samenvatting: "", notities: "", indexatieKwartaal: "" }),
    );
    expect(r?.ok).toBe(false);
    expect(r?.message).toBe("Opzegtermijn (dagen): vul een heel aantal dagen in, bijvoorbeeld 30, of laat het leeg");
  });

  it("Contract (B-081): een einddatum vóór de startdatum wordt geweigerd en er wordt niets opgeslagen", async () => {
    const r = await updateContract(
      null,
      fd({ id: contractId, nummer: "TEST-1", titel: "", soort: "overig", status: "actief", klantId: "", projectId: "", parentContractId: "", startdatum: "2026-06-01", einddatum: "2026-01-31", einddatumType: "vast", opzegtermijnDagen: "", opzegtermijnToelichting: "", verlengingAfspraak: "", intermediair: "", eindklant: "", indexatie: "onbekend", indexatieToelichting: "", betalingstermijnDagen: "", facturatieFrequentie: "", factuurEisen: "", getekendOp: "", samenvatting: "", notities: "", indexatieKwartaal: "" }),
    );
    expect(r).toMatchObject({ ok: false, message: "Einddatum: deze ligt vóór de startdatum." });
    const c = await db.query.contracten.findFirst({ where: (t, { eq }) => eq(t.id, contractId) });
    expect(c?.startdatum ?? null).toBeNull();
  });
});
