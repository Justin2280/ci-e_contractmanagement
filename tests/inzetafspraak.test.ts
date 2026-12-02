import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";

process.env.DATABASE_URL = "pglite://memory";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { acties, contactpersonen, emailsIn, inzetten, klanten, medewerkers, users } = await import("@/lib/db/schema");
const { buildInzetafspraakProposal } = await import("@/lib/review/inzetafspraak-proposal");
const { applyInzetafspraak } = await import("@/lib/review/apply-inzetafspraak");
const { runDailyRules } = await import("@/lib/rules/run");
import type { ApplyInzetafspraakPayload } from "@/lib/review/apply-inzetafspraak";

const fixture = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", "inzetafspraak-berrier.json"), "utf8"));

let userId: string;
let klantId: string;
let mailId: string;

async function ctx() {
  return { klanten: await db.query.klanten.findMany({ with: { contactpersonen: true } }), medewerkers: await db.query.medewerkers.findMany() };
}

function payloadFrom(p: Awaited<ReturnType<typeof buildInzetafspraakProposal>>): ApplyInzetafspraakPayload {
  return {
    emailId: mailId,
    klantId: p.klantId,
    nieuweKlantNaam: p.afspraak.opdrachtgever,
    project: p.afspraak.project,
    contactpersoon: p.afzender.email ? { toevoegen: !p.afzender.alBekend, naam: p.afzender.naam, email: p.afzender.email, rol: "Inhuur/coördinatie" } : null,
    contractVolgtTekst: p.afspraak.contractVolgtTekst,
    verwachtContractSoort: p.afspraak.verwachtContractSoort,
    actiehouderUserId: userId,
    personen: p.personen.map((x) => ({
      naam: x.naam,
      medewerkerId: x.medewerkerId,
      bestaandeInzetId: x.bestaandeInzetId,
      functie: x.functie,
      startdatum: x.startdatum,
      startdatumVoorlopig: x.startdatumVoorlopig,
      einddatum: x.einddatum,
      einddatumType: x.einddatumType as "ntb",
      inzetOmvang: x.inzetOmvang,
      tarief: x.totaalTarief,
      opslag: x.opslag,
      opslagToelichting: x.opslagToelichting,
      overslaan: false,
    })),
  };
}

