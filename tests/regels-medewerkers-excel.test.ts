import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import * as XLSX from "xlsx";

/**
 * Testronde november 2026, blok 5: facturatieregels, medewerkers, validatie, Excel
 * (B-072, B-073, B-115, B-083, B-102, B-081, B-071, B-084). Vaste datums; niets hangt af van vandaag.
 */
process.env.DATABASE_URL = "pglite://memory";
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { ensurePeriodesEnRegels } = await import("@/lib/facturatie/periodes");
const { zetUitDienst, herstelInDienst } = await import("@/app/(app)/medewerkers/actions");
const { addContactpersoon, updateContactpersoon, updateKlant } = await import("@/app/(app)/klanten/actions");
const { approveExtraction } = await import("@/lib/review/approve");
const { applyPlanning } = await import("@/lib/review/apply-planning");
const { parseExcelDate, parseTarief, parseFactureerOverzicht } = await import("@/lib/excel/parse-factureeroverzicht");
const { importFactureerOverzicht } = await import("@/lib/excel/import");

let klantId: string;
let nr = 0;
async function inzet(values: Partial<typeof S.inzetten.$inferInsert>) {
  const [m] = await db.insert(S.medewerkers).values({ naam: `Regel Persoon ${++nr}`, naamGenormaliseerd: `persoon regel ${nr}` }).returning();
  return (await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, status: "actief", einddatumType: "vast", ...values }).returning())[0];
}
async function periodesMetRegel(inzetId: string) {
  const regels = await db.query.facturatieRegels.findMany({ where: eq(S.facturatieRegels.inzetId, inzetId), with: { periode: true } });
  return regels.map((r) => r.periode.nummer).sort((a, b) => a - b);
}
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("blok 5: facturatieregels volgen de looptijd", () => {
  beforeAll(async () => {
    await runMigrations(db);
    klantId = (await db.insert(S.klanten).values({ naam: "Regel Klant", naamGenormaliseerd: "regel klant" }).returning())[0].id;
  });

  it("B-072: een inzet die vooruit op 'beëindigd' staat, krijgt regels tot zijn einddatum", async () => {
    const i = await inzet({ status: "beeindigd", startdatum: "2026-09-01", einddatum: "2026-12-15" });
    await ensurePeriodesEnRegels("2026-12-10");
    // Periode 9 (13-08 t/m 09-09) t/m 13 (03-12 t/m 31-12).
    expect(await periodesMetRegel(i.id)).toEqual([9, 10, 11, 12, 13]);
  });

  it("B-073: een inzet zonder startdatum krijgt geen regels vóór zijn aanmaakdatum", async () => {
    const i = await inzet({ startdatum: null, einddatumType: "ntb", createdAt: new Date("2026-11-20T10:00:00Z") });
    await ensurePeriodesEnRegels("2026-12-10");
    expect(await periodesMetRegel(i.id)).toEqual([12, 13]);
  });

  it("B-073/B-115: regels buiten de (gecorrigeerde) looptijd verdwijnen, tenzij er al iets op is afgevinkt", async () => {
    const i = await inzet({ startdatum: "2026-06-01", einddatumType: "onbepaald" });
    await ensurePeriodesEnRegels("2026-12-10");
    expect(await periodesMetRegel(i.id)).toEqual([6, 7, 8, 9, 10, 11, 12, 13]);
    const p7 = (await db.query.facturatiePeriodes.findFirst({ where: and(eq(S.facturatiePeriodes.jaar, 2026), eq(S.facturatiePeriodes.nummer, 7)) }))!;
    await db.update(S.facturatieRegels).set({ opmerking: "uren al gefactureerd via oude bon" }).where(and(eq(S.facturatieRegels.inzetId, i.id), eq(S.facturatieRegels.periodeId, p7.id)));
    // Startdatum gecorrigeerd naar 1 oktober en de inzet eindigt op 1 november (status nog "actief").
    await db.update(S.inzetten).set({ startdatum: "2026-10-01", einddatum: "2026-11-01", einddatumType: "vast" }).where(eq(S.inzetten.id, i.id));
    await ensurePeriodesEnRegels("2026-12-10");
    expect(await periodesMetRegel(i.id)).toEqual([7, 10, 11]);
  });
});

