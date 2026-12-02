import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

/**
 * Testronde november 2026, blok 2: goedkeuren is veilig en eenmalig (B-066, B-068, B-078, B-080, B-114).
 */
process.env.DATABASE_URL = "pglite://memory";
delete process.env.ANTHROPIC_API_KEY;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined, notFound: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { approveExtraction } = await import("@/lib/review/approve");
const { applyPlanning } = await import("@/lib/review/apply-planning");
const { applyInzetafspraak } = await import("@/lib/review/apply-inzetafspraak");
const { applyIndexatie } = await import("@/lib/review/apply-indexatie");
const { terughalenMail } = await import("@/lib/review/mail-status");
const { reprocessEmail } = await import("@/app/(app)/inbox/actions");

type Payload = Parameters<typeof approveExtraction>[0];

let nr = 0;
async function mail(extra: Partial<typeof S.emailsIn.$inferInsert> = {}) {
  return (await db.insert(S.emailsIn).values({ graphMessageId: `eenmalig-${++nr}`, verwerkstatus: "te_beoordelen", extractieJson: { soort: "overig" }, ...extra }).returning())[0];
}

function contractPayload(emailId: string, contract: Partial<Payload["contract"]> = {}, rest: Partial<Payload> = {}): Payload {
  return {
    emailId,
    contract: {
      bestaandContractId: null,
      nummer: `N-${emailId.slice(0, 8)}`,
      titel: null,
      soort: "overeenkomst_van_opdracht",
      parentContractId: null,
      startdatum: "2026-01-01",
      einddatum: "2026-12-31",
      einddatumType: "vast",
      opzegtermijnDagen: null,
      opzegtermijnToelichting: null,
      verlengingAfspraak: null,
      intermediair: null,
      eindklant: null,
      indexatie: "onbekend",
      indexatieMoment: null,
      indexatieToelichting: null,
      betalingstermijnDagen: null,
      facturatieFrequentie: null,
      factuurEisen: null,
      getekendOp: null,
      samenvatting: null,
      pdfBijlageId: null,
      ...contract,
    },
    klant: { id: null, nieuweNaam: "Eenmalig BV", aliasToevoegen: null, kvk: null, factuurEmail: null },
    project: { naam: null, code: null, locatie: null },
    contactpersonen: [],
    contractTarieven: [],
    personen: [
      {
        naam: "Eenmalig Persoon",
        medewerkerId: null,
        bestaandeInzetId: null,
        functie: "Constructeur",
        tarief: 90,
        tariefGeldigVanaf: "2026-01-01",
        startdatum: "2026-01-01",
        einddatum: "2026-12-31",
        einddatumType: "vast",
        inzetOmvang: null,
        actiehouderUserId: null,
        overslaan: false,
      },
    ],
    ...rest,
  };
}

const telling = async () => ({
  contracten: (await db.query.contracten.findMany()).length,
  inzetten: (await db.query.inzetten.findMany()).length,
  tarieven: (await db.query.tarieven.findMany()).length,
});

let userId: string;

