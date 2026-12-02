import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// B-039 / 3B-29: een ongeldige "MM-DD" (in een contract of in de instellingen) mag de dagelijkse run nooit platleggen.

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com", role: "admin", actief: true }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings, getSettings, setSetting } = await import("@/lib/settings");
const { instellingen } = await import("@/lib/db/schema");
const { runDailyRules } = await import("@/lib/rules/run");
const { evalueerRegels, volgendIndexatieMoment } = await import("@/lib/rules/engine");
const { DEFAULT_SETTINGS, SettingsSchema } = await import("@/lib/settings-schema");
const { updateContract } = await import("@/app/(app)/contracten/actions");
const { indexatieMomentOngeldig } = await import("@/lib/rules/engine");

let klantId: string;
let medewerkerId: string;

async function contractMet(nummer: string, velden: Partial<typeof S.contracten.$inferInsert>) {
  const [c] = await db
    .insert(S.contracten)
    .values({ nummer, soort: "overeenkomst_van_opdracht", klantId, einddatumType: "einde_opdracht", indexatie: "jaarlijks_overleg", startdatum: "2020-01-01", ...velden })
    .returning();
  await db.insert(S.inzetten).values({ medewerkerId, klantId, contractId: c.id, startdatum: "2021-01-01", einddatumType: "einde_opdracht", status: "actief", tarief: "100.00" });
  return c;
}

function contractFormulier(id: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  const velden: Record<string, string> = {
    id,
    nummer: "FORM-1",
    titel: "",
    soort: "overeenkomst_van_opdracht",
    status: "actief",
    klantId: "",
    projectId: "",
    parentContractId: "",
    startdatum: "",
    einddatum: "",
    einddatumType: "einde_opdracht",
    opzegtermijnDagen: "",
    opzegtermijnToelichting: "",
    verlengingAfspraak: "",
    intermediair: "",
    eindklant: "",
    indexatie: "jaarlijks_cbs",
    indexatieMomentDag: "1",
    indexatieMomentMaand: "7",
    indexatieToelichting: "",
    betalingstermijnDagen: "",
    facturatieFrequentie: "",
    factuurEisen: "",
    getekendOp: "",
    samenvatting: "",
    notities: "",
    indexatieWijze: "vooraf",
    indexatieAanvraagMomentDag: "",
    indexatieAanvraagMomentMaand: "",
    indexatieKwartaal: "",
    ...extra,
  };
  for (const [k, v] of Object.entries(velden)) fd.set(k, v);
  return fd;
}

describe("ongeldige maand-dag in de pure engine", () => {
  const basis = {
    id: "i",
    medewerkerId: "m",
    medewerkerNaam: "Paul",
    klantNaam: "K",
    projectNaam: null,
    status: "actief",
    startdatum: "2020-01-01",
    einddatum: null,
    einddatumType: "einde_opdracht",
    contractId: "c",
    contractnummerTekst: null,
    actiehouderUserId: null,
  };
  it("valt bij een ongeldig indexatiemoment terug op 1 januari en maakt van 29 februari 28 februari", () => {
    expect(volgendIndexatieMoment("2026-11-01", "13-40")).toBe("2027-01-01");
    expect(volgendIndexatieMoment("2026-11-01", "31-12")).toBe("2027-01-01");
    expect(volgendIndexatieMoment("2026-11-01", "02-29")).toBe("2027-02-28");
    expect(indexatieMomentOngeldig("31-12")).toBe(true);
    expect(indexatieMomentOngeldig("07-01")).toBe(false);
    expect(indexatieMomentOngeldig(null)).toBe(false);
  });

  it("gooit niet op een vooraf-contract met 02-29 of 31-12", () => {
    for (const moment of ["02-29", "31-12", "13-40"]) {
      expect(() =>
        evalueerRegels({
          today: "2027-01-20",
          settings: DEFAULT_SETTINGS,
          inzetten: [{ ...basis, contract: { id: "c", nummer: "C", indexatie: "jaarlijks_overleg", indexatieMoment: moment, opzegtermijnDagen: null, reviewStatus: "x", heeftDocument: false } }],
        }),
      ).not.toThrow();
    }
  });

  it("gebruikt bij achteraf een geldige aanvraagdatum, ook als contract en instelling onzin bevatten", () => {
    const r = evalueerRegels({
      today: "2026-09-10",
      settings: { ...DEFAULT_SETTINGS, indexatieAchterafAanvraagMoment: "15-09" },
      inzetten: [
        {
          ...basis,
          contract: { id: "c", nummer: "C", indexatie: "jaarlijks_overleg", indexatieMoment: "31-12", indexatieWijze: "achteraf_correctie", indexatieAanvraagMoment: "13-40", opzegtermijnDagen: null, reviewStatus: "x", heeftDocument: false },
        },
      ],
    });
    const a = r.find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a).toBeTruthy();
    expect(a.vervaldatum).toBe("2026-09-15");
  });

  it("instelling: een opgeslagen ongeldige waarde valt terug op de standaard (en zet niet alle instellingen terug)", () => {
    const s = SettingsSchema.parse({ ...DEFAULT_SETTINGS, indexatieAchterafAanvraagMoment: "15-09", verlengingDagenVooraf: 90 });
    expect(s.indexatieAchterafAanvraagMoment).toBe("09-15");
    expect(s.verlengingDagenVooraf).toBe(90);
    expect(SettingsSchema.parse({ ...DEFAULT_SETTINGS, indexatieAchterafAanvraagMoment: "02-29" }).indexatieAchterafAanvraagMoment).toBe("02-28");
  });
});