describe("blok 5: uit dienst en weer in dienst (B-083, B-102)", () => {
  it("kort alleen inzetten die na de uitdienstdatum doorlopen, en 'weer in dienst' herstelt ze", async () => {
    const [m] = await db.insert(S.medewerkers).values({ naam: "Uit Dienst", naamGenormaliseerd: "dienst uit" }).returning();
    const eerder = (await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, status: "actief", startdatum: "2026-01-01", einddatum: "2026-08-31", einddatumType: "vast" }).returning())[0];
    const lopend = (await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, status: "actief", startdatum: "2026-02-01", einddatumType: "ntb" }).returning())[0];
    const later = (await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, status: "contract_wachten", startdatum: "2026-11-01", einddatumType: "ntb", notities: "Afspraak per mail" }).returning())[0];

    const r = await zetUitDienst(null, fd({ id: m.id, uitDienstOp: "2026-10-01" }));
    expect(r).toMatchObject({ ok: true });
    expect(r!.aangepast!.map((a) => a.id).sort()).toEqual([lopend.id, later.id].sort());

    const get = async (id: string) => (await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, id) }))!;
    expect(await get(eerder.id)).toMatchObject({ einddatum: "2026-08-31", status: "actief" });
    expect(await get(lopend.id)).toMatchObject({ einddatum: "2026-10-01", einddatumType: "vast", status: "beeindigd" });
    const l = await get(later.id);
    expect(l.einddatum).toBeNull();
    expect(l.status).toBe("beeindigd");
    expect(l.notities).toMatch(/gaat niet door/i);

    const h = await herstelInDienst(null, fd({ id: m.id }));
    expect(h).toMatchObject({ ok: true });
    expect(h!.message).toMatch(/2 inzet/);
    expect(await get(lopend.id)).toMatchObject({ einddatum: null, einddatumType: "ntb", status: "actief" });
    expect(await get(later.id)).toMatchObject({ einddatum: null, status: "contract_wachten", notities: "Afspraak per mail" });
    expect(await get(eerder.id)).toMatchObject({ einddatum: "2026-08-31", status: "actief" });
  });

  it("een geplande inzet met een vaste einddatum die niet doorgaat komt daarna niet meer op de facturatielijst", async () => {
    const { looptijdVoorFacturatie } = await import("@/lib/facturatie/periodes");
    const [m] = await db.insert(S.medewerkers).values({ naam: "Niet Begonnen", naamGenormaliseerd: "begonnen niet" }).returning();
    const [gepland] = await db
      .insert(S.inzetten)
      .values({ medewerkerId: m.id, klantId, status: "actief", startdatum: "2026-11-01", einddatum: "2027-06-30", einddatumType: "vast" })
      .returning();
    expect(await zetUitDienst(null, fd({ id: m.id, uitDienstOp: "2026-10-01" }))).toMatchObject({ ok: true });
    const get = async () => (await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, gepland.id) }))!;
    const na = await get();
    // De einddatum in de toekomst mag niet blijven staan: anders maakt de facturatie in 2027 alsnog regels aan.
    expect(na).toMatchObject({ status: "beeindigd", einddatum: null });
    expect(looptijdVoorFacturatie(na)).toBeNull();
    // Weer in dienst zet de oorspronkelijke looptijd terug.
    expect(await herstelInDienst(null, fd({ id: m.id }))).toMatchObject({ ok: true });
    expect(await get()).toMatchObject({ status: "actief", einddatum: "2027-06-30", einddatumType: "vast" });
  });
});