describe("inzetafspraak terwijl het contract nog volgt", () => {
  beforeAll(async () => {
    await runMigrations(db);
    userId = (await db.insert(users).values({ email: "j.deweert@ci-engineers.com", naam: "Justin" }).returning())[0].id;
    const [k] = await db.insert(klanten).values({ naam: "VHB", naamGenormaliseerd: "vhb", aliassen: ["Van Hattum en Blankevoort"] }).returning();
    klantId = k.id;
    await db.insert(contactpersonen).values({ klantId, naam: "Jos den Hollander", email: "jdenhollander@vhbinfra.nl" });
    await db.insert(medewerkers).values({ naam: "Dhr. F. Berrier", naamGenormaliseerd: "berrier f" });
    const [mail] = await db
      .insert(emailsIn)
      .values({
        graphMessageId: "afspraak-1",
        onderwerp: "Modelleur Frans Berrier - start 2 november 2026 PHS Vught-Den Bosch",
        vanEmail: "nhage@vhbinfra.nl",
        vanNaam: "Hage, Nancy",
        classificatie: "inzetafspraak",
        verwerkstatus: "te_beoordelen",
        extractieJson: fixture,
      })
      .returning();
    mailId = mail.id;
  });

  it("matches klant on sender domain and medewerker on name, and keeps the surcharge visible", async () => {
    const mail = (await db.query.emailsIn.findFirst({ where: (e, { eq }) => eq(e.id, mailId) }))!;
    const p = await buildInzetafspraakProposal(mail, await ctx(), db);
    expect(p.parseFout).toBeNull();
    expect(p.klantId).toBe(klantId);
    expect(p.afzender.alBekend).toBe(false);
    expect(p.personen).toHaveLength(1);
    const persoon = p.personen[0];
    expect(persoon.medewerkerId).toBeTruthy();
    expect(persoon.bestaandeInzetId).toBeNull(); // nog geen lopende inzet bij deze klant
    expect(persoon.totaalTarief).toBe(95.1);
    expect(persoon.opslag).toBe(3.6);
    expect(persoon.startdatumVoorlopig).toBe(true);
    expect(persoon.einddatumType).toBe("ntb");
    expect(persoon.waarschuwing).toBeNull();
  });

  // A2: de nieuwe inzet krijgt de opgeslagen status actief (niet meer contract_wachten); "geen contract gekoppeld" zegt hetzelfde.
  it("creates an inzet without a contract number, status actief (contract ontbreekt), with an actie to chase the overeenkomst", async () => {
    const mail = (await db.query.emailsIn.findFirst({ where: (e, { eq }) => eq(e.id, mailId) }))!;
    const p = await buildInzetafspraakProposal(mail, await ctx(), db);
    const r = await applyInzetafspraak(payloadFrom(p), userId, db, { today: "2026-09-11" });
    expect(r.inzetIds).toHaveLength(1);
    expect(r.actieIds).toHaveLength(1);

    const inzet = (await db.query.inzetten.findFirst({ where: (i, { eq }) => eq(i.id, r.inzetIds[0]), with: { tarieven: true, klant: true, project: true, contactpersoon: true } }))!;
    expect(inzet.contractId).toBeNull();
    expect(inzet.contractnummerTekst).toBeNull();
    expect(inzet.status).toBe("actief");
    expect(inzet.startdatum).toBe("2026-11-02");
    expect(inzet.startdatumVoorlopig).toBe(true);
    expect(inzet.tarief).toBe("95.10");
    expect(inzet.tariefOpslag).toBe("3.60");
    expect(inzet.tariefOpslagToelichting).toBe("ICT-opslag");
    expect(inzet.inzetOmvang).toContain("4 dagen per week");
    expect(inzet.klant?.naam).toBe("VHB");
    expect(inzet.project?.naam).toBe("PHS Vught-Den Bosch");
    expect(inzet.contactpersoon?.email).toBe("nhage@vhbinfra.nl");
    expect(Number(inzet.tarieven[0].bedrag)).toBe(95.1);
    expect(inzet.tarieven[0].bron).toContain("ICT-opslag");

    const actie = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, r.actieIds[0]) }))!;
    expect(actie.soort).toBe("overeenkomst_opvragen");
    expect(actie.titel).toContain("Nadere overeenkomst opvragen");
    expect(actie.vervaldatum).toBe("2026-11-02");
    expect(actie.omschrijving).toContain("nog niet definitief");
    expect(actie.omschrijving).toContain("Zodra startdatum definitief");
    expect(actie.toegewezenUserId).toBe(userId);
    expect(actie.emailInId).toBe(mailId);
    expect((await db.query.emailsIn.findFirst({ where: (e, { eq }) => eq(e.id, mailId) }))!.verwerkstatus).toBe("verwerkt");
  });

  it("stays quiet before the start date and asks for the contract once the inzet has started", async () => {
    // Vóór de startdatum: geen "contract opvragen" en geen verlengings-/tariefvragen.
    await runDailyRules({ today: "2026-10-01" });
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "contract_opvragen") })).toHaveLength(0);
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "indexatie_voorstellen") })).toHaveLength(0);

    // Na de startdatum wordt het wel urgent, maar de open "overeenkomst opvragen" uit de Inbox is die vraag al (3D-D8):
    // geen tweede "Contract opvragen" ernaast.
    await runDailyRules({ today: "2026-11-20" });
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "contract_opvragen") })).toHaveLength(0);
    const overeenkomst = await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "overeenkomst_opvragen") });
    expect(overeenkomst.map((a) => a.status)).toEqual(["open"]);

    // Is die afgerond terwijl het contract er nog niet is, dan vraagt de dagelijkse controle het contract wel op.
    await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, overeenkomst[0].id));
    await runDailyRules({ today: "2026-11-21" });
    const opvragen = await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "contract_opvragen") });
    expect(opvragen).toHaveLength(1);
    // A2: geen aparte tekst meer voor de status "contract afwachten".
    expect(opvragen[0].omschrijving).toContain("gestart op 02-11-2026");
  });

  it("does not merge the afspraak into a running inzet that ends before the new start or is on another project", async () => {
    const mail = (await db.query.emailsIn.findFirst({ where: (e, { eq }) => eq(e.id, mailId) }))!;
    const medewerker = (await db.query.medewerkers.findFirst())!;
    // De afspraak-inzet uit de vorige test even parkeren, zodat alleen een oude opdracht bij VHB lopend is
    // die al vóór 2 november afloopt (einde beoordelen staat nog open).
    const afspraakInzet = (await db.query.inzetten.findFirst({ where: (i, { eq }) => eq(i.startdatum, "2026-11-02") }))!;
    await db.update(inzetten).set({ status: "beeindigd" }).where(eq(inzetten.id, afspraakInzet.id));
    const [oud] = await db.insert(inzetten).values({ medewerkerId: medewerker.id, klantId, startdatum: "2025-03-01", einddatum: "2026-08-20", einddatumType: "vast", status: "actief", tarief: "88.00" }).returning();
    const p = await buildInzetafspraakProposal(mail, await ctx(), db);
    const persoon = p.personen[0];
    expect(persoon.bestaandeInzetId).toBeNull();
    expect(persoon.waarschuwing).toContain("andere opdracht");
    expect(persoon.waarschuwing).toContain("tot 20-08-2026");

    // Staat de echte afspraak-inzet er wél (zelfde project), dan wordt díe voorgeselecteerd en niet de oude.
    await db.update(inzetten).set({ status: "actief" }).where(eq(inzetten.id, afspraakInzet.id));
    const p2 = await buildInzetafspraakProposal(mail, await ctx(), db);
    expect(p2.personen[0].bestaandeInzetId).toBe(afspraakInzet.id);
    await db.delete(inzetten).where(eq(inzetten.id, oud.id));
  });

  it("applying twice does not create a second inzet or a duplicate actie", async () => {
    const mail = (await db.query.emailsIn.findFirst({ where: (e, { eq }) => eq(e.id, mailId) }))!;
    const p = await buildInzetafspraakProposal(mail, await ctx(), db);
    expect(p.personen[0].bestaandeInzetId).toBeTruthy(); // nu wél een lopende inzet bij deze klant
    // Dezelfde mail nogmaals toepassen wordt geweigerd (B-066); dezelfde afspraak in een tweede mail maakt geen tweede inzet.
    await expect(applyInzetafspraak(payloadFrom(p), userId, db, { today: "2026-09-11" })).rejects.toThrow(/al verwerkt/);
    const [kopie] = await db.insert(emailsIn).values({ graphMessageId: "afspraak-kopie", verwerkstatus: "te_beoordelen", extractieJson: mail.extractieJson }).returning();
    const r = await applyInzetafspraak({ ...payloadFrom(p), emailId: kopie.id }, userId, db, { today: "2026-09-11" });
    expect(await db.query.inzetten.findMany()).toHaveLength(1);
    // A2: een bestaande inzet houdt zijn opgeslagen status (vroeger werd die contract_wachten).
    expect((await db.query.inzetten.findMany())[0].status).toBe("actief");
    expect(r.actieIds).toHaveLength(0); // dedupeKey voorkomt een tweede actie
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "overeenkomst_opvragen") })).toHaveLength(1);
  });
});
