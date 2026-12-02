import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createTestDb } from "./helpers/test-db";
import { contactpersonen, contracten, emailsIn, inzetten, klanten, medewerkers, projecten, users } from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { normalizePersonName } from "@/lib/normalize";

/**
 * Testronde november 2026, blok 1: de juiste medewerker en klant (B-065, B-070, B-077, B-079, B-112, B-119).
 * De database wordt doorgegeven via `globalThis.__contractDb`, zodat ook code die de standaard-`db` gebruikt
 * (`approveExtraction`, `buildReviewProposal`) op deze testdatabase werkt.
 */
const fixture = (naam: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", naam), "utf8"));
const gelregroen = fixture("extraction-gelregroen.json");

let db: Db;
let userId: string;
let approveExtraction: typeof import("@/lib/review/approve").approveExtraction;
let buildReviewProposal: typeof import("@/lib/review/proposal").buildReviewProposal;
let buildPlanningProposal: typeof import("@/lib/review/planning-proposal").buildPlanningProposal;
let buildIndexatieProposal: typeof import("@/lib/review/indexatie-proposal").buildIndexatieProposal;
let applyIndexatie: typeof import("@/lib/review/apply-indexatie").applyIndexatie;
let applyPlanning: typeof import("@/lib/review/apply-planning").applyPlanning;

async function ctx() {
  return {
    klanten: await db.query.klanten.findMany({ with: { contactpersonen: true } }),
    medewerkers: await db.query.medewerkers.findMany(),
    contracten: await db.query.contracten.findMany(),
  };
}

let mailNr = 0;
async function mail(extractieJson: unknown, extra: Partial<typeof emailsIn.$inferInsert> = {}) {
  const [m] = await db
    .insert(emailsIn)
    .values({ graphMessageId: `koppel-${++mailNr}`, verwerkstatus: "te_beoordelen", extractieJson, ...extra })
    .returning();
  return m;
}

/** Payload zoals het beoordeelscherm hem met de standaardwaarden verstuurt. */
function payloadUit(emailId: string, proposal: Awaited<ReturnType<typeof buildReviewProposal>>) {
  const e = proposal.extractie;
  return {
    emailId,
    contract: {
      bestaandContractId: proposal.bestaandContractId,
      nummer: e.contractnummer ?? "X",
      titel: e.titel,
      soort: proposal.soortVoorstel ?? e.soort,
      parentContractId: proposal.parentContractId,
      startdatum: e.startdatum,
      einddatum: e.einddatum,
      einddatumType: e.einddatumType,
      opzegtermijnDagen: null,
      opzegtermijnToelichting: null,
      verlengingAfspraak: null,
      intermediair: null,
      eindklant: null,
      indexatie: e.indexatie.soort,
      indexatieMoment: null,
      indexatieToelichting: null,
      betalingstermijnDagen: null,
      facturatieFrequentie: null,
      factuurEisen: null,
      getekendOp: null,
      samenvatting: null,
      pdfBijlageId: null,
    },
    klant: { id: proposal.klantId, nieuweNaam: e.opdrachtgever?.naam ?? null, aliasToevoegen: null, kvk: null, factuurEmail: null },
    project: { naam: e.project?.naam ?? null, code: null, locatie: null, id: proposal.projectVoorstel?.id ?? null },
    contactpersonen: [],
    contractTarieven: [],
    personen: proposal.personen.map((p) => ({
      naam: p.naam,
      medewerkerId: p.medewerkerId,
      bestaandeInzetId: p.bestaandeInzetId,
      functie: p.functie,
      tarief: p.tarief,
      tariefGeldigVanaf: p.tariefGeldigVanaf,
      startdatum: p.startdatum,
      einddatum: p.einddatum,
      einddatumType: p.einddatumType as "vast",
      inzetOmvang: null,
      actiehouderUserId: null,
      overslaan: false,
    })),
  };
}

describe("blok 1: de juiste medewerker en klant", () => {
  let gelre: string;
  let karin: string;
  let karinInzet: string;

  beforeAll(async () => {
    db = (await createTestDb()) as unknown as Db;
    globalThis.__contractDb = db;
    ({ approveExtraction } = await import("@/lib/review/approve"));
    ({ buildReviewProposal } = await import("@/lib/review/proposal"));
    ({ buildPlanningProposal } = await import("@/lib/review/planning-proposal"));
    ({ buildIndexatieProposal } = await import("@/lib/review/indexatie-proposal"));
    ({ applyIndexatie } = await import("@/lib/review/apply-indexatie"));
    ({ applyPlanning } = await import("@/lib/review/apply-planning"));
    userId = (await db.insert(users).values({ email: "test@ci-engineers.com", naam: "Test" }).returning())[0].id;
    gelre = (await db.insert(klanten).values({ naam: "GelreGroen", naamGenormaliseerd: "gelregroen" }).returning())[0].id;
    karin = (await db.insert(medewerkers).values({ naam: "Karin Terpstra", naamGenormaliseerd: "terpstra k" }).returning())[0].id;
    karinInzet = (
      await db
        .insert(inzetten)
        .values({ medewerkerId: karin, klantId: gelre, functie: "projectsecretaresse", tarief: "85.00", startdatum: "2025-01-01", einddatum: "2026-12-31", einddatumType: "vast", status: "actief" })
        .returning()
    )[0].id;
  });

  it("B-065: alleen dezelfde achternaam kiest geen medewerker en geen inzet; goedkeuren laat de inzet van Karin staan", async () => {
    const m = await mail(gelregroen);
    const proposal = await buildReviewProposal(m, await ctx());
    const p = proposal.personen[0];
    expect(p.naam).toBe("Walter Terpstra");
    expect(p.medewerkerId).toBeNull();
    expect(p.bestaandeInzetId).toBeNull();
    expect(p.medewerkerKeuzeNodig).toBe(true);
    expect(p.medewerkerWaarschuwing).toMatch(/Alleen de achternaam komt overeen/);
    expect(p.medewerkerKandidaten[0]).toMatchObject({ id: karin, score: 50 });

    // De beoordelaar kiest "Nieuwe medewerker": Walter wordt aangemaakt, Karins inzet blijft ongemoeid.
    await approveExtraction(payloadUit(m.id, proposal), userId);
    const karinNa = await db.query.inzetten.findFirst({ where: eq(inzetten.id, karinInzet) });
    expect(karinNa).toMatchObject({ functie: "projectsecretaresse", tarief: "85.00", startdatum: "2025-01-01", einddatum: "2026-12-31" });
    const namen = (await db.query.medewerkers.findMany()).map((x) => x.naam).sort();
    expect(namen).toEqual(["Karin Terpstra", "Walter Terpstra"]);
  });

  it("B-065: een inzet van een andere medewerker kan niet via de payload worden overschreven", async () => {
    const m = await mail({ ...gelregroen, contractnummer: "B065-2" });
    const proposal = await buildReviewProposal(m, await ctx());
    const payload = payloadUit(m.id, proposal);
    // Walter bestaat nu; iemand kiest toch Karins inzet erbij.
    payload.personen[0].medewerkerId = (await db.query.medewerkers.findFirst({ where: eq(medewerkers.naam, "Walter Terpstra") }))!.id;
    payload.personen[0].bestaandeInzetId = karinInzet;
    await expect(approveExtraction(payload, userId)).rejects.toThrow(/hoort bij Karin Terpstra/);
  });

  it("B-065: planning en indexatiebon kiezen bij alleen dezelfde achternaam niets voor", async () => {
    const planning = await mail({ ...fixture("planning-mobilis.json"), opdrachtgever: "GelreGroen", regels: [{ ...fixture("planning-mobilis.json").regels[0], naam: "Pieter Terpstra" }] });
    const pv = await buildPlanningProposal(planning, await ctx(), db);
    expect(pv.regels[0].medewerkerId).toBeNull();
    expect(pv.regels[0].inzetId).toBeNull();
    expect(pv.regels[0].waarschuwing).toMatch(/Alleen de achternaam/);

    const bon = await mail({ ...fixture("indexatie-mobilis-2025.json"), opdrachtgever: "GelreGroen", kvk: null, regels: [{ ...fixture("indexatie-mobilis-2025.json").regels[0], naam: "Pieter Terpstra" }] });
    const iv = await buildIndexatieProposal(bon, await ctx(), db);
    expect(iv.regels[0].medewerkerId).toBeNull();
    expect(iv.regels[0].inzetId).toBeNull();
  });

  it("B-070: 'Nieuwe medewerker: Johan de Vries' maakt echt een nieuwe medewerker naast Jan de Vries", async () => {
    // Bestaande rij met de oude genormaliseerde vorm ("vries jde") blijft gewoon staan.
    const jan = (await db.insert(medewerkers).values({ naam: "Jan de Vries", naamGenormaliseerd: "vries jde" }).returning())[0].id;
    const m = await mail({ ...gelregroen, contractnummer: "B070-1", personen: [{ ...gelregroen.personen[0], naam: "Johan de Vries" }] });
    const proposal = await buildReviewProposal(m, await ctx());
    expect(proposal.personen[0].medewerkerId).toBeNull(); // Jan is geen sterke treffer voor Johan
    const r = await approveExtraction(payloadUit(m.id, proposal), userId);
    const inzet = await db.query.inzetten.findFirst({ where: eq(inzetten.id, r.inzetIds[0]), with: { medewerker: true } });
    expect(inzet!.medewerker.naam).toBe("Johan de Vries");
    expect(inzet!.medewerkerId).not.toBe(jan);
    expect(inzet!.medewerker.naamGenormaliseerd).toBe(normalizePersonName("Johan de Vries"));
  });

  it("B-070: een nieuwe medewerker botst niet met een oude genormaliseerde waarde van iemand anders", async () => {
    // Oude vorm van "Walter Terpstra" was "terpstra w"; de nieuwe vorm van "W. Terpstra" is ook "terpstra w".
    await db.update(medewerkers).set({ naamGenormaliseerd: "terpstra w" }).where(eq(medewerkers.naam, "Walter Terpstra"));
    const m = await mail({ ...gelregroen, contractnummer: "B070-2", personen: [{ ...gelregroen.personen[0], naam: "W. Terpstra" }] });
    const proposal = await buildReviewProposal(m, await ctx());
    const payload = payloadUit(m.id, proposal);
    payload.personen[0].medewerkerId = null; // "Nieuwe medewerker"
    payload.personen[0].bestaandeInzetId = null;
    await approveExtraction(payload, userId);
    const terpstras = (await db.query.medewerkers.findMany()).filter((x) => x.naam.includes("Terpstra")).map((x) => x.naam).sort();
    expect(terpstras).toEqual(["Karin Terpstra", "W. Terpstra", "Walter Terpstra"]);
  });

  it("B-079: één gedeeld woord, een toevallige afkorting of een andere KvK is geen automatische klantkeuze", async () => {
    await db.insert(klanten).values([
      { naam: "BAM", naamGenormaliseerd: "bam" },
      { naam: "Gemeente Rotterdam", naamGenormaliseerd: "gemeente rotterdam" },
      { naam: "Strukton Civiel", naamGenormaliseerd: "strukton civiel", kvk: "12345678" },
    ]);
    for (const opdrachtgever of [
      { naam: "Brouwer Aannemers Maastricht", kvk: null, adres: null },
      { naam: "Gemeente Amsterdam", kvk: null, adres: null },
      { naam: "Strukton Rail", kvk: "87654321", adres: null },
    ]) {
      const m = await mail({ ...gelregroen, contractnummer: `B079-${opdrachtgever.naam}`, opdrachtgever, personen: [] });
      const proposal = await buildReviewProposal(m, await ctx());
      expect(proposal.klantId, opdrachtgever.naam).toBeNull();
      const bam = proposal.klantKandidaten.find((k) => k.label === "BAM");
      expect(bam, "afkorting telt niet zonder alias").toBeUndefined();
      if (opdrachtgever.naam === "Gemeente Amsterdam") expect(proposal.klantWaarschuwing).toMatch(/niet automatisch gekozen/);
    }
    // Wel automatisch: dezelfde distinctieve woorden ("GelreGroen Construction V.O.F." = "GelreGroen").
    const m = await mail({ ...gelregroen, contractnummer: "B079-ok", personen: [] });
    expect((await buildReviewProposal(m, await ctx())).klantId).toBe(gelre);
  });

  it("B-077: goedkeuren hergebruikt een project met een bijna-gelijke naam; 'nieuw project' maakt er wel een", async () => {
    const [via] = await db.insert(projecten).values({ klantId: gelre, naam: "ViA15 A12 Ressen Oudbroeken" }).returning();
    const m = await mail({ ...gelregroen, contractnummer: "B077-1", project: { naam: "A12/A15 Ressen – Oudbroeken (ViA15)", code: null, locatie: null }, personen: [] });
    const proposal = await buildReviewProposal(m, await ctx());
    // Andere woorden ("a15" extra) -> geen voorstel; tikfout-variant wel:
    const m2 = await mail({ ...gelregroen, contractnummer: "B077-2", project: { naam: "Via15 A12 Ressen Oudbroken", code: null, locatie: null }, personen: [] });
    const proposal2 = await buildReviewProposal(m2, await ctx());
    expect(proposal2.projectVoorstel?.id).toBe(via.id);
    const voor = (await db.query.projecten.findMany({ where: eq(projecten.klantId, gelre) })).length;
    // Ook zonder gekozen id hergebruikt goedkeuren het bijna-gelijke project.
    const payload2 = payloadUit(m2.id, proposal2);
    payload2.project.id = null;
    const r2 = await approveExtraction(payload2, userId);
    const c2 = await db.query.contracten.findFirst({ where: eq(contracten.id, r2.contractId) });
    expect(c2!.projectId).toBe(via.id);
    expect((await db.query.projecten.findMany({ where: eq(projecten.klantId, gelre) })).length).toBe(voor);
    // "Nieuw project" gekozen: dan komt er wel een nieuw project.
    const payload1 = { ...payloadUit(m.id, proposal), project: { naam: "A12/A15 Ressen – Oudbroeken (ViA15)", code: null, locatie: null, id: null, nieuw: true } };
    await approveExtraction(payload1, userId);
    expect((await db.query.projecten.findMany({ where: eq(projecten.klantId, gelre) })).length).toBe(voor + 1);
  });

  it("B-112: een indexatiebon raakt geen inzet bij een andere klant", async () => {
    const [nz] = await db.insert(klanten).values({ naam: "Bouwcombinatie Nieuw-Zuid", naamGenormaliseerd: "bouwcombinatie nieuw zuid", kvk: "84229764" }).returning();
    const [vhb] = await db.insert(klanten).values({ naam: "Van Hattum en Blankevoort", naamGenormaliseerd: "van hattum en blankevoort" }).returning();
    const [boris] = await db.insert(medewerkers).values({ naam: "Boris Prins", naamGenormaliseerd: "prins boris" }).returning();
    const [c] = await db.insert(contracten).values({ nummer: "VHB-1", soort: "overeenkomst_van_opdracht", klantId: vhb.id, einddatumType: "onbepaald", indexatie: "jaarlijks_cbs" }).returning();
    const [vhbInzet] = await db
      .insert(inzetten)
      .values({ medewerkerId: boris.id, klantId: vhb.id, contractId: c.id, startdatum: "2026-10-11", einddatumType: "onbepaald", status: "actief", tarief: "96.50" })
      .returning();
    const bon = await mail(fixture("indexatie-mobilis-2025.json"));
    const voorstel = await buildIndexatieProposal(bon, await ctx(), db);
    expect(voorstel.klantId).toBe(nz.id);
    const regel = voorstel.regels.find((r) => r.naam === "Boris Prins")!;
    expect(regel.inzetId).toBeNull();
    expect(regel.inzetten.map((i) => i.id)).not.toContain(vhbInzet.id);
    // Ook als de payload de VHB-inzet toch meestuurt, blijft die ongemoeid.
    const r = await applyIndexatie(
      {
        emailId: bon.id,
        klantId: nz.id,
        percentage: 3,
        ingangsdatum: "2025-01-01",
        akkoordOp: null,
        periodeTmWeek: null,
        correcties: [],
        regels: [{ naam: "Boris Prins", inzetId: vhbInzet.id, nieuwTarief: 87.93, toepassen: true }],
      },
      null,
      db,
      { today: "2026-11-11" },
    );
    expect(r.bijgewerkt).toEqual([]);
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, vhbInzet.id) }))!.tarief).toBe("96.50");
  });

  it("B-119: 'Afzender als contactpersoon toevoegen' maakt geen dubbel contact bij dezelfde volledige naam", async () => {
    await db.insert(contactpersonen).values({ klantId: gelre, naam: "Nancy Hage", email: "n.hage@gelregroen.example" });
    const planning = await mail({ ...fixture("planning-mobilis.json"), opdrachtgever: "GelreGroen", regels: [] }, { vanNaam: "Hage, Nancy", vanEmail: "nhage@gelregroen.nl" });
    const pv = await buildPlanningProposal(planning, await ctx(), db);
    expect(pv.afzender.alBekend).toBe(true);
    await applyPlanning(
      { emailId: planning.id, klantId: gelre, contactpersoon: { toevoegen: true, naam: "Hage, Nancy", email: "nhage@gelregroen.nl", rol: "Planning" }, regels: [] },
      null,
      db,
    );
    const contacten = await db.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, gelre) });
    expect(contacten.map((c) => c.naam)).toEqual(["Nancy Hage"]);
  });
});