describe("blok 5: validatie (B-081)", () => {
  it("contactpersoon en factuur-e-mail: ongeldige invoer geeft een melding", async () => {
    const [c] = await db.insert(S.contactpersonen).values({ klantId, naam: "Jan Contact", email: "jan@klant.nl" }).returning();
    expect(await updateContactpersoon(null, fd({ id: c.id, klantId, naam: "", email: "", telefoon: "", rol: "" }))).toMatchObject({ ok: false });
    expect(await updateContactpersoon(null, fd({ id: c.id, klantId, naam: "Jan", email: "geen-mailadres", telefoon: "", rol: "" }))).toMatchObject({ ok: false });
    expect((await db.query.contactpersonen.findFirst({ where: eq(S.contactpersonen.id, c.id) }))!.email).toBe("jan@klant.nl");
    expect(await updateContactpersoon(null, fd({ id: c.id, klantId, naam: "Jan", email: "jan.nieuw@klant.nl", telefoon: "", rol: "" }))).toMatchObject({ ok: true });
    expect(await addContactpersoon(null, fd({ klantId, naam: "Piet", email: "piet(at)klant", telefoon: "", rol: "" }))).toMatchObject({ ok: false });
    const klant = (await db.query.klanten.findFirst({ where: eq(S.klanten.id, klantId) }))!;
    const r = await updateKlant(null, fd({ id: klantId, naam: klant.naam, soort: klant.soort, aliassen: "", kvk: "", factuurEmail: "geen-mailadres", factuurEisen: "", portal: "", notities: "" }));
    expect(r).toMatchObject({ ok: false });
  });

  it("einddatum vóór startdatum wordt geweigerd bij goedkeuren en bij een planning", async () => {
    const [mail] = await db.insert(S.emailsIn).values({ graphMessageId: "val-1", verwerkstatus: "te_beoordelen" }).returning();
    const contract = {
      bestaandContractId: null,
      nummer: "VAL-1",
      titel: null,
      soort: "overig" as const,
      parentContractId: null,
      startdatum: "2026-06-01",
      einddatum: "2026-01-31",
      einddatumType: "vast" as const,
      opzegtermijnDagen: null,
      opzegtermijnToelichting: null,
      verlengingAfspraak: null,
      intermediair: null,
      eindklant: null,
      indexatie: "onbekend" as const,
      indexatieMoment: null,
      indexatieToelichting: null,
      betalingstermijnDagen: null,
      facturatieFrequentie: null,
      factuurEisen: null,
      getekendOp: null,
      samenvatting: null,
      pdfBijlageId: null,
    };
    await expect(
      approveExtraction(
        { emailId: mail.id, contract, klant: { id: klantId, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null }, project: { naam: null, code: null, locatie: null }, contactpersonen: [], contractTarieven: [], personen: [] },
        "00000000-0000-4000-8000-000000000000",
      ),
    ).rejects.toThrow(/einddatum/i);

    const i = await inzet({ startdatum: "2024-01-01", einddatumType: "ntb" });
    const [p] = await db.insert(S.emailsIn).values({ graphMessageId: "val-2", verwerkstatus: "te_beoordelen" }).returning();
    const r = await applyPlanning({ emailId: p.id, klantId, contactpersoon: null, regels: [{ naam: "x", inzetId: i.id, nieuweEinddatum: "2023-06-30", toepassen: true }] }, null);
    expect(r.bijgewerkt).toEqual([]);
    expect(r.overgeslagen.join(" ")).toMatch(/vóór de startdatum/);
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, i.id) }))!.einddatum).toBeNull();
  });
});

