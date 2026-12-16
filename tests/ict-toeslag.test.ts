import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

/**
 * ICT-toeslag (Van Hattum en Blankevoort). De brief "tarieven 2027" noemt per functie een tarief zonder en een tarief
 * inclusief ICT-toeslag. De standaard is het tarief INCLUSIEF toeslag: een inzet heeft één tarief, en alleen als bij de
 * inzet is vastgelegd dat de toeslag niet geldt (geen apparatuur) is dat het kale tarief.
 */
const VANDAAG = "2026-12-16";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com", naam: "Justin" }) }));
vi.mock("@/lib/format", async (orig) => ({ ...(await orig<typeof import("@/lib/format")>()), todayIso: () => VANDAAG }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { ContractExtractionSchema, ContractExtractionWireSchema, ExtractedTariefWireSchema, fromWire } = await import("@/lib/llm/schemas");
const { buildReviewProposal, kiesTarief } = await import("@/lib/review/proposal");
const { approveExtraction } = await import("@/lib/review/approve");
const { VerlagingNietBevestigd } = await import("@/lib/review/verlaging");
const { tariefVoorInzet, toeslagNaam, toeslagUitTabel, voegToeslagregelsSamen } = await import("@/lib/inzetten/toeslag");
const { toeslagVanInzet } = await import("@/lib/inzetten/toeslag-db");
const A = await import("@/app/(app)/inzetten/actions");
import type { ApprovePayload } from "@/lib/review/approve";
import { vinkNaBedrag } from "@/lib/review/tarief-vink";
import type { ReviewProposal } from "@/lib/review/proposal";

const fixture = (naam: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", naam), "utf8"));
const brief2027 = fixture("extraction-vhb-tarieven-2027.json");
const brief2026 = fixture("extraction-vhb-tarieven-2026.json");

let userId: string;
let klantId: string;
let raamId: string;
let novkId: string;
let nr = 0;

async function inzet(naam: string, velden: Partial<typeof S.inzetten.$inferInsert>, historie: Array<[string, string, "initieel" | "indexatie"]> = []) {
  const [m] = await db.insert(S.medewerkers).values({ naam, naamGenormaliseerd: `${naam.toLowerCase()} ${++nr}` }).returning();
  const [i] = await db
    .insert(S.inzetten)
    .values({ medewerkerId: m.id, klantId, contractId: novkId, startdatum: "2026-11-02", einddatumType: "einde_opdracht", status: "actief", tariefGeldigVanaf: "2026-11-02", ...velden })
    .returning();
  for (const [bedrag, vanaf, reden] of historie) await db.insert(S.tarieven).values({ inzetId: i.id, bedrag, geldigVanaf: vanaf, reden, bron: "test" });
  return i.id;
}
const inzetNu = async (id: string) => (await db.query.inzetten.findFirst({ where: eq(S.inzetten.id, id) }))!;
const historie = async (id: string) =>
  (await db.query.tarieven.findMany({ where: eq(S.tarieven.inzetId, id), orderBy: [asc(S.tarieven.geldigVanaf), asc(S.tarieven.createdAt)] })).map((t) => [t.geldigVanaf, t.bedrag]);
const ctx = async () => ({ klanten: await db.query.klanten.findMany(), medewerkers: await db.query.medewerkers.findMany(), contracten: await db.query.contracten.findMany() });
async function mail(extractie: unknown) {
  const [row] = await db
    .insert(S.emailsIn)
    .values({ graphMessageId: `vhb-${++nr}`, onderwerp: "VHB-RAM-2022-005, tarieven 2027", vanEmail: "nhage@vhbinfra.nl", classificatie: "verlenging_of_tarievenbrief", verwerkstatus: "te_beoordelen", extractieJson: extractie })
    .returning();
  return (await db.query.emailsIn.findFirst({ where: eq(S.emailsIn.id, row.id) }))!;
}
const voorstelVan = (p: ReviewProposal, inzetId: string) => p.inzetTariefVoorstellen.find((v) => v.inzetId === inzetId)!;

/** De goedkeuring zoals het beoordelingsscherm hem verstuurt: per inzet het voorgestelde tarief, met of zonder toeslag. */
function payload(emailId: string, p: ReviewProposal, kies: (inzetId: string) => { toepassen: boolean; verlagingAkkoord?: boolean; zonderToeslag?: boolean }): ApprovePayload {
  const e = p.extractie;
  return {
    emailId,
    contract: {
      bestaandContractId: p.bestaandContractId,
      nummer: e.contractnummer!,
      contractnummerAlternatieven: e.contractnummerAlternatieven,
      titel: e.titel,
      soort: p.soortVoorstel,
      parentContractId: p.parentContractId,
      parentContractnummerTekst: p.parentContractnummer,
      startdatum: e.startdatum,
      einddatum: e.einddatum,
      einddatumType: e.einddatumType,
      opzegtermijnDagen: null,
      opzegtermijnToelichting: null,
      verlengingAfspraak: e.verlengingAfspraak,
      intermediair: null,
      eindklant: null,
      indexatie: e.indexatie.soort,
      indexatieMoment: e.indexatie.moment,
      indexatieToelichting: e.indexatie.toelichting,
      betalingstermijnDagen: null,
      facturatieFrequentie: null,
      factuurEisen: null,
      getekendOp: e.getekendOp,
      samenvatting: e.samenvatting,
      pdfBijlageId: null,
    },
    klant: { id: p.klantId, nieuweNaam: null, aliasToevoegen: null, kvk: null, factuurEmail: null },
    project: { naam: null, code: null, locatie: null },
    contactpersonen: [],
    contractTarieven: e.tarieven.map((t) => ({ functie: t.functie, bedrag: t.bedrag, bedragInclToeslag: t.bedragInclToeslag, toeslagToelichting: t.toeslagToelichting, geldigVanaf: t.geldigVanaf })),
    inzetTarieven: p.inzetTariefVoorstellen.map((v) => {
      const k = kies(v.inzetId);
      const zonder = k.zonderToeslag ?? v.zonderToeslag;
      const t = v.tariefIndex !== null ? tariefVoorInzet(e.tarieven[v.tariefIndex], { zonderToeslag: zonder, opslag: v.opslag }) : null;
      return {
        inzetId: v.inzetId,
        bedrag: t?.bedrag ?? v.huidigTarief ?? 0,
        geldigVanaf: "2027-01-01",
        functie: v.tariefIndex !== null ? e.tarieven[v.tariefIndex].functie : v.functie,
        toepassen: k.toepassen && v.tariefIndex !== null,
        verlagingAkkoord: k.verlagingAkkoord,
        zonderToeslag: zonder,
        ...(t ? { opslag: t.toeslag, opslagToelichting: t.toeslag > 0 ? "ICT" : null } : {}),
      };
    }),
    personen: [],
  };
}

beforeAll(async () => {
  await runMigrations(db);
  userId = (await db.insert(S.users).values({ email: "test@ci-engineers.com", naam: "Justin" }).returning())[0].id;
  klantId = (await db.insert(S.klanten).values({ naam: "Van Hattum en Blankevoort B.V.", naamGenormaliseerd: "van hattum en blankevoort" }).returning())[0].id;
  raamId = (await db.insert(S.contracten).values({ nummer: "VHB-RAM-2022-005", soort: "raamovereenkomst", klantId, einddatum: "2026-12-31", einddatumType: "vast", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01" }).returning())[0].id;
  novkId = (await db.insert(S.contracten).values({ nummer: "VHB-RAM-2022-005 NOVK-007", soort: "nadere_overeenkomst", klantId, parentContractId: raamId, einddatumType: "einde_opdracht" }).returning())[0].id;
});

describe("rekenregel: één tarief, standaard inclusief toeslag", () => {
  const modelleur = { bedrag: 95.5, bedragInclToeslag: 99.1 };

  it("inclusief toeslag, tenzij de toeslag voor de inzet niet geldt", () => {
    expect(tariefVoorInzet(modelleur, { zonderToeslag: false, opslag: null })).toEqual({ bedrag: 99.1, toeslag: 3.6, bron: "tabel" });
    expect(tariefVoorInzet(modelleur, { zonderToeslag: true, opslag: 3.6 })).toEqual({ bedrag: 95.5, toeslag: 0, bron: "geen" });
    expect(toeslagUitTabel(modelleur)).toBe(3.6);
  });

  it("zonder kaal tarief is er geen toeslag te bepalen: het hele bedrag is dan niet 'de toeslag'", () => {
    expect(toeslagUitTabel({ bedrag: 0, bedragInclToeslag: 99.1 })).toBe(0);
    expect(tariefVoorInzet({ bedrag: 0, bedragInclToeslag: 99.1 }, { zonderToeslag: false, opslag: null })).toEqual({ bedrag: 0, toeslag: 0, bron: "geen" });
  });

  it("vinkje 'toepassen' na een wijziging in de tabel of van 'zonder toeslag': een verlaging vinkt de regel uit", () => {
    const aan = { toepassen: true, autoUit: false, huidigTarief: 95.1 };
    // Het bedrag zakt onder het huidige tarief: uitgevinkt, zodat de beoordelaar het zelf moet aanvinken.
    expect(vinkNaBedrag(aan, 93.6)).toEqual({ toepassen: false, autoUit: true });
    // De tabel wordt hersteld: de regel die vanzelf was uitgevinkt gaat weer aan.
    expect(vinkNaBedrag({ ...aan, toepassen: false, autoUit: true }, 99.1)).toEqual({ toepassen: true, autoUit: false });
    // Een regel die de beoordelaar zelf uitvinkte blijft uit, ook als het bedrag stijgt.
    expect(vinkNaBedrag({ ...aan, toepassen: false }, 99.1)).toEqual({ toepassen: false, autoUit: false });
    // Geen huidig tarief bekend: er is geen verlaging.
    expect(vinkNaBedrag({ toepassen: true, autoUit: false, huidigTarief: null }, 10)).toEqual({ toepassen: true, autoUit: false });
  });

  it("de tabel noemt geen toeslag maar op de inzet staat een opslag: die komt erbij (toeslag erbij, tenzij anders vermeld)", () => {
    expect(tariefVoorInzet({ bedrag: 95.5 }, { zonderToeslag: false, opslag: 3.6 })).toEqual({ bedrag: 99.1, toeslag: 3.6, bron: "inzet" });
    expect(tariefVoorInzet({ bedrag: 95.5 }, { zonderToeslag: false, opslag: null })).toEqual({ bedrag: 95.5, toeslag: 0, bron: "geen" });
    expect(tariefVoorInzet({ bedrag: 95.5 }, { zonderToeslag: true, opslag: 3.6 }).bedrag).toBe(95.5);
  });

  it("naam van de toeslag", () => {
    expect(toeslagNaam("ICT")).toBe("ICT-toeslag");
    expect(toeslagNaam("ICT-opslag")).toBe("ICT-toeslag");
    expect(toeslagNaam(null)).toBe("toeslag");
  });

  it("'dichtstbijzijnde tarief' vergelijkt met het tarief inclusief toeslag", () => {
    const tabel = brief2027.tarieven as Array<{ functie: string | null; bedrag: number; bedragInclToeslag: number | null }>;
    const incl = (t: (typeof tabel)[number]) => tariefVoorInzet(t, { zonderToeslag: false, opslag: null }).bedrag;
    // € 113,00 zonder functie: inclusief toeslag is de BIM Coördinator (€ 114,60) het dichtst; kaal zou het de Constructeur (€ 119,00) zijn.
    expect(tabel[kiesTarief({ functie: null, tarief: 113 }, tabel, incl)!].functie).toBe("BIM Coördinator");
    expect(tabel[kiesTarief({ functie: null, tarief: 113 }, tabel)!].functie).toBe("Constructeur");
  });
});

describe("uitlezen van het document", () => {
  it("een tabel met twee kolommen geeft per functie het kale tarief en het tarief inclusief toeslag", () => {
    const e = ContractExtractionSchema.parse(brief2027);
    expect(e.tarieven.map((t) => [t.functie, t.bedrag, t.bedragInclToeslag, t.toeslagToelichting])).toEqual([
      ["Modelleur", 95.5, 99.1, "ICT"],
      ["BIM Coördinator", 111, 114.6, "ICT"],
      ["Constructeur", 119, 122.6, "ICT"],
      ["Hoofdconstructeur", 135.5, 139.1, "ICT"],
      ["Ontwerpleider", 135.5, 139.1, "ICT"],
    ]);
  });

  it("een eerder uitgelezen document zonder die velden blijft leesbaar: één bedrag, geen toeslag", () => {
    const e = ContractExtractionSchema.parse(brief2026);
    expect(e.tarieven.every((t) => t.bedragInclToeslag === null && t.toeslagToelichting === null)).toBe(true);
    expect(ExtractedTariefWireSchema.parse({ functie: "Modelleur", bedrag: 95.5, geldigVanaf: null, toelichting: null })).toMatchObject({ bedragInclToeslag: null });
  });
});

describe("tarievenbrief in de Inbox: het voorstel per inzet is inclusief toeslag", () => {
  let frans: string;
  let walter: string;
  let zonder: string;
  let geenFunctie: string;
  let hoger: string;

  beforeAll(async () => {
    frans = await inzet("Frans Modelleur", { functie: "Modelleur", tarief: "95.10", tariefOpslag: "3.60", tariefOpslagToelichting: "ICT-opslag" }, [["95.10", "2026-11-02", "initieel"]]);
    walter = await inzet("Walter Constructeur", { functie: "Constructeur", tarief: "118.10" }, [["118.10", "2026-11-02", "initieel"]]);
    zonder = await inzet("Zonder Apparatuur", { functie: "BIM Coördinator", tarief: "106.50", zonderToeslag: true }, [["106.50", "2026-11-02", "initieel"]]);
    geenFunctie = await inzet("Geen Functie", { functie: null, tarief: "113.00" }, [["113.00", "2026-11-02", "initieel"]]);
    hoger = await inzet("Hoger Tarief", { functie: "Modelleur", tarief: "105.00" }, [["105.00", "2026-11-02", "initieel"]]);
  });

  it("stelt het tarief inclusief ICT-toeslag voor; alleen de inzet 'zonder toeslag' krijgt het kale tarief", async () => {
    const p = await buildReviewProposal(await mail(brief2027), await ctx());
    expect(p.parseFout).toBeNull();
    expect(p.bestaandContractId).toBe(raamId);
    expect(voorstelVan(p, frans)).toMatchObject({ huidigTarief: 95.1, nieuwTarief: 99.1, zonderToeslag: false, opslag: 3.6 });
    expect(voorstelVan(p, walter)).toMatchObject({ nieuwTarief: 122.6, zonderToeslag: false });
    expect(voorstelVan(p, zonder)).toMatchObject({ nieuwTarief: 111, zonderToeslag: true });
    // Zonder functie: gekozen op het tarief inclusief toeslag.
    expect(voorstelVan(p, geenFunctie).nieuwTarief).toBe(114.6);
  });

  it("een tabel zonder toeslag: de opslag van de inzet komt erbij, een inzet zonder opslag krijgt het tabeltarief", async () => {
    const kaal = { ...brief2027, tarieven: brief2027.tarieven.map((t: Record<string, unknown>) => ({ ...t, bedragInclToeslag: null, toeslagToelichting: null })) };
    const p = await buildReviewProposal(await mail(kaal), await ctx());
    expect(voorstelVan(p, frans).nieuwTarief).toBe(99.1);
    expect(voorstelVan(p, walter).nieuwTarief).toBe(119);
    expect(voorstelVan(p, zonder).nieuwTarief).toBe(111);
  });

  it("een lager tarief dan het huidige wordt nog steeds geweigerd zonder akkoord", async () => {
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    expect(voorstelVan(p, hoger).nieuwTarief).toBe(99.1);
    const fout = await approveExtraction(payload(m.id, p, () => ({ toepassen: true })), userId, { today: "2027-01-05" }).catch((e) => e);
    expect(fout).toBeInstanceOf(VerlagingNietBevestigd);
    expect((await inzetNu(frans)).tarief).toBe("95.10");
  });

  it("goedkeuren weigert een tabelregel met alleen het tarief inclusief toeslag, en een onmogelijk hoog bedrag", async () => {
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    const basis = payload(m.id, p, () => ({ toepassen: false }));
    const zonderKaal = { ...basis, contractTarieven: basis.contractTarieven.map((t, i) => (i === 0 ? { ...t, bedrag: 0 } : t)) };
    const fout = await approveExtraction(zonderKaal, userId, { today: VANDAAG }).catch((e) => e);
    expect(fout).toBeInstanceOf(Error);
    expect(fout.message).toMatch(/Modelleur.*tarief zonder toeslag/);
    const teHoog = { ...basis, contractTarieven: basis.contractTarieven.map((t, i) => (i === 0 ? { ...t, bedragInclToeslag: 99999999 } : t)) };
    const fout2 = await approveExtraction(teHoog, userId, { today: VANDAAG }).catch((e) => e);
    expect(fout2.message).toMatch(/Modelleur.*kan niet kloppen/);
  });

  it("goedkeuren: contracttarieven met beide bedragen, de inzetten krijgen het gekozen tarief, en vlag en opslag op de inzet kloppen", async () => {
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    // Walter blijkt zonder apparatuur te werken: in de regel aangevinkt. De inzet met het hogere tarief wordt niet toegepast.
    await approveExtraction(
      payload(m.id, p, (id) => (id === hoger ? { toepassen: false } : id === walter ? { toepassen: true, zonderToeslag: true } : { toepassen: true })),
      userId,
      { today: "2027-01-05" },
    );
    const tabel = (await db.query.tarieven.findMany({ where: eq(S.tarieven.contractId, raamId) })).filter((t) => t.geldigVanaf === "2027-01-01");
    expect(tabel.map((t) => [t.functie, t.bedrag, t.bedragInclToeslag, t.toeslagToelichting]).sort()).toEqual(
      [
        ["Modelleur", "95.50", "99.10", "ICT"],
        ["BIM Coördinator", "111.00", "114.60", "ICT"],
        ["Constructeur", "119.00", "122.60", "ICT"],
        ["Hoofdconstructeur", "135.50", "139.10", "ICT"],
        ["Ontwerpleider", "135.50", "139.10", "ICT"],
      ].sort(),
    );
    expect(await inzetNu(frans)).toMatchObject({ tarief: "99.10", tariefGeldigVanaf: "2027-01-01", zonderToeslag: false, tariefOpslag: "3.60" });
    expect(await inzetNu(walter)).toMatchObject({ tarief: "119.00", zonderToeslag: true, tariefOpslag: null });
    expect(await inzetNu(zonder)).toMatchObject({ tarief: "111.00", zonderToeslag: true, tariefOpslag: null });
    expect(await inzetNu(geenFunctie)).toMatchObject({ tarief: "114.60", zonderToeslag: false, tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" });
    expect(await inzetNu(hoger)).toMatchObject({ tarief: "105.00", zonderToeslag: false });
    expect(await historie(frans)).toEqual([
      ["2026-11-02", "95.10"],
      ["2027-01-01", "99.10"],
    ]);
  });
});

describe("inzetpagina: vinkje 'Zonder ICT-toeslag (geen apparatuur)'", () => {
  it("aan: het tarief gaat per de gekozen datum met de toeslag omlaag, het geplande tarief gaat mee; uit: het komt er weer bij", async () => {
    // Het raamcontract heeft na de test hierboven de tabel 2027 met het tarief inclusief toeslag.
    const id = await inzet("Vinkje Modelleur", { functie: "Modelleur", tarief: "95.10", tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" }, [
      ["95.10", "2026-11-02", "initieel"],
      ["99.10", "2027-01-01", "indexatie"],
    ]);
    expect(await toeslagVanInzet(db, id)).toMatchObject({ zonder: false, bedrag: 3.6, naam: "ICT-toeslag" });

    const r = await A.zetToeslag({ inzetId: id, zonder: true, per: VANDAAG });
    expect(r.ok).toBe(true);
    expect(r.message.replace(/ /g, " ")).toContain("Het tarief is € 91,50 per uur vanaf 16-12-2026 (was € 95,10)");
    expect(r.message.replace(/ /g, " ")).toContain("Het tarief per 01-01-2027 is meegegaan naar € 95,50");
    expect(await inzetNu(id)).toMatchObject({ tarief: "91.50", tariefGeldigVanaf: VANDAAG, zonderToeslag: true, tariefOpslag: null });
    expect(await historie(id)).toEqual([
      ["2026-11-02", "95.10"],
      [VANDAAG, "91.50"],
      ["2027-01-01", "95.50"],
    ]);
    // De opslag staat niet meer op de inzet; de toeslag is nog bekend uit de tabel van het raamcontract.
    expect(await toeslagVanInzet(db, id)).toMatchObject({ zonder: true, bedrag: 3.6 });
    expect((await A.zetToeslag({ inzetId: id, zonder: true, per: VANDAAG })).message).toContain("stond al zo");

    // Een datum in de toekomst kan niet: de inzet zou dan 'met toeslag' heten terwijl het tarief nog het kale is.
    const later = await A.zetToeslag({ inzetId: id, zonder: false, per: "2026-12-20" });
    expect(later.ok).toBe(false);
    expect(later.message).toMatch(/vandaag of een eerdere datum/);
    expect(await inzetNu(id)).toMatchObject({ tarief: "91.50", zonderToeslag: true });

    expect((await A.zetToeslag({ inzetId: id, zonder: false, per: VANDAAG })).ok).toBe(true);
    expect(await inzetNu(id)).toMatchObject({ tarief: "95.10", zonderToeslag: false, tariefOpslag: "3.60" });
    expect(await historie(id)).toEqual([
      ["2026-11-02", "95.10"],
      [VANDAAG, "95.10"],
      ["2027-01-01", "99.10"],
    ]);
    const log = await db.query.auditLog.findMany({ where: eq(S.auditLog.entiteitId, id) });
    expect(log.filter((l) => l.actie === "tarief.toeslag")).toHaveLength(2);
  });

  it("is de toeslag niet te bepalen, dan gebeurt er niets en zegt de melding waarom; een onzindatum wordt geweigerd", async () => {
    const [m] = await db.insert(S.medewerkers).values({ naam: "Zonder Contract", naamGenormaliseerd: `zonder contract ${++nr}` }).returning();
    const [i] = await db.insert(S.inzetten).values({ medewerkerId: m.id, klantId, startdatum: "2026-01-05", einddatumType: "einde_opdracht", status: "actief", tarief: "100.00", tariefGeldigVanaf: "2026-01-05" }).returning();
    expect(await toeslagVanInzet(db, i.id)).toMatchObject({ zonder: false, bedrag: null });
    const r = await A.zetToeslag({ inzetId: i.id, zonder: true, per: VANDAAG });
    expect(r.ok).toBe(false);
    expect(r.message).toContain("niet bekend");
    expect(await inzetNu(i.id)).toMatchObject({ tarief: "100.00", zonderToeslag: false });
    expect((await A.zetToeslag({ inzetId: i.id, zonder: true, per: "2026-02-30" })).message).toMatch(/geldige datum/);
  });
});

describe("twee regels per functie (kaal en inclusief) worden één regel", () => {
  /** De lezing zoals de oude versie hem op 16 december in productie neerzette: tien regels, per functie twee bedragen. */
  const dubbel = () => {
    const paren: Array<[string, number, number]> = [
      ["Modelleur", 95.5, 99.1],
      ["BIM Coördinator", 111, 114.6],
      ["Constructeur", 119, 122.6],
      ["Hoofdconstructeur", 135.5, 139.1],
      ["Ontwerpleider", 135.5, 139.1],
    ];
    return paren.flatMap(([functie, kaal, incl]) => [kaal, incl].map((bedrag) => ({ functie, bedrag, bedragInclToeslag: null, toeslagToelichting: null, geldigVanaf: "2027-01-01", toelichting: null })));
  };
  const kort = (rijen: Array<{ functie: string | null; bedrag: number; bedragInclToeslag?: number | null; toeslagToelichting?: string | null }>) => rijen.map((t) => [t.functie, t.bedrag, t.bedragInclToeslag ?? null, t.toeslagToelichting ?? null]);

  it("tien regels worden vijf: het laagste bedrag is kaal, het hoogste inclusief toeslag", () => {
    expect(kort(voegToeslagregelsSamen(dubbel()))).toEqual([
      ["Modelleur", 95.5, 99.1, "ICT"],
      ["BIM Coördinator", 111, 114.6, "ICT"],
      ["Constructeur", 119, 122.6, "ICT"],
      ["Hoofdconstructeur", 135.5, 139.1, "ICT"],
      ["Ontwerpleider", 135.5, 139.1, "ICT"],
    ]);
  });

  it("ook als de tweede regel 'incl. hard- en software' of 'incl. ICT' in de naam heeft, en bij één paar met zo'n naam", () => {
    const rijen = [
      { functie: "Modelleur", bedrag: 95.5, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur incl. hard- en software", bedrag: 99.1, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur (incl. ICT)", bedrag: 122.6, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 119, geldigVanaf: "2027-01-01" },
    ];
    expect(kort(voegToeslagregelsSamen(rijen))).toEqual([
      ["Modelleur", 95.5, 99.1, "ICT"],
      ["Constructeur", 119, 122.6, "ICT"],
    ]);
    expect(kort(voegToeslagregelsSamen(rijen.slice(0, 2)))).toEqual([["Modelleur", 95.5, 99.1, "ICT"]]);
  });

  it("bij twijfel blijft de tabel zoals hij is", () => {
    const zelfde = (rijen: Array<{ functie: string | null; bedrag: number; geldigVanaf: string | null; bedragInclToeslag?: number | null }>) => expect(voegToeslagregelsSamen(rijen)).toEqual(rijen);
    // Eén paar zonder aanwijzing in de naam: kan ook een echte dubbele functie zijn.
    zelfde([
      { functie: "Modelleur", bedrag: 95.5, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 99.1, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 119, geldigVanaf: "2027-01-01" },
    ]);
    // De verschillen zijn niet gelijk.
    zelfde([
      { functie: "Modelleur", bedrag: 95.5, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 99.1, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 119, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 130, geldigVanaf: "2027-01-01" },
    ]);
    // Drie regels voor één functie.
    zelfde([...dubbel(), { functie: "Modelleur", bedrag: 101, geldigVanaf: "2027-01-01" }]);
    // Twee ingangsdata: dat is een tariefverloop, geen toeslag.
    zelfde([
      { functie: "Modelleur", bedrag: 95.5, geldigVanaf: "2026-01-01" },
      { functie: "Modelleur", bedrag: 99.1, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 119, geldigVanaf: "2026-01-01" },
      { functie: "Constructeur", bedrag: 122.6, geldigVanaf: "2027-01-01" },
    ]);
    // De tabel noemt de toeslag al zoals het hoort.
    zelfde(ContractExtractionSchema.parse(brief2027).tarieven);
    // Twee functies met elk twee niveaus en toevallig hetzelfde verschil: geen toeslag (hertest 16-12, punt 4).
    zelfde([
      { functie: "Constructeur", bedrag: 110, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 120, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 90, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 100, geldigVanaf: "2027-01-01" },
    ]);
    // Drie paren, maar het verschil is te groot voor een toeslag (meer dan een tiende van het tarief).
    zelfde([
      { functie: "Constructeur", bedrag: 110, geldigVanaf: "2027-01-01" },
      { functie: "Constructeur", bedrag: 125, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 90, geldigVanaf: "2027-01-01" },
      { functie: "Modelleur", bedrag: 105, geldigVanaf: "2027-01-01" },
      { functie: "Tekenaar", bedrag: 70, geldigVanaf: "2027-01-01" },
      { functie: "Tekenaar", bedrag: 85, geldigVanaf: "2027-01-01" },
    ]);
    // "met ICT-ervaring" is een andere functie, geen toeslag.
    zelfde([
      { functie: "Specialist", bedrag: 90, geldigVanaf: "2027-01-01" },
      { functie: "Specialist met ICT-ervaring", bedrag: 95, geldigVanaf: "2027-01-01" },
    ]);
  });

  it("drie paren met hetzelfde kleine verschil zijn genoeg, ook zonder aanwijzing in de naam", () => {
    expect(kort(voegToeslagregelsSamen(dubbel().slice(0, 6)))).toHaveLength(3);
    expect(kort(voegToeslagregelsSamen([{ functie: "Tekenaar", bedrag: 70, geldigVanaf: null }, { functie: "Tekenaar incl. ICT-toeslag", bedrag: 73.6, geldigVanaf: null }]))).toEqual([["Tekenaar", 70, 73.6, "ICT"]]);
  });

  it("het taalmodel geeft tien regels terug: na omzetten zijn het er vijf", () => {
    const wire = { ...(brief2027 as Record<string, unknown>), tarieven: dubbel().map((t) => ({ ...t, toeslagToelichting: "", toelichting: "" })) };
    const e = fromWire(ContractExtractionWireSchema.parse(wire));
    expect(e.tarieven).toHaveLength(5);
    expect(e.tarieven[0]).toMatchObject({ functie: "Modelleur", bedrag: 95.5, bedragInclToeslag: 99.1, toeslagToelichting: "ICT" });
  });

  it("een al opgeslagen lezing met tien regels geeft in het beoordelingsscherm vijf regels en het voorstel inclusief toeslag", async () => {
    const kaal = await inzet("Kaal Modelleur", { functie: "Modelleur", tarief: "91.50" }, [["91.50", "2026-11-02", "initieel"]]);
    const m = await mail({ ...(brief2027 as Record<string, unknown>), tarieven: dubbel() });
    const p = await buildReviewProposal(m, await ctx());
    expect(p.extractie.tarieven).toHaveLength(5);
    expect(p.extractie.tarieven[2]).toMatchObject({ functie: "Constructeur", bedrag: 119, bedragInclToeslag: 122.6 });
    expect(voorstelVan(p, kaal)).toMatchObject({ huidigTarief: 91.5, nieuwTarief: 99.1 });
  });
});

describe("het huidige tarief stond zonder toeslag in het systeem: bij goedkeuren ook dat tarief verbeteren", () => {
  it("de regel die nu geldt gaat met de toeslag omhoog, daarna komt het tarief 2027 erbij; inzetten zonder toeslag of met een opslag doen niet mee", async () => {
    const kaal = await inzet("Huidig Kaal", { functie: "Modelleur", tarief: "91.50" }, [["91.50", "2026-11-02", "initieel"]]);
    const zonderApparatuur = await inzet("Huidig Zonder", { functie: "Modelleur", tarief: "91.50", zonderToeslag: true }, [["91.50", "2026-11-02", "initieel"]]);
    const alIncl = await inzet("Huidig Incl", { functie: "Modelleur", tarief: "95.10", tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" }, [["95.10", "2026-11-02", "initieel"]]);
    const mee = new Set([kaal, zonderApparatuur, alIncl]);
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    const basis = payload(m.id, p, (id) => ({ toepassen: mee.has(id) }));
    const metCorrectie = { ...basis, inzetTarieven: basis.inzetTarieven!.map((t) => (mee.has(t.inzetId) ? { ...t, huidigToeslag: 3.6 } : t)) };
    const r = await approveExtraction(metCorrectie, userId, { today: VANDAAG });

    expect(await historie(kaal)).toEqual([
      ["2026-11-02", "95.10"],
      ["2027-01-01", "99.10"],
    ]);
    expect(await inzetNu(kaal)).toMatchObject({ tarief: "95.10", tariefGeldigVanaf: "2026-11-02", zonderToeslag: false, tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" });
    expect(r.tariefMeldingen.join(" | ").replace(/\s/g, " ")).toContain("Huidig Kaal: het huidige tarief is verbeterd naar € 95,10 (was € 91,50, vanaf 2026-11-02)");
    // Zonder apparatuur: het kale tarief blijft, en 2027 is het kale tarief.
    expect(await historie(zonderApparatuur)).toEqual([
      ["2026-11-02", "91.50"],
      ["2027-01-01", "95.50"],
    ]);
    // Had al een opslag: het huidige tarief is al inclusief en blijft staan.
    expect(await historie(alIncl)).toEqual([
      ["2026-11-02", "95.10"],
      ["2027-01-01", "99.10"],
    ]);
    const log = await db.query.auditLog.findMany({ where: eq(S.auditLog.actie, "extractie.goedgekeurd") });
    expect(JSON.stringify(log[log.length - 1].details)).toContain(`"huidigVerbeterd"`);
  });

  it("de opslag op de inzet is het bedrag dat bij het huidige tarief is opgeteld, ook als de tabel een andere of geen toeslag noemt; een tweede brief telt hem niet nog eens op", async () => {
    // Hertest 16-12, punt 1 en 2.
    const andere = await inzet("Huidig Andere", { functie: "Modelleur", tarief: "91.50" }, [["91.50", "2026-11-02", "initieel"]]);
    const geen = await inzet("Huidig Geen", { functie: "Modelleur", tarief: "91.50" }, [["91.50", "2026-11-02", "initieel"]]);
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    const basis = payload(m.id, p, (id) => ({ toepassen: id === andere || id === geen }));
    const stuur = {
      ...basis,
      inzetTarieven: basis.inzetTarieven!.map((t) =>
        t.inzetId === andere
          ? { ...t, bedrag: 100, opslag: 4, opslagToelichting: "ICT", huidigToeslag: 3.6 } // tabel: toeslag € 4,00 in 2027
          : t.inzetId === geen
            ? { ...t, bedrag: 95.5, opslag: 0, opslagToelichting: null, huidigToeslag: 3.6 } // tabel zonder kolom "incl."
            : t,
      ),
    };
    await approveExtraction(stuur, userId, { today: VANDAAG });
    expect(await inzetNu(andere)).toMatchObject({ tarief: "95.10", tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" });
    expect(await inzetNu(geen)).toMatchObject({ tarief: "95.10", tariefOpslag: "3.60", tariefOpslagToelichting: "ICT" });

    // Een tweede brief met dezelfde keuze: er staat al een opslag op de inzet, dus het huidige tarief blijft.
    const m2 = await mail(brief2027);
    const p2 = await buildReviewProposal(m2, await ctx());
    const basis2 = payload(m2.id, p2, (id) => ({ toepassen: id === geen, verlagingAkkoord: true }));
    await approveExtraction({ ...basis2, inzetTarieven: basis2.inzetTarieven!.map((t) => (t.inzetId === geen ? { ...t, huidigToeslag: 3.6 } : t)) }, userId, { today: VANDAAG });
    expect((await inzetNu(geen)).tarief).toBe("95.10");
    expect((await historie(geen))[0]).toEqual(["2026-11-02", "95.10"]);
  });

  it("een onmogelijke toeslag over het huidige tarief wordt geweigerd", async () => {
    const kaal = await inzet("Huidig Onzin", { functie: "Modelleur", tarief: "91.50" }, [["91.50", "2026-11-02", "initieel"]]);
    const m = await mail(brief2027);
    const p = await buildReviewProposal(m, await ctx());
    const basis = payload(m.id, p, (id) => ({ toepassen: id === kaal }));
    const fout = await approveExtraction({ ...basis, inzetTarieven: basis.inzetTarieven!.map((t) => (t.inzetId === kaal ? { ...t, huidigToeslag: 60 } : t)) }, userId, { today: VANDAAG }).catch((e) => e);
    expect(fout).toBeInstanceOf(Error);
    expect(fout.message).toMatch(/toeslag over het huidige tarief/);
    expect(await historie(kaal)).toEqual([["2026-11-02", "91.50"]]);
  });
});