describe("dagelijkse run met kapotte maand-dag in de database", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false });
    const [k] = await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(S.medewerkers).values({ naam: "Paul", naamGenormaliseerd: "paul" }).returning();
    klantId = k.id;
    medewerkerId = m.id;
  });

  it("slaagt met contracten op 31-12 en 13-40 en maakt de andere acties gewoon aan", async () => {
    await contractMet("BAD-1", { indexatieMoment: "31-12" });
    await contractMet("BAD-2", { indexatieMoment: "13-40", indexatieWijze: "achteraf_correctie", indexatieAanvraagMoment: "15-09" });
    const [goed] = await db
      .insert(S.inzetten)
      .values({ medewerkerId, klantId, startdatum: "2025-01-01", einddatum: "2026-12-31", einddatumType: "vast", status: "actief", contractnummerTekst: "Y" })
      .returning();
    const fout = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await runDailyRules({ today: "2026-11-27" });
    expect(r.aangemaakt).toBeGreaterThan(0);
    const verlenging = await db.query.acties.findMany({ where: (a, { eq }) => eq(a.inzetId, goed.id) });
    expect(verlenging.map((a) => a.soort)).toContain("verlenging_uitvragen");
    // Het kapotte moment wordt gemeld in de log (geen stille gok).
    expect(fout.mock.calls.some((c) => String(c[0]).includes("ongeldig"))).toBe(true);
    fout.mockRestore();
  });

  it("slaagt ook met een ongeldig aanvraagmoment in de opgeslagen instellingen", async () => {
    const huidig = await getSettings();
    await setSetting("algemeen", { ...huidig, indexatieAchterafAanvraagMoment: "15-09" });
    expect((await getSettings()).indexatieAchterafAanvraagMoment).toBe("09-15");
    await expect(runDailyRules({ today: "2026-11-28" })).resolves.toBeTruthy();
    await db.delete(instellingen).where(eq(instellingen.key, "algemeen"));
    await saveSettings({ tevredenheidActief: false });
  });

  it("schermt de verwerking per inzet af: één onleesbare inzet houdt de rest niet tegen", () => {
    const basis = { medewerkerId: "m", klantNaam: "K", projectNaam: null, status: "actief", startdatum: "2025-01-01", einddatumType: "vast", contractId: null, contractnummerTekst: "X", actiehouderUserId: null, contract: null };
    const fout = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = evalueerRegels({
      today: "2026-11-27",
      settings: DEFAULT_SETTINGS,
      inzetten: [
        // Kapotte datum uit oude data: parseISO geeft "Invalid Date" en date-fns gooit bij het formatteren.
        { ...basis, id: "kapot", medewerkerNaam: "Kapot", einddatum: "2026-12-3x" },
        { ...basis, id: "goed", medewerkerNaam: "Goed", einddatum: "2026-12-20" },
      ],
    });
    expect(r.filter((a) => a.inzetId === "goed").map((a) => a.soort)).toContain("verlenging_uitvragen");
    expect(fout).toHaveBeenCalled();
    fout.mockRestore();
  });
});

describe("contractformulier: indexatiemoment als dag + maand", () => {
  it("slaat 1 juli op als 07-01 en weigert 31 april in gewoon Nederlands", async () => {
    const [c] = await db.insert(S.contracten).values({ nummer: "FORM-1", soort: "overeenkomst_van_opdracht", einddatumType: "einde_opdracht" }).returning();
    const ok = await updateContract(null, contractFormulier(c.id));
    expect(ok?.ok).toBe(true);
    expect((await db.query.contracten.findFirst({ where: eq(S.contracten.id, c.id) }))!.indexatieMoment).toBe("07-01");

    const fout = await updateContract(null, contractFormulier(c.id, { indexatieMomentDag: "31", indexatieMomentMaand: "4" }));
    expect(fout?.ok).toBe(false);
    expect(fout?.message).toContain("April heeft geen 31 dagen");
    expect(fout?.message).not.toMatch(/regex|pattern|Invalid/i);

    const schrikkel = await updateContract(null, contractFormulier(c.id, { indexatieMomentDag: "29", indexatieMomentMaand: "2", indexatieAanvraagMomentDag: "15", indexatieAanvraagMomentMaand: "9" }));
    expect(schrikkel?.ok).toBe(true);
    const na = (await db.query.contracten.findFirst({ where: eq(S.contracten.id, c.id) }))!;
    expect(na.indexatieMoment).toBe("02-28");
    expect(na.indexatieAanvraagMoment).toBe("09-15");

    // Leeg laten = geen eigen moment (standaard / instelling).
    const leeg = await updateContract(null, contractFormulier(c.id, { indexatieMomentDag: "", indexatieMomentMaand: "" }));
    expect(leeg?.ok).toBe(true);
    expect((await db.query.contracten.findFirst({ where: eq(S.contracten.id, c.id) }))!.indexatieMoment).toBeNull();
    // Half ingevuld is een fout.
    expect((await updateContract(null, contractFormulier(c.id, { indexatieMomentDag: "5", indexatieMomentMaand: "" })))?.ok).toBe(false);
  });
});