describe("blok 5: Excel opnieuw importeren beschermt (B-071, B-084)", () => {
  it("leest '€ 1.234,50' en '95,-' en meldt een niet-bestaande datum", () => {
    expect(parseTarief("€ 1.234,50")).toBe(1234.5);
    expect(parseTarief("95,-")).toBe(95);
    expect(parseTarief("€95,50")).toBe(95.5);
    const d = parseExcelDate("31-02-2026");
    expect(d.iso).toBeNull();
    expect(d.warning).toMatch(/31-02-2026/);
    expect(parseExcelDate("1-13-2026").iso).toBeNull();
  });

  it("een ongeldige datum in één rij slaat die rij over in plaats van de hele import terug te draaien", async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["Medewerker", "Start", "Eind", "D", "Contract", "Tarief", "", "Klant", "Project"],
      ["Goede Rij", "01-02-2026", "31-12-2026", null, null, 90, null, "Excel Klant", "Project A"],
      ["Foute Rij", "31-02-2026", "31-12-2026", null, null, 91, null, "Excel Klant", "Project A"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Contractoverzicht");
    const parsed = parseFactureerOverzicht(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer, { today: "2026-03-01" });
    expect(parsed.inzetten.map((r) => r.medewerker)).toEqual(["Goede Rij"]);
    expect(parsed.waarschuwingen.join(" ")).toMatch(/Rij 3.*overgeslagen/);
    await importFactureerOverzicht(db, parsed, { today: "2026-03-01" });
    expect(await db.query.medewerkers.findFirst({ where: eq(S.medewerkers.naam, "Goede Rij") })).toBeTruthy();
  });

  it("overschrijft geen handmatig gewijzigde inzet en wist geen opmerking of vinkje op een facturatieregel", async () => {
    const rij = {
      rij: 2,
      medewerker: "Excel Persoon",
      startdatum: "2026-01-05",
      einddatum: "2029-12-31",
      einddatumType: "vast" as const,
      notitieD: null,
      contractnummer: null,
      tarief: 84.25,
      tariefNotitie: null,
      klant: "Excel Klant",
      klantNotitie: null,
      project: "Project B",
      contactpersoon: null,
      leidinggevende: null,
      email: null,
      actiehouder: null,
      status: "actief" as const,
      opmerking: null,
      inzetOmvang: null,
      acties: [],
      indexatieGemaild: false,
      opzegtermijnDagen: null,
      waarschuwingen: [],
    };
    const parsed = {
      jaar: 2026,
      inzetten: [rij],
      periodes: [{ nummer: 1, startdatum: "2026-01-01", einddatum: "2026-01-28", weekVan: 1, weekTot: 4, regels: [{ medewerker: "Excel Persoon", urenBon: null, urenExcel: null, waar: "Portal", opmerking: null, extra: null }] }],
      waarschuwingen: [],
    };
    await importFactureerOverzicht(db, parsed, { today: "2026-02-01" });
    const m = (await db.query.medewerkers.findFirst({ where: eq(S.medewerkers.naam, "Excel Persoon") }))!;
    const i = (await db.query.inzetten.findFirst({ where: eq(S.inzetten.medewerkerId, m.id) }))!;
    // Daarna met de hand (of via een goedgekeurde mail) gewijzigd.
    await db.insert(S.tarieven).values({ inzetId: i.id, bedrag: "199.00", geldigVanaf: "2026-06-01", reden: "handmatig", bron: "Gewijzigd door Justin" });
    await db.update(S.inzetten).set({ tarief: "199.00", tariefGeldigVanaf: "2026-06-01", status: "beeindigd", einddatum: "2026-08-31", notities: "Handmatige notitie" }).where(eq(S.inzetten.id, i.id));
    const regel = (await db.query.facturatieRegels.findFirst({ where: eq(S.facturatieRegels.inzetId, i.id) }))!;
    await db.update(S.facturatieRegels).set({ opmerking: "Factuur 2026-118 verstuurd", gefactureerd: true }).where(eq(S.facturatieRegels.id, regel.id));

    await importFactureerOverzicht(db, parsed, { today: "2026-09-01" });
    const na = (await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, i.id) }))!;
    expect(na).toMatchObject({ tarief: "199.00", tariefGeldigVanaf: "2026-06-01", status: "beeindigd", einddatum: "2026-08-31", notities: "Handmatige notitie" });
    expect((await db.query.facturatieRegels.findFirst({ where: eq(S.facturatieRegels.id, regel.id) }))!).toMatchObject({ opmerking: "Factuur 2026-118 verstuurd", gefactureerd: true });
  });
});