describe("blok 2: goedkeuren is veilig en eenmalig", () => {
  beforeAll(async () => {
    await runMigrations(db);
    userId = (await db.insert(S.users).values({ email: "test@ci-engineers.com", naam: "Test" }).returning())[0].id;
  });

  it("B-066: een mail twee keer goedkeuren geeft geen dubbel contract, inzet of tarief", async () => {
    const m = await mail();
    await approveExtraction(contractPayload(m.id), userId);
    const na1 = await telling();
    await expect(approveExtraction(contractPayload(m.id), userId)).rejects.toThrow(/al verwerkt/);
    expect(await telling()).toEqual(na1);
  });

  it("B-066: twee gelijktijdige goedkeuringen: één slaagt, de ander wordt geweigerd", async () => {
    const m = await mail();
    const voor = await telling();
    const r = await Promise.allSettled([approveExtraction(contractPayload(m.id), userId), approveExtraction(contractPayload(m.id), userId)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    const na = await telling();
    expect(na.contracten - voor.contracten).toBe(1);
    expect(na.inzetten - voor.inzetten).toBe(1);
  });

  it("B-066: planning, inzetafspraak en indexatiebon zijn ook maar één keer toe te passen", async () => {
    const p = await mail();
    await applyPlanning({ emailId: p.id, klantId: null, contactpersoon: null, regels: [] }, userId);
    await expect(applyPlanning({ emailId: p.id, klantId: null, contactpersoon: null, regels: [] }, userId)).rejects.toThrow(/al verwerkt/);

    const a = await mail();
    const afspraak = {
      emailId: a.id,
      klantId: null,
      nieuweKlantNaam: "Afspraak BV",
      project: { naam: null, code: null, locatie: null },
      contactpersoon: null,
      contractVolgtTekst: null,
      verwachtContractSoort: "overig" as const,
      actiehouderUserId: null,
      personen: [
        { naam: "Kees Bakker", medewerkerId: null, bestaandeInzetId: null, functie: null, startdatum: "2026-12-01", startdatumVoorlopig: false, einddatum: null, einddatumType: "ntb" as const, inzetOmvang: null, tarief: 80, opslag: null, opslagToelichting: null, overslaan: false },
      ],
    };
    await applyInzetafspraak(afspraak, userId);
    await expect(applyInzetafspraak(afspraak, userId)).rejects.toThrow(/al verwerkt/);
    const kees = (await db.query.inzetten.findMany({ with: { medewerker: true } })).filter((i) => i.medewerker.naam === "Kees Bakker");
    expect(kees).toHaveLength(1);

    const b = await mail();
    const bon = { emailId: b.id, klantId: null, percentage: 3, ingangsdatum: "2026-01-01", akkoordOp: null, periodeTmWeek: null, correcties: [], regels: [] };
    await applyIndexatie(bon, userId);
    await expect(applyIndexatie(bon, userId)).rejects.toThrow(/al verwerkt/);
  });

  it("B-114: een genegeerde mail is niet goed te keuren; na 'Terughalen' wel", async () => {
    const m = await mail({ verwerkstatus: "genegeerd" });
    await expect(approveExtraction(contractPayload(m.id), userId)).rejects.toThrow(/genegeerd/);
    expect(await terughalenMail(m.id)).toBe(true);
    expect((await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, m.id) }))!.verwerkstatus).toBe("te_beoordelen");
    await approveExtraction(contractPayload(m.id), userId);
  });

  it("B-066: 'Opnieuw verwerken' weigert een verwerkte mail en bewaart bij een mislukking het vorige voorstel", async () => {
    const m = await mail();
    await approveExtraction(contractPayload(m.id), userId);
    const fd = new FormData();
    fd.set("id", m.id);
    const r = await reprocessEmail(null, fd);
    expect(r).toMatchObject({ ok: false });
    expect(r!.message).toMatch(/al verwerkt; opnieuw laten lezen zou alles dubbel aanmaken/);
    expect((await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, m.id) }))!.verwerkstatus).toBe("verwerkt");

    // Geen taalmodel: de mail blijft "te beoordelen" met het vorige voorstel.
    const t = await mail({ extractieJson: { soort: "contract", bewaard: true } });
    const fd2 = new FormData();
    fd2.set("id", t.id);
    const r2 = await reprocessEmail(null, fd2);
    expect(r2).toMatchObject({ ok: false });
    const na = (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, t.id) }))!;
    expect(na.verwerkstatus).toBe("te_beoordelen");
    expect(na.extractieJson).toMatchObject({ bewaard: true });
  });

  it("B-068: een tarievenbrief op een bestaand contract overschrijft nummer, status en vaste gegevens niet", async () => {
    const [k] = await db.insert(S.klanten).values({ naam: "Van Hattum en Blankevoort", naamGenormaliseerd: "van hattum en blankevoort" }).returning();
    const [raam] = await db
      .insert(S.contracten)
      .values({
        nummer: "VHB-RAM-2022-005",
        nummerAlternatieven: ["InfraNL-RAM-2022-005"],
        soort: "raamovereenkomst",
        klantId: k.id,
        titel: "Raamovereenkomst inhuur",
        startdatum: "2022-03-01",
        einddatum: "2025-12-31",
        einddatumType: "vast",
        status: "beeindigd",
        indexatie: "jaarlijks_cbs",
        indexatieMoment: "07-01",
        opzegtermijnDagen: 30,
        betalingstermijnDagen: 60,
        factuurEisen: "PO-nummer 4500123 vermelden; via Coupa",
        samenvatting: "Raamovereenkomst",
        getekendOp: "2022-02-20",
      })
      .returning();
    const brief = await mail();
    await approveExtraction(
      contractPayload(
        brief.id,
        {
          bestaandContractId: raam.id,
          nummer: "InfraNL-RAM-2022-005",
          soort: "tarievenbrief",
          titel: "verlenging 2026 en tarieven 2026",
          startdatum: "2026-01-01",
          einddatum: "2026-12-31",
          getekendOp: "2026-02-17",
          samenvatting: "Tarievenbrief 2026",
          indexatie: "jaarlijks_cbs",
          indexatieMoment: "01-01",
          opzegtermijnDagen: 14,
          betalingstermijnDagen: 30,
          factuurEisen: "Facturen naar facturen@vhb.nl",
        },
        { klant: { id: k.id, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null }, personen: [] },
      ),
      userId,
    );
    const na = (await db.query.contracten.findFirst({ where: eq(S.contracten.id, raam.id) }))!;
    expect(na).toMatchObject({
      nummer: "VHB-RAM-2022-005",
      status: "beeindigd",
      titel: "Raamovereenkomst inhuur",
      startdatum: "2022-03-01",
      getekendOp: "2022-02-20",
      samenvatting: "Raamovereenkomst",
      indexatieMoment: "07-01",
      opzegtermijnDagen: 30,
      betalingstermijnDagen: 60,
      factuurEisen: "PO-nummer 4500123 vermelden; via Coupa",
      einddatum: "2026-12-31",
      soort: "raamovereenkomst",
    });
    expect(na.nummerAlternatieven).toContain("InfraNL-RAM-2022-005");
    expect(na.bronEmailId).toBeNull();

    // Expliciet aangepast veld wordt wel overgenomen; een ander nummer wordt een alternatief.
    const brief2 = await mail();
    await approveExtraction(
      contractPayload(
        brief2.id,
        { bestaandContractId: raam.id, nummer: "VHB-RAM-2022-005-V2", soort: "verlenging", titel: "Nieuwe titel", einddatum: "2027-06-30", overschrijven: ["titel"] },
        { klant: { id: k.id, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null }, personen: [] },
      ),
      userId,
    );
    const na2 = (await db.query.contracten.findFirst({ where: eq(S.contracten.id, raam.id) }))!;
    expect(na2).toMatchObject({ nummer: "VHB-RAM-2022-005", titel: "Nieuwe titel", einddatum: "2027-06-30", startdatum: "2022-03-01" });
    expect(na2.nummerAlternatieven).toEqual(["InfraNL-RAM-2022-005", "VHB-RAM-2022-005-V2"]);
  });

  it("B-068: een contractdocument vult de lege velden van een bestaand (Excel-)contract aan", async () => {
    const [leeg] = await db.insert(S.contracten).values({ nummer: "XL-1", soort: "overeenkomst_van_opdracht", indexatie: "onbekend" }).returning();
    const m = await mail();
    await approveExtraction(
      contractPayload(m.id, { bestaandContractId: leeg.id, nummer: "XL-1", titel: "Overeenkomst", opzegtermijnDagen: 30, indexatie: "jaarlijks_cbs", indexatieMoment: "01-01" }, { personen: [] }),
      userId,
    );
    const na = (await db.query.contracten.findFirst({ where: eq(S.contracten.id, leeg.id) }))!;
    expect(na).toMatchObject({ titel: "Overeenkomst", startdatum: "2026-01-01", einddatum: "2026-12-31", opzegtermijnDagen: 30, indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", bronEmailId: m.id });
  });

  it("B-080: goedkeuren dat een contract naar een andere klant verplaatst, neemt de inzetten mee zonder het contact van de oude klant", async () => {
    const [oud] = await db.insert(S.klanten).values({ naam: "Oude Klant", naamGenormaliseerd: "oude klant" }).returning();
    const [nieuw] = await db.insert(S.klanten).values({ naam: "Nieuwe Klant", naamGenormaliseerd: "nieuwe klant" }).returning();
    const [contact] = await db.insert(S.contactpersonen).values({ klantId: oud.id, naam: "Piet Oud", email: "piet@oud.nl" }).returning();
    const [c] = await db.insert(S.contracten).values({ nummer: "VERHUIS-1", soort: "overeenkomst_van_opdracht", klantId: oud.id }).returning();
    const [mw] = await db.insert(S.medewerkers).values({ naam: "Verhuis Medewerker", naamGenormaliseerd: "medewerker verhuis" }).returning();
    const [inzet] = await db.insert(S.inzetten).values({ medewerkerId: mw.id, klantId: oud.id, contractId: c.id, contactpersoonId: contact.id, status: "actief", einddatumType: "vast" }).returning();
    const m = await mail();
    await approveExtraction(
      contractPayload(m.id, { bestaandContractId: c.id, nummer: "VERHUIS-1" }, { klant: { id: nieuw.id, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null }, personen: [] }),
      userId,
    );
    const i = (await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, inzet.id) }))!;
    expect(i.klantId).toBe(nieuw.id);
    expect(i.contactpersoonId).toBeNull();
    expect((await db.query.contracten.findFirst({ where: eq(S.contracten.id, c.id) }))!.klantId).toBe(nieuw.id);
  });

  it("B-078: een indexatiebon over meerdere contracten wordt helemaal of helemaal niet toegepast", async () => {
    const [k] = await db.insert(S.klanten).values({ naam: "Atomair BV", naamGenormaliseerd: "atomair" }).returning();
    const [c1] = await db.insert(S.contracten).values({ nummer: "AT-1", soort: "overeenkomst_van_opdracht", klantId: k.id, indexatie: "jaarlijks_cbs" }).returning();
    const [c2] = await db.insert(S.contracten).values({ nummer: "AT-2", soort: "overeenkomst_van_opdracht", klantId: k.id, indexatie: "jaarlijks_cbs" }).returning();
    const [m1] = await db.insert(S.medewerkers).values({ naam: "Atoom Een", naamGenormaliseerd: "een atoom" }).returning();
    const [m2] = await db.insert(S.medewerkers).values({ naam: "Atoom Twee", naamGenormaliseerd: "twee atoom" }).returning();
    const [i1] = await db.insert(S.inzetten).values({ medewerkerId: m1.id, klantId: k.id, contractId: c1.id, status: "actief", einddatumType: "vast", tarief: "100.00", startdatum: "2025-01-01" }).returning();
    const [i2] = await db.insert(S.inzetten).values({ medewerkerId: m2.id, klantId: k.id, contractId: c2.id, status: "actief", einddatumType: "vast", tarief: "100.00", startdatum: "2025-01-01" }).returning();
    const b = await mail();
    // Het tweede bedrag past niet in de kolom: het tweede contract faalt.
    await expect(
      applyIndexatie(
        {
          emailId: b.id,
          klantId: k.id,
          percentage: 3,
          ingangsdatum: "2026-01-01",
          akkoordOp: null,
          periodeTmWeek: null,
          correcties: [],
          regels: [
            { naam: "Atoom Een", inzetId: i1.id, nieuwTarief: 103, toepassen: true },
            { naam: "Atoom Twee", inzetId: i2.id, nieuwTarief: 99999999, toepassen: true },
          ],
        },
        userId,
        db,
        { today: "2026-02-01" },
      ),
    ).rejects.toThrow();
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, i1.id) }))!.tarief).toBe("100.00");
    expect((await db.query.tarieven.findMany({ where: eq(S.tarieven.inzetId, i1.id) })).length).toBe(0);
    expect((await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, b.id) }))!.verwerkstatus).toBe("te_beoordelen");
  });
});
