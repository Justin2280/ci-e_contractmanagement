import { beforeAll, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

/**
 * Tijdlijn van de looptijd van een inzet (eerste periode, verlenging 1, verlenging 2). `inzetten.einddatum` zegt alleen
 * wat er nu geldt; elke wijziging van de looptijd komt als regel in `inzet_periodes` (`legLooptijdVast`) en
 * `tijdlijnVan` maakt daar de zichtbare tijdlijn van. Bijgehouden vanaf de invoering: een inzet die er al was begint
 * met de looptijd zoals hij toen was.
 */
const VANDAAG = "2026-12-03";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com", naam: "Justin" }) }));
vi.mock("@/lib/format", async (orig) => ({ ...(await orig<typeof import("@/lib/format")>()), todayIso: () => VANDAAG }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { tijdlijnVan, legLooptijdVast } = await import("@/lib/inzetten/looptijd");
const { besluitEindeInzet } = await import("@/lib/inzetten/einde");
const A = await import("@/app/(app)/inzetten/actions");
const { approveExtraction, zetMedewerkerUitDienst, herstelMedewerkerInDienst } = await import("@/lib/review/approve");
const { applyInzetafspraak } = await import("@/lib/review/apply-inzetafspraak");
const { applyPlanning } = await import("@/lib/review/apply-planning");
const { importFactureerOverzicht } = await import("@/lib/excel/import");
const { getInzet } = await import("@/lib/queries/inzetten");
import type { PeriodeRegel } from "@/lib/inzetten/looptijd";

let klantId: string;
let contractId: string;
let userId: string;
let nr = 0;

async function bestaandeInzet(velden: Partial<typeof S.inzetten.$inferInsert> = {}) {
  const [m] = await db.insert(S.medewerkers).values({ naam: `Persoon ${++nr}`, naamGenormaliseerd: `persoon ${nr}` }).returning();
  const [i] = await db
    .insert(S.inzetten)
    .values({ medewerkerId: m.id, klantId, contractId, startdatum: "2025-09-29", einddatum: "2026-12-31", einddatumType: "vast", status: "actief", ...velden })
    .returning();
  return { id: i.id, medewerkerId: m.id, naam: m.naam };
}
const regels = async (inzetId: string) =>
  (await db.query.inzetPeriodes.findMany({ where: eq(S.inzetPeriodes.inzetId, inzetId), orderBy: [asc(S.inzetPeriodes.volgnr)] })).map((r) => [r.soort, r.einddatumType, r.einddatum, r.beeindigd]);
/** De tijdlijn zoals de inzetpagina hem toont: [titel, periode, loopt nu]. */
async function tijdlijn(inzetId: string, today = VANDAAG) {
  const inzet = (await getInzet(inzetId))!;
  return tijdlijnVan(
    inzet.periodes.map((r) => ({ ...r, door: r.user?.naam ?? null })),
    inzet,
    today,
  );
}
const kort = (items: Awaited<ReturnType<typeof tijdlijn>>) => items.map((i) => `${i.titel}: ${i.periode}${i.looptNu ? " [loopt nu]" : ""}`);
const mail = async () => (await db.insert(S.emailsIn).values({ graphMessageId: `mail-${++nr}`, verwerkstatus: "te_beoordelen" }).returning())[0];
function fd(v: Record<string, string>) {
  const f = new FormData();
  for (const [k, w] of Object.entries(v)) f.set(k, w);
  return f;
}
const formulier = (id: string, v: Record<string, string>) =>
  A.updateInzet(null, fd({ id, startdatum: "2025-09-29", einddatum: "", einddatumType: "vast", functie: "Constructeur", inzetOmvang: "", actiehouderUserId: "", contactpersoonId: "", leidinggevende: "", contractnummerTekst: "", notities: "", tariefOpslag: "", tariefOpslagToelichting: "", ...v }));

beforeAll(async () => {
  await runMigrations(db);
  await saveSettings({ tevredenheidActief: false });
  userId = (await db.insert(S.users).values({ email: "test@ci-engineers.com", naam: "Justin" }).returning())[0].id;
  klantId = (await db.insert(S.klanten).values({ naam: "Looptijd Klant", naamGenormaliseerd: "looptijd klant" }).returning())[0].id;
  contractId = (await db.insert(S.contracten).values({ nummer: "NOVK-007", soort: "overeenkomst_van_opdracht", klantId, einddatumType: "einde_opdracht" }).returning())[0].id;
});

describe("rekenregels van de tijdlijn (zonder database)", () => {
  const inzet = { startdatum: "2025-09-29", einddatum: "2027-06-30", einddatumType: "vast", status: "actief" };
  const r = (volgnr: number, soort: string, einddatum: string | null, extra: Partial<PeriodeRegel> = {}): PeriodeRegel => ({
    volgnr,
    soort,
    einddatum,
    einddatumType: einddatum ? "vast" : "einde_opdracht",
    beeindigd: false,
    contractnummer: "NOVK-007",
    bron: "Einde of verlenging vastgelegd",
    emailId: null,
    createdAt: new Date("2026-03-12T10:00:00Z"),
    door: "Justin",
    ...extra,
  });

  it("eerste periode, verlenging 1 en verlenging 2 sluiten op elkaar aan; 'loopt nu' staat bij de periode waar vandaag in valt", () => {
    const t = tijdlijnVan([r(1, "start", "2026-03-31"), r(2, "wijziging", "2026-12-31"), r(3, "wijziging", "2027-06-30")], inzet, VANDAAG);
    expect(t.map((i) => [i.titel, i.periode, i.looptNu])).toEqual([
      ["Eerste periode", "29-09-2025 t/m 31-03-2026", false],
      ["Verlenging 1", "01-04-2026 t/m 31-12-2026", true],
      ["Verlenging 2", "01-01-2027 t/m 30-06-2027", false],
    ]);
    expect(tijdlijnVan([r(1, "start", "2026-03-31"), r(2, "wijziging", "2026-12-31"), r(3, "wijziging", "2027-06-30")], inzet, "2027-01-01").map((i) => i.looptNu)).toEqual([false, false, true]);
    expect(t[1].vastgelegd).toMatchObject({ door: "Justin", bron: "Einde of verlenging vastgelegd" });
    expect(t[1].contractnummer).toBe("NOVK-007");
  });

  it("zonder regels: de huidige looptijd als 'Looptijd tot nu toe', zonder 'vastgelegd op'", () => {
    const t = tijdlijnVan([], { ...inzet, einddatum: "2026-12-31" }, VANDAAG);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ titel: "Looptijd tot nu toe", periode: "29-09-2025 t/m 31-12-2026", looptNu: true, vastgelegd: null });
  });

  it("een inzet die er al was: na een verlenging heet de oude looptijd 'Huidige periode' zolang hij loopt, daarna 'Eerdere periode'", () => {
    const rijen = [r(1, "stand", "2026-12-31"), r(2, "wijziging", "2027-06-30")];
    const t = tijdlijnVan(rijen, inzet, VANDAAG);
    expect(t.map((i) => [i.titel, i.periode, i.looptNu])).toEqual([
      ["Huidige periode", "29-09-2025 t/m 31-12-2026", true],
      ["Verlenging 1", "01-01-2027 t/m 30-06-2027", false],
    ]);
    expect(tijdlijnVan(rijen, inzet, "2027-02-01").map((i) => [i.titel, i.looptNu])).toEqual([
      ["Eerdere periode", false],
      ["Verlenging 1", true],
    ]);
    expect(t[0].vastgelegd).toBeNull();
  });

  it("inkorten, verlengen zonder vaste einddatum, een einddatum vastleggen en beëindigen", () => {
    const t = tijdlijnVan(
      [
        r(1, "start", "2026-12-31"),
        r(2, "wijziging", "2026-11-30"),
        r(3, "wijziging", null),
        r(4, "wijziging", "2027-03-31"),
        r(5, "wijziging", "2027-02-28", { beeindigd: true }),
      ],
      { ...inzet, einddatum: "2027-02-28", status: "beeindigd" },
      VANDAAG,
    );
    expect(t.map((i) => `${i.titel}: ${i.periode}`)).toEqual([
      "Eerste periode: 29-09-2025 t/m 31-12-2026",
      "Ingekort: tot 30-11-2026 (was 31-12-2026)",
      "Verlenging 1: vanaf 01-12-2026, tot einde opdracht",
      "Einddatum vastgelegd: t/m 31-03-2027",
      "Beëindigd: per 28-02-2027 (liep tot 31-03-2027)",
    ]);
    // Het einde is besloten maar ligt nog in de toekomst: de inzet loopt nog. Het teken staat bij de periode zelf
    // (verlenging 1), niet bij "Einddatum vastgelegd" of "Beëindigd".
    expect(t.map((i) => i.looptNu)).toEqual([false, false, true, false, false]);
  });

  it("na een inkorting: 'loopt nu' staat bij de periode, niet bij 'Ingekort'; de nummering van verlengingen loopt door", () => {
    const rijen = [r(1, "start", "2026-12-31"), r(2, "wijziging", "2027-06-30"), r(3, "wijziging", "2027-03-31"), r(4, "wijziging", "2027-12-31")];
    const op = (dag: string) => tijdlijnVan(rijen, { ...inzet, einddatum: "2027-12-31" }, dag).map((i) => `${i.titel}${i.looptNu ? " [loopt nu]" : ""}`);
    expect(op("2027-02-01")).toEqual(["Eerste periode", "Verlenging 1 [loopt nu]", "Ingekort", "Verlenging 2"]);
    expect(op("2027-05-01")).toEqual(["Eerste periode", "Verlenging 1", "Ingekort", "Verlenging 2 [loopt nu]"]);
  });

  it("beëindigd en voorbij: niets loopt nu", () => {
    const t = tijdlijnVan([r(1, "start", "2026-06-30"), r(2, "wijziging", "2026-06-30", { beeindigd: true })], { ...inzet, einddatum: "2026-06-30", status: "beeindigd" }, VANDAAG);
    expect(t.map((i) => `${i.titel}: ${i.periode}`)).toEqual(["Eerste periode: 29-09-2025 t/m 30-06-2026", "Beëindigd: per 30-06-2026"]);
    expect(t.some((i) => i.looptNu)).toBe(false);
  });
});

describe("elke wijziging van de looptijd komt in de tijdlijn", () => {
  it("twee keer verlengen via 'Einde of verlenging vastleggen': de oude looptijd blijft staan, daarna verlenging 1 en 2", async () => {
    const i = await bestaandeInzet();
    expect(kort(await tijdlijn(i.id))).toEqual(["Looptijd tot nu toe: 29-09-2025 t/m 31-12-2026 [loopt nu]"]);
    expect(await regels(i.id)).toEqual([]);
    await besluitEindeInzet({ inzetId: i.id, besluit: "verlengen", datum: "2027-06-30", mail: "geen" }, userId, db);
    await besluitEindeInzet({ inzetId: i.id, besluit: "verlengen", datum: "2027-12-31", mail: "geen" }, userId, db);
    expect(await regels(i.id)).toEqual([
      ["stand", "vast", "2026-12-31", false],
      ["wijziging", "vast", "2027-06-30", false],
      ["wijziging", "vast", "2027-12-31", false],
    ]);
    const t = await tijdlijn(i.id);
    expect(kort(t)).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Verlenging 1: 01-01-2027 t/m 30-06-2027", "Verlenging 2: 01-07-2027 t/m 31-12-2027"]);
    expect(t[1]).toMatchObject({ contractnummer: "NOVK-007", vastgelegd: { door: "Justin", bron: "Einde of verlenging vastgelegd", emailId: null } });
  });

  it("'loopt nu' volgt de datum: na de jaarwisseling loopt verlenging 1", async () => {
    const i = await bestaandeInzet();
    await besluitEindeInzet({ inzetId: i.id, besluit: "verlengen", datum: "2027-06-30", mail: "geen" }, userId, db);
    expect(kort(await tijdlijn(i.id, "2027-01-15"))).toEqual(["Eerdere periode: 29-09-2025 t/m 31-12-2026", "Verlenging 1: 01-01-2027 t/m 30-06-2027 [loopt nu]"]);
  });

  it("beëindigen per de einddatum en per een andere datum", async () => {
    const a = await bestaandeInzet();
    await besluitEindeInzet({ inzetId: a.id, besluit: "beeindigen_einddatum", mail: "geen" }, userId, db);
    expect(kort(await tijdlijn(a.id))).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Beëindigd: per 31-12-2026"]);
    const b = await bestaandeInzet();
    await besluitEindeInzet({ inzetId: b.id, besluit: "beeindigen_andere_datum", datum: "2026-12-15", mail: "geen" }, userId, db);
    expect(kort(await tijdlijn(b.id))).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Beëindigd: per 15-12-2026 (liep tot 31-12-2026)"]);
  });

  it("een einddatum vóór de startdatum wordt geweigerd bij verlengen en bij beëindigen per andere datum; er komt geen regel", async () => {
    const i = await bestaandeInzet();
    await expect(besluitEindeInzet({ inzetId: i.id, besluit: "verlengen", datum: "2025-01-01", mail: "geen" }, userId, db)).rejects.toThrow(/vóór de startdatum/);
    await expect(besluitEindeInzet({ inzetId: i.id, besluit: "beeindigen_andere_datum", datum: "2025-09-28", mail: "geen" }, userId, db)).rejects.toThrow(/vóór de startdatum/);
    expect(await regels(i.id)).toEqual([]);
    expect((await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, i.id) }))!).toMatchObject({ einddatum: "2026-12-31", status: "actief" });
  });

  it("het inzetformulier: een andere einddatum komt erbij, opslaan zonder wijziging van de looptijd niet", async () => {
    const i = await bestaandeInzet();
    expect(await formulier(i.id, { einddatum: "2026-12-31", functie: "Modelleur" })).toMatchObject({ ok: true });
    expect(await regels(i.id)).toEqual([["stand", "vast", "2026-12-31", false]]);
    expect(await formulier(i.id, { einddatum: "2027-03-31" })).toMatchObject({ ok: true });
    expect(await formulier(i.id, { einddatum: "2027-03-31", functie: "Constructeur" })).toMatchObject({ ok: true });
    expect(await regels(i.id)).toEqual([
      ["stand", "vast", "2026-12-31", false],
      ["wijziging", "vast", "2027-03-31", false],
    ]);
    const t = await tijdlijn(i.id);
    expect(t[1]).toMatchObject({ titel: "Verlenging 1", periode: "01-01-2027 t/m 31-03-2027", vastgelegd: { bron: "Inzetformulier" } });
    // Naar "tot einde opdracht": verlengd zonder vaste einddatum.
    await formulier(i.id, { einddatum: "", einddatumType: "einde_opdracht" });
    expect(kort(await tijdlijn(i.id)).at(-1)).toBe("Verlenging 2: vanaf 01-04-2027, tot einde opdracht");
  });

  it("een nieuwe inzet begint met 'Eerste periode'; een verlenging daarna is verlenging 1", async () => {
    const r = await A.createInzet(null, fd({ medewerker: "Nieuw Persoon", klantId, startdatum: "2026-12-07", tarief: "95,50", einddatumType: "vast", einddatum: "2027-06-30" })).catch((e) => String(e));
    const id = String(r).match(/NEXT_REDIRECT \/inzetten\/(\S+)/)![1];
    expect(await regels(id)).toEqual([["start", "vast", "2027-06-30", false]]);
    await besluitEindeInzet({ inzetId: id, besluit: "verlengen", datum: "2027-12-31", mail: "geen" }, userId, db);
    const t = await tijdlijn(id, "2027-01-10");
    expect(kort(t)).toEqual(["Eerste periode: 07-12-2026 t/m 30-06-2027 [loopt nu]", "Verlenging 1: 01-07-2027 t/m 31-12-2027"]);
    expect(t[0].vastgelegd).toMatchObject({ bron: "Nieuwe inzet" });
  });

  it("goedkeuren van een mail met een latere einddatum: verlenging met de mail als bron", async () => {
    const i = await bestaandeInzet();
    const m = await mail();
    await approveExtraction(
      {
        emailId: m.id,
        contract: {
          bestaandContractId: contractId,
          nummer: "NOVK-007",
          titel: null,
          soort: "overeenkomst_van_opdracht",
          parentContractId: null,
          startdatum: null,
          einddatum: null,
          einddatumType: "einde_opdracht",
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
        },
        klant: { id: klantId, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null },
        project: { naam: null, code: null, locatie: null },
        contactpersonen: [],
        contractTarieven: [],
        inzetTarieven: [],
        personen: [
          { naam: i.naam, medewerkerId: i.medewerkerId, bestaandeInzetId: i.id, functie: "Constructeur", tarief: null, tariefGeldigVanaf: null, startdatum: null, einddatum: "2027-06-30", einddatumType: "vast", inzetOmvang: null, actiehouderUserId: null, overslaan: false },
        ],
      },
      userId,
      { today: VANDAAG },
    );
    const t = await tijdlijn(i.id);
    expect(kort(t)).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Verlenging 1: 01-01-2027 t/m 30-06-2027"]);
    expect(t[1].vastgelegd).toMatchObject({ bron: "E-mail", emailId: m.id, door: "Justin" });
  });

  it("een inzetafspraak per mail: nieuwe inzet is 'Eerste periode', een bestaande inzet krijgt de wijziging", async () => {
    const afspraak = async (persoon: { medewerkerId: string | null; bestaandeInzetId: string | null; naam: string; einddatum: string }) => {
      const m = await db.insert(S.emailsIn).values({ graphMessageId: `afspraak-${++nr}`, classificatie: "inzetafspraak", verwerkstatus: "te_beoordelen" }).returning();
      const r = await applyInzetafspraak(
        {
          emailId: m[0].id,
          klantId,
          nieuweKlantNaam: null,
          project: { naam: null, code: null, locatie: null },
          contactpersoon: null,
          contractVolgtTekst: null,
          verwachtContractSoort: "inhuur",
          actiehouderUserId: userId,
          personen: [
            { naam: persoon.naam, medewerkerId: persoon.medewerkerId, bestaandeInzetId: persoon.bestaandeInzetId, functie: "Modelleur", startdatum: "2025-09-29", startdatumVoorlopig: false, einddatum: persoon.einddatum, einddatumType: "vast", inzetOmvang: null, tarief: null, opslag: null, opslagToelichting: null, overslaan: false },
          ],
        },
        userId,
        db,
        { today: VANDAAG },
      );
      return { inzetId: r.inzetIds[0], emailId: m[0].id };
    };
    const nieuw = await afspraak({ medewerkerId: null, bestaandeInzetId: null, naam: "Afspraak Nieuw", einddatum: "2027-03-31" });
    expect(await regels(nieuw.inzetId)).toEqual([["start", "vast", "2027-03-31", false]]);
    const i = await bestaandeInzet();
    const later = await afspraak({ medewerkerId: i.medewerkerId, bestaandeInzetId: i.id, naam: i.naam, einddatum: "2027-09-30" });
    const t = await tijdlijn(i.id);
    expect(kort(t).at(-1)).toBe("Verlenging 1: 01-01-2027 t/m 30-09-2027");
    expect(t.at(-1)!.vastgelegd).toMatchObject({ bron: "E-mail (afspraak)", emailId: later.emailId });
  });

  it("een planning per mail: nieuwe einddatum, en een verlenging zonder datum", async () => {
    const a = await bestaandeInzet();
    const b = await bestaandeInzet();
    const m = await mail();
    await applyPlanning(
      {
        emailId: m.id,
        klantId,
        contactpersoon: null,
        regels: [
          { naam: a.naam, inzetId: a.id, nieuweEinddatum: "2027-03-28", toepassen: true },
          { naam: b.naam, inzetId: b.id, nieuweEinddatum: null, toepassen: true, verlengingZonderDatum: true, eindIndicatie: "medio 2027" },
        ],
      },
      userId,
      db,
    );
    const ta = await tijdlijn(a.id);
    expect(kort(ta).at(-1)).toBe("Verlenging 1: 01-01-2027 t/m 28-03-2027");
    expect(ta.at(-1)!.vastgelegd).toMatchObject({ bron: "E-mail (planning)", emailId: m.id });
    expect(kort(await tijdlijn(b.id)).at(-1)).toBe("Verlenging 1: vanaf 01-01-2027, einddatum nog niet bekend");
  });

  it("uit dienst melden kort de looptijd in en beëindigt; weer in dienst zet hem terug", async () => {
    const i = await bestaandeInzet();
    await db.transaction((tx) => zetMedewerkerUitDienst(tx, i.medewerkerId, "2026-12-10", { userId }));
    expect(kort(await tijdlijn(i.id))).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Beëindigd: per 10-12-2026 (liep tot 31-12-2026)"]);
    expect((await tijdlijn(i.id))[1].vastgelegd).toMatchObject({ bron: "Medewerker uit dienst" });
    await db.transaction((tx) => herstelMedewerkerInDienst(tx, i.medewerkerId));
    expect(await regels(i.id)).toEqual([
      ["stand", "vast", "2026-12-31", false],
      ["wijziging", "vast", "2026-12-10", true],
      ["wijziging", "vast", "2026-12-31", false],
    ]);
    expect(kort(await tijdlijn(i.id))).toEqual(["Huidige periode: 29-09-2025 t/m 31-12-2026 [loopt nu]", "Beëindigd: per 10-12-2026 (liep tot 31-12-2026)", "Weer voortgezet: t/m 31-12-2026"]);
  });

  it("Excel-import: een nieuwe inzet begint met 'Eerste periode'; opnieuw importeren zonder wijziging voegt niets toe", async () => {
    const rij = {
      rij: 2,
      medewerker: "Import Looptijd",
      startdatum: "2026-01-05",
      einddatum: "2026-12-31",
      einddatumType: "vast" as const,
      notitieD: null,
      contractnummer: null,
      tarief: null,
      tariefNotitie: null,
      klant: "Excel Klant",
      klantNotitie: null,
      project: "Project T",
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
    const bestand = (r: typeof rij) => ({ jaar: 2026, inzetten: [r], periodes: [], waarschuwingen: [] });
    await importFactureerOverzicht(db, bestand(rij), { today: VANDAAG });
    const m = (await db.query.medewerkers.findFirst({ where: eq(S.medewerkers.naam, "Import Looptijd") }))!;
    const id = (await db.query.inzetten.findFirst({ where: eq(S.inzetten.medewerkerId, m.id) }))!.id;
    expect(await regels(id)).toEqual([["start", "vast", "2026-12-31", false]]);
    await importFactureerOverzicht(db, bestand(rij), { today: VANDAAG });
    expect(await regels(id)).toEqual([["start", "vast", "2026-12-31", false]]);
    await importFactureerOverzicht(db, bestand({ ...rij, einddatum: "2027-06-30" }), { today: VANDAAG });
    expect(kort(await tijdlijn(id))).toEqual(["Eerste periode: 05-01-2026 t/m 31-12-2026 [loopt nu]", "Verlenging 1: 01-01-2027 t/m 30-06-2027"]);
  });

  it("de inzet verwijderen ruimt de regels op; een onbekende inzet doet niets", async () => {
    const i = await bestaandeInzet();
    await besluitEindeInzet({ inzetId: i.id, besluit: "verlengen", datum: "2027-06-30", mail: "geen" }, userId, db);
    await db.delete(S.inzetten).where(eq(S.inzetten.id, i.id));
    expect(await regels(i.id)).toEqual([]);
    expect(await db.transaction((tx) => legLooptijdVast(tx, "00000000-0000-4000-8000-000000000000", null, { bron: "test" }))).toBe(false);
  });
});
