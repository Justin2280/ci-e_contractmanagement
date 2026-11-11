import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";

/**
 * Regressietests voor de bevindingen uit testronde november 2026 (docs/qa/testronde-2026-11.md), module
 * Klanttevredenheid. Elke test noemt het bevinding-ID. Eén PGlite-database; vóór elke test worden de tabellen geleegd.
 */

process.env.DATABASE_URL = "pglite://memory";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const schema = await import("@/lib/db/schema");
const { acties, contactpersonen, emailsIn, enqueteReacties, enquetes, instellingen, inzetten, klanten, medewerkers, projecten } = schema;
const service = await import("@/lib/tevredenheid/service");
const reacties = await import("@/lib/tevredenheid/reacties");
const mailMod = await import("@/lib/tevredenheid/mail");
const { STANDAARD_FORM_JAARLIJKS: J, STANDAARD_FORM_MEDEWERKER: M } = await import("@/lib/tevredenheid/standaard-formulieren");
const { DEFAULT_SETTINGS } = await import("@/lib/settings-schema");
type EnqueteAntwoord = import("@/lib/llm/enquete-antwoord").EnqueteAntwoord;

const settings = { ...DEFAULT_SETTINGS };
const vraag = (titel: string, def = M) => def.vragen.find((v) => v.titel.startsWith(titel))!.id;
const INTERN = "ci-engineers.com";

let teller = 0;
const uniek = () => `${Date.now()}-${teller++}`;

async function klant(naam: string, contacten: Array<{ naam: string; email?: string | null; rol?: string | null; enqueteJaarlijks?: boolean }> = [], aliassen: string[] = []) {
  const [k] = await db.insert(klanten).values({ naam, naamGenormaliseerd: `${naam.toLowerCase()}-${uniek()}`, aliassen }).returning();
  const cs = contacten.length
    ? await db
        .insert(contactpersonen)
        .values(contacten.map((c) => ({ klantId: k.id, naam: c.naam, email: c.email ?? null, rol: c.rol ?? null, enqueteJaarlijks: c.enqueteJaarlijks ?? false })))
        .returning()
    : [];
  return { ...k, contacten: cs };
}

async function medewerker(naam: string, email: string | null = null) {
  const [m] = await db.insert(medewerkers).values({ naam, naamGenormaliseerd: `${naam.toLowerCase()}-${uniek()}`, email }).returning();
  return m;
}

async function inzet(medewerkerId: string, klantId: string, opts: { project?: string; start?: string; contactpersoonId?: string | null; leidinggevende?: string | null } = {}) {
  const projectId = opts.project ? (await db.insert(projecten).values({ klantId, naam: opts.project }).returning())[0].id : null;
  const [i] = await db
    .insert(inzetten)
    .values({
      medewerkerId,
      klantId,
      projectId,
      status: "actief",
      startdatum: opts.start ?? "2026-01-05",
      einddatumType: "einde_opdracht",
      contactpersoonId: opts.contactpersoonId ?? null,
      leidinggevende: opts.leidinggevende ?? null,
    })
    .returning();
  return i;
}

/** Uitnodiging + actie zoals na het versturen (onderwerp vastgelegd). */
async function uitnodiging(o: {
  soort?: "medewerker" | "jaarlijks";
  klantId: string;
  inzetId?: string | null;
  medewerkerId?: string | null;
  onderwerp: string | null;
  ontvangerNaam?: string | null;
  ontvangerEmail?: string | null;
  status?: "klaar" | "verstuurd" | "andere_persoon" | "ingevuld" | "overgeslagen" | "geen_reactie";
  actieStatus?: "open" | "conceptmail_klaar" | "verstuurd" | "afgerond" | "genegeerd";
  ronde?: string;
  verstuurdOp?: Date | null;
  medewerkerGevraagdOp?: Date | null;
  herinneringen?: number;
  opvolgenOp?: string | null;
}) {
  const soort = o.soort ?? "medewerker";
  const [actie] = await db
    .insert(acties)
    .values({
      soort: soort === "medewerker" ? "tevredenheid_medewerker" : "tevredenheid_jaarlijks",
      titel: `Klanttevredenheid ${uniek()}`,
      omschrijving: "Tevredenheidsvraag.\nOntvanger: onbekend.",
      vervaldatum: o.ronde ?? "2026-11-01",
      status: o.actieStatus ?? "verstuurd",
      dedupeKey: `test:${uniek()}`,
      inzetId: o.inzetId ?? null,
      klantId: o.klantId,
      medewerkerId: o.medewerkerId ?? null,
      herinneringen: o.herinneringen ?? 0,
      opvolgenOp: o.opvolgenOp ?? null,
    })
    .returning();
  const status = o.status ?? "verstuurd";
  const [e] = await db
    .insert(enquetes)
    .values({
      soort,
      dedupeKey: `test:${uniek()}`,
      ronde: o.ronde ?? "2026-11-01",
      inzetId: o.inzetId ?? null,
      klantId: o.klantId,
      medewerkerId: o.medewerkerId ?? null,
      actieId: actie.id,
      ontvangerNaam: o.ontvangerNaam ?? null,
      ontvangerEmail: o.ontvangerEmail ?? null,
      onderwerp: o.onderwerp,
      status,
      verstuurdOp: o.verstuurdOp !== undefined ? o.verstuurdOp : status === "klaar" ? null : new Date("2026-11-01T09:00:00Z"),
      medewerkerGevraagdOp: o.medewerkerGevraagdOp ?? null,
      logboek: [{ op: new Date().toISOString(), tekst: "Uitnodiging klaargezet" }],
    })
    .returning();
  return { ...e, actie };
}

async function mail(onderwerp: string, vanNaam: string | null, vanEmail: string | null, bodyText = "") {
  const [m] = await db.insert(emailsIn).values({ graphMessageId: `m-${uniek()}`, onderwerp, vanNaam, vanEmail, bodyText }).returning();
  return m;
}

/** Classificatie-stub die telt hoe vaak hij wordt aangeroepen. */
function stub(antwoord: Partial<EnqueteAntwoord> & { uitkomst: EnqueteAntwoord["uitkomst"] }) {
  const s = {
    aanroepen: 0,
    fn: async () => {
      s.aanroepen++;
      return { naam: null, email: null, functie: null, toelichting: "toelichting", ...antwoord } as EnqueteAntwoord;
    },
  };
  return s;
}

const enquete = (id: string) => db.query.enquetes.findFirst({ where: eq(enquetes.id, id), with: { actie: true } });
const emailRij = (id: string) => db.query.emailsIn.findFirst({ where: eq(emailsIn.id, id) });

beforeAll(async () => {
  await runMigrations(db);
  for (const d of [M, J]) await db.insert(instellingen).values({ key: `tevredenheid:form:${d.id}`, value: { def: d } });
});

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE enquete_reacties, enquetes, emails_uit, acties, emails_in, inzetten, projecten, contactpersonen, medewerkers, klanten RESTART IDENTITY CASCADE`,
  );
});

// ---------------------------------------------------------------------------
// Blok 1: herkenning van mails
// ---------------------------------------------------------------------------

describe("blok 1: herkenning van mails", () => {
  it("B-003: antwoord op het jaarlijkse formulier komt bij de klant van de afzender, niet bij de laatst bijgewerkte", async () => {
    const beta = await klant("Beta Infra", [{ naam: "Bert Beta", email: "bert@beta.nl", enqueteJaarlijks: true }]);
    const alfa = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl", enqueteJaarlijks: true }]);
    const onderwerp = "Klanttevredenheid CI-Engineers 2027";
    const eB = await uitnodiging({ soort: "jaarlijks", klantId: beta.id, onderwerp, ontvangerNaam: "Bert Beta", ontvangerEmail: "bert@beta.nl" });
    const eA = await uitnodiging({ soort: "jaarlijks", klantId: alfa.id, onderwerp, ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    await db.update(enquetes).set({ updatedAt: new Date(Date.now() + 60_000) }).where(eq(enquetes.id, eA.id));

    const m = await mail(`RE: ${onderwerp}`, "Bert Beta", "bert@beta.nl", "Mail Carla (carla@beta.nl)");
    const s = stub({ uitkomst: "andere_persoon", naam: "Carla Collega", email: "carla@beta.nl" });
    expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: s.fn })).toBe(true);

    expect(await enquete(eB.id)).toMatchObject({ status: "andere_persoon", ontvangerEmail: "carla@beta.nl" });
    expect(await enquete(eA.id)).toMatchObject({ status: "verstuurd", ontvangerEmail: "anna@alfa.nl" });
    const carla = await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.email, "carla@beta.nl") });
    expect(carla?.klantId).toBe(beta.id);
    const anna = await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.email, "anna@alfa.nl") });
    expect(anna?.enqueteJaarlijks).toBe(true);
  });

  it("B-003: afzender past bij meerdere uitnodigingen en is geen van de aangeschrevenen: niets toepassen, notitie op de acties", async () => {
    const alfa = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl" }]);
    const jan = await medewerker("Jan Smit");
    const i1 = await inzet(jan.id, alfa.id, { project: "Brug Noord" });
    const i2 = await inzet(jan.id, alfa.id, { project: "Brug Noord" });
    const onderwerp = "Hoe bevalt Jan Smit? (Brug Noord)";
    const e1 = await uitnodiging({ klantId: alfa.id, inzetId: i1.id, medewerkerId: jan.id, onderwerp, ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    const e2 = await uitnodiging({ klantId: alfa.id, inzetId: i2.id, medewerkerId: jan.id, onderwerp, ontvangerNaam: "Piet Alfa", ontvangerEmail: "piet@alfa.nl" });

    const m = await mail(`RE: ${onderwerp}`, "Karel Alfa", "karel@alfa.nl", "Wij doen niet mee.");
    const s = stub({ uitkomst: "weigert" });
    expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: s.fn })).toBe(true);
    expect(s.aanroepen).toBe(0);
    for (const e of [e1, e2]) {
      const na = await enquete(e.id);
      expect(na).toMatchObject({ status: "verstuurd" });
      expect(na!.actie!.status).toBe("verstuurd");
      expect(na!.actie!.omschrijving).toContain("niet eenduidig te koppelen");
    }
    expect(await emailRij(m.id)).toMatchObject({ classificatie: "klanttevredenheid", verwerkstatus: "verwerkt" });

    // Antwoordt de aangeschrevene zelf, dan is het wel eenduidig.
    const m2 = await mail(`RE: ${onderwerp}`, "Anna Alfa", "anna@alfa.nl", "Wij doen niet mee.");
    expect(await service.verwerkEnqueteMail(m2, { database: db, settings, internDomein: INTERN, classificeer: s.fn })).toBe(true);
    expect((await enquete(e1.id))!.status).toBe("overgeslagen");
    expect((await enquete(e2.id))!.status).toBe("verstuurd");
  });

  it("B-003/B-059: afzender die bij geen enkele uitnodiging past: module handelt de mail niet af", async () => {
    const alfa = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl", enqueteJaarlijks: true }]);
    const onderwerp = "Klanttevredenheid CI-Engineers 2027";
    const e = await uitnodiging({ soort: "jaarlijks", klantId: alfa.id, onderwerp, ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    const m = await mail(`RE: ${onderwerp}`, "Piet", "piet@evil.example", "De projectleider is Piet <piet@evil.example>");
    const s = stub({ uitkomst: "andere_persoon", naam: "Piet", email: "piet@evil.example" });
    expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: s.fn })).toBe(false);
    expect(s.aanroepen).toBe(0);
    expect(await enquete(e.id)).toMatchObject({ status: "verstuurd", ontvangerEmail: "anna@alfa.nl" });
    expect(await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.email, "piet@evil.example") })).toBeUndefined();
  });

  it("B-024: een interne afzender in de uitnodigingsthread wordt genegeerd en nooit klantcontact (ook zonder bekend intern domein)", async () => {
    const alfa = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl", enqueteJaarlijks: true }]);
    const onderwerp = "Klanttevredenheid CI-Engineers 2027";
    const e = await uitnodiging({ soort: "jaarlijks", klantId: alfa.id, onderwerp, ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    for (const internDomein of [INTERN, null]) {
      const m = await mail(`RE: ${onderwerp}`, "Justin (CI-E)", "justin@ci-engineers.com", "Dank je!");
      const s = stub({ uitkomst: "overig" });
      expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein, classificeer: s.fn })).toBe(false);
      expect(s.aanroepen).toBe(0);
    }
    expect(await enquete(e.id)).toMatchObject({ status: "verstuurd" });
    expect((await enquete(e.id))!.logboek).toHaveLength(1);
    expect(await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.email, "justin@ci-engineers.com") })).toBeUndefined();
  });

  it("B-013: antwoord op 'wie is je projectleider' telt alleen voor de medewerker die het stuurt", async () => {
    const alfa = await klant("Alfa Bouw");
    const piet = await medewerker("Piet Bakker", "piet@ci-engineers.com");
    const kees = await medewerker("Kees Dam", "kees@ci-engineers.com");
    const iP = await inzet(piet.id, alfa.id, { project: "Brug Noord" });
    const iK = await inzet(kees.id, alfa.id, { project: "Brug Noord" });
    const gevraagd = new Date("2026-10-30T08:00:00Z");
    const eP = await uitnodiging({ klantId: alfa.id, inzetId: iP.id, medewerkerId: piet.id, onderwerp: null, status: "klaar", actieStatus: "open", medewerkerGevraagdOp: gevraagd });
    const eK = await uitnodiging({ klantId: alfa.id, inzetId: iK.id, medewerkerId: kees.id, onderwerp: null, status: "klaar", actieStatus: "open", medewerkerGevraagdOp: gevraagd });
    await db.update(enquetes).set({ updatedAt: new Date(Date.now() + 60_000) }).where(eq(enquetes.id, eK.id));
    const onderwerp = "RE: Wie is je projectleider bij Brug Noord?";
    const antwoord = { uitkomst: "andere_persoon" as const, naam: "Xander Alfa", email: "x@alfa.nl", toelichting: "Projectleider is Xander." };

    // Intern domein onbekend: niet automatisch toepassen.
    const m0 = await mail(onderwerp, "Piet Bakker", "piet@ci-engineers.com", "Xander, x@alfa.nl");
    await service.verwerkEnqueteMail(m0, { database: db, settings, internDomein: null, classificeer: stub(antwoord).fn });
    expect((await enquete(eP.id))!.ontvangerEmail).toBeNull();
    expect((await enquete(eK.id))!.ontvangerEmail).toBeNull();

    // Iemand anders (extern) met hetzelfde onderwerp: niets.
    const mx = await mail(onderwerp, "Piet", "piet@evil.example", "Projectleider is piet@evil.example");
    expect(await service.verwerkEnqueteMail(mx, { database: db, settings, internDomein: INTERN, classificeer: stub(antwoord).fn })).toBe(false);

    const m = await mail(onderwerp, "Piet Bakker", "piet@ci-engineers.com", "Xander, x@alfa.nl");
    expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: stub(antwoord).fn })).toBe(true);
    expect((await enquete(eP.id))!.ontvangerEmail).toBe("x@alfa.nl");
    expect((await enquete(eK.id))!.ontvangerEmail).toBeNull();
  });

  it("B-059: flow-mail alleen van een interne afzender; extern of onbekend intern domein wordt genegeerd", async () => {
    const json = { responseId: 77, submitDate: "2026-11-20T10:15:00Z", [vraag("Uw naam")]: "Nep", [vraag("Medewerker die u beoordeelt")]: "Jan Smit", [vraag("Begrijpt")]: "1", [vraag("Aanbeveling")]: "0" };
    const extern = await mail("Forms-reactie 77", "Boef", "boef@evil.example", JSON.stringify(json));
    expect(await service.verwerkEnqueteMail(extern, { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "overig" }).fn })).toBe(true);
    expect(await emailRij(extern.id)).toMatchObject({ verwerkstatus: "genegeerd", classificatie: "klanttevredenheid" });
    expect((await emailRij(extern.id))!.classificatieToelichting).toContain("extern adres genegeerd");

    const onbekend = await mail("Forms-reactie 77", "Flow", "flow@ci-engineers.com", JSON.stringify(json));
    expect(await service.verwerkEnqueteMail(onbekend, { database: db, settings, internDomein: null, classificeer: stub({ uitkomst: "overig" }).fn })).toBe(true);
    expect((await emailRij(onbekend.id))!.verwerkstatus).toBe("genegeerd");
    expect(await db.query.enqueteReacties.findMany()).toHaveLength(0);

    const intern = await mail("Forms-reactie 77", "Flow", "flow@ci-engineers.com", JSON.stringify(json));
    expect(await service.verwerkEnqueteMail(intern, { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "overig" }).fn })).toBe(true);
    expect((await emailRij(intern.id))!.verwerkstatus).toBe("verwerkt");
    expect(await db.query.enqueteReacties.findMany()).toHaveLength(1);
  });

  it("B-038: flow-onderwerp met RE:/FW:/Antw:/Doorst:-voorvoegsels wordt herkend", () => {
    for (const o of ["Forms-reactie 12", "RE: FW: Forms-reactie 12", "Antw: Forms-reactie 12", "Doorst: Forms-reactie 12", "[EXTERN] FW: Forms-reactie 12"]) expect(reacties.isFlowMail(o), o).toBe(true);
    expect(reacties.isFlowMail("Forms-reacties bekijken")).toBe(false);
    expect(reacties.isFlowMail("RE: Hoe bevalt Jan?")).toBe(false);
  });

  it("B-031: [EXTERN]-tags en automatische antwoorden worden gestript; een afwezigheidsmelding verandert de status niet", async () => {
    const kaal = mailMod.kaalOnderwerp("Hoe bevalt Jan Smit? (Brug Noord)");
    for (const o of ["[EXTERN] RE: Hoe bevalt Jan Smit? (Brug Noord)", "RE: [EXTERNAL] Hoe bevalt Jan Smit? (Brug Noord)", "Automatisch antwoord: Hoe bevalt Jan Smit? (Brug Noord)", "Automatic reply: RE: Hoe bevalt Jan Smit? (Brug Noord)", "Afwezig: Hoe bevalt Jan Smit? (Brug Noord)"])
      expect(mailMod.kaalOnderwerp(o), o).toBe(kaal);

    const alfa = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl" }]);
    const jan = await medewerker("Jan Smit");
    const i = await inzet(jan.id, alfa.id, { project: "Brug Noord" });
    const e = await uitnodiging({ klantId: alfa.id, inzetId: i.id, medewerkerId: jan.id, onderwerp: "Hoe bevalt Jan Smit? (Brug Noord)", ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl", herinneringen: 1, opvolgenOp: "2026-11-20" });
    const m = await mail("Automatisch antwoord: Hoe bevalt Jan Smit? (Brug Noord)", "Anna Alfa", "anna@alfa.nl", "Ik ben afwezig tot 1 december.");
    const s = stub({ uitkomst: "overig" });
    expect(await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: s.fn })).toBe(true);
    expect(s.aanroepen).toBe(0);
    const na = await enquete(e.id);
    expect(na).toMatchObject({ status: "verstuurd" });
    expect(na!.actie).toMatchObject({ status: "verstuurd", opvolgenOp: "2026-11-20", omschrijving: e.actie.omschrijving });
    expect(na!.logboek.at(-1)!.tekst).toContain("Automatisch antwoord");
    expect(await emailRij(m.id)).toMatchObject({ verwerkstatus: "verwerkt", classificatie: "klanttevredenheid" });
  });
});

// ---------------------------------------------------------------------------
// Blok 2: reacties koppelen aan uitnodigingen
// ---------------------------------------------------------------------------

describe("blok 2: koppelen van reacties", () => {
  type K = import("@/lib/tevredenheid/reacties").KoppelKandidaat;
  const vhb = { naam: "Van Hattum en Blankevoort b.v.", aliassen: ["VHB"] };
  const nieuwZuid = { naam: "Bouwcombinatie Nieuw-Zuid", aliassen: ["Mobilis"] };
  const heijmans = { naam: "Heijmans Infra", aliassen: [] };
  const kand = (o: Partial<K> & { id: string }): K => ({
    soort: "medewerker",
    status: "verstuurd",
    medewerkerNaam: "Jan Smit",
    klant: vhb,
    projectNaam: null,
    verstuurdOp: new Date("2026-11-02"),
    ronde: "2026-11-01",
    ...o,
  });
  const reactie = (o: { medewerkerTekst?: string | null; organisatie?: string | null; projectTekst?: string | null }) => ({
    medewerkerTekst: null,
    organisatie: null,
    projectTekst: null,
    ingediendOp: new Date("2026-11-20"),
    ...o,
  });

  it("B-026: klant telt pas bij een score van minstens 4 (niet op één gedeeld woord)", () => {
    expect(reacties.klantPast("Gemeente Amsterdam", { naam: "Gemeente Rotterdam", aliassen: [] })).toBe(false);
    expect(reacties.klantPast("Provincie Utrecht", { naam: "Provincie Noord-Holland", aliassen: [] })).toBe(false);
    expect(reacties.klantPast("VHB", vhb)).toBe(true);
    expect(reacties.klantPast("Van Hattum & Blankevoort", vhb)).toBe(true);
    expect(reacties.klantPast("Mobilis", nieuwZuid)).toBe(true);
    const k = [kand({ id: "j", soort: "jaarlijks", medewerkerNaam: null, klant: { naam: "Gemeente Rotterdam", aliassen: [] } })];
    expect(reacties.kiesEnquete(reactie({ organisatie: "Gemeente Amsterdam" }), "jaarlijks", k)).toBeNull();
    expect(reacties.kiesEnquete(reactie({ organisatie: "Gemeente Rotterdam" }), "jaarlijks", k)?.id).toBe("j");
  });

  it("B-027: zelfde medewerker bij twee klanten zonder passende organisatie of project: niet koppelen", () => {
    const k = [kand({ id: "mob", klant: nieuwZuid, projectNaam: "Nieuw-Zuid", verstuurdOp: new Date("2026-11-01") }), kand({ id: "hei", klant: heijmans, projectNaam: "A2 Maasbracht", verstuurdOp: new Date("2026-11-03") })];
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Jan Smit", organisatie: "Onbekend Bouw" }), "medewerker", k)).toBeNull();
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Jan Smit", organisatie: "Mobilis" }), "medewerker", k)?.id).toBe("mob");
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Jan Smit", organisatie: null, projectTekst: "Maasbracht" }), "medewerker", k)?.id).toBe("hei");
  });

  it("B-027/B-015: een losse voornaam die op meerdere medewerkers past koppelt niet", () => {
    const k = [kand({ id: "pa", medewerkerNaam: "Paul van Apeldoorn" }), kand({ id: "pg", medewerkerNaam: "Paul de Groot", verstuurdOp: new Date("2026-11-03") })];
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Paul", organisatie: "VHB" }), "medewerker", k)).toBeNull();
    // Ook als er maar één Paul een uitnodiging heeft, maar er meer Pauls werken.
    const een = [kand({ id: "pg", medewerkerNaam: "Paul de Groot" })];
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Paul", organisatie: "VHB" }), "medewerker", een, { medewerkers: ["Paul van Apeldoorn", "Paul de Groot"] })).toBeNull();
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Paul", organisatie: "VHB" }), "medewerker", een, { medewerkers: ["Paul de Groot", "Erik Smit"] })?.id).toBe("pg");
  });

  it("B-028: één tikfout in de achternaam of een koppelteken-variant koppelt als de klant past", () => {
    const k = [kand({ id: "jj", medewerkerNaam: "Jan Jansen" }), kand({ id: "me", medewerkerNaam: "Mohamed el Amrani" })];
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Jan Janssen", organisatie: "VHB" }), "medewerker", k)?.id).toBe("jj");
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Mohamed El-Amrani", organisatie: "Van Hattum en Blankevoort" }), "medewerker", k)?.id).toBe("me");
    // Zonder passende klant: niet gokken.
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Jan Janssen", organisatie: "Heijmans" }), "medewerker", k)).toBeNull();
  });

  it("B-028: leeg medewerkerveld, organisatie past bij precies één klant met precies één verstuurde uitnodiging: koppelen", () => {
    const een = [kand({ id: "a", medewerkerNaam: "Boris Prins" }), kand({ id: "b", medewerkerNaam: "Kees Dam", klant: heijmans })];
    const klantenLijst = [vhb, heijmans, nieuwZuid];
    expect(reacties.kiesEnquete(reactie({ organisatie: "VHB" }), "medewerker", een, { klanten: klantenLijst })?.id).toBe("a");
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "xyz", organisatie: "VHB" }), "medewerker", een, { klanten: klantenLijst, medewerkers: ["Boris Prins", "Kees Dam"] })?.id).toBe("a");
    // Twee open uitnodigingen bij die klant: niet koppelen.
    const twee = [...een, kand({ id: "c", medewerkerNaam: "Frans Bakker" })];
    expect(reacties.kiesEnquete(reactie({ organisatie: "VHB" }), "medewerker", twee, { klanten: klantenLijst })).toBeNull();
    // Een herkende medewerker zonder uitnodiging is niet "onherkenbaar".
    expect(reacties.kiesEnquete(reactie({ medewerkerTekst: "Frans Bakker", organisatie: "VHB" }), "medewerker", een, { klanten: klantenLijst, medewerkers: ["Boris Prins", "Kees Dam", "Frans Bakker"] })).toBeNull();
  });

  it("B-026: een reactie zonder uitnodiging wordt niet aan een klant gekoppeld op één gedeeld woord", async () => {
    await klant("Gemeente Rotterdam");
    const ruw = { formId: J.id, externId: "g1", ingediendOp: new Date("2027-01-20T10:00:00Z"), waarden: { [vraag("Uw naam", J)]: "Nancy", [vraag("Uw bedrijf", J)]: "Gemeente Amsterdam" } };
    const uit = await service.verwerkReactie(reacties.bouwReactie(J, ruw), "jaarlijks", "excel", { database: db });
    expect(uit.enqueteId).toBeNull();
    const r = await db.query.enqueteReacties.findFirst({ where: eq(enqueteReacties.externId, "g1") });
    expect(r?.klantId).toBeNull();
  });

  it("B-023: koppelen werkt ook met meer dan 500 (afgesloten) uitnodigingen van die soort", async () => {
    const k = await klant("Van Hattum en Blankevoort", [], ["VHB"]);
    const boris = await medewerker("Boris Prins");
    const i = await inzet(boris.id, k.id, { project: "A10" });
    const doel = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: boris.id, onderwerp: "Hoe bevalt Boris Prins? (A10)", ronde: "2026-11-01" });
    await db.insert(enquetes).values(
      Array.from({ length: 510 }, (_, n) => ({ soort: "medewerker" as const, dedupeKey: `oud:${n}`, ronde: "2026-12-01", klantId: k.id, status: "overgeslagen" as const })),
    );
    const ruw = { formId: M.id, externId: "b1", ingediendOp: new Date("2026-11-20T10:00:00Z"), waarden: { [vraag("Uw naam")]: "Erik", [vraag("Uw organisatie")]: "VHB", [vraag("Medewerker die u beoordeelt")]: "Boris Prins" } };
    const uit = await service.verwerkReactie(reacties.bouwReactie(M, ruw), "medewerker", "flow", { database: db });
    expect(uit.enqueteId).toBe(doel.id);
  });

  it("B-028: een losse reactie is met één klik aan een uitnodiging te koppelen", async () => {
    const k = await klant("Van Hattum en Blankevoort", [], ["VHB"]);
    const boris = await medewerker("Boris Prins");
    const i = await inzet(boris.id, k.id, { project: "A10" });
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: boris.id, onderwerp: "Hoe bevalt Boris Prins? (A10)" });
    const ruw = { formId: M.id, externId: "los1", ingediendOp: new Date("2026-11-20T10:00:00Z"), waarden: { [vraag("Uw naam")]: "Sanne", [vraag("Uw organisatie")]: "Iets anders", [vraag("Medewerker die u beoordeelt")]: "B. Prinz" } };
    const uit = await service.verwerkReactie(reacties.bouwReactie(M, ruw), "medewerker", "flow", { database: db });
    expect(uit.enqueteId).toBeNull();
    expect((await enquete(e.id))!.status).toBe("verstuurd");
    await service.koppelReactie(uit.reactieId!, e.id, db);
    const na = await enquete(e.id);
    expect(na).toMatchObject({ status: "ingevuld", ingevuldDoorNaam: "Sanne" });
    expect(na!.actie!.status).toBe("afgerond");
    expect(await db.query.enqueteReacties.findFirst({ where: eq(enqueteReacties.id, uit.reactieId!) })).toMatchObject({ enqueteId: e.id, klantId: k.id, inzetId: i.id, medewerkerId: boris.id });
    await expect(service.koppelReactie(uit.reactieId!, e.id, db)).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Blok 3: wie is de juiste persoon
// ---------------------------------------------------------------------------

describe("blok 3: de juiste persoon", () => {
  const planning = () => import("@/lib/tevredenheid/planning");
  const contactMet = (email: string) => db.query.contactpersonen.findFirst({ where: eq(contactpersonen.email, email) });

  it("B-007: e-mail gaat vóór naam; een onbekend adres wordt een nieuw contact, bestaande contacten blijven ongemoeid", async () => {
    const k = await klant("Alfa Bouw", [
      { naam: "Jan de Vries", email: "jan.devries@alfa.nl", rol: "Uitvoerder" },
      { naam: "Kees de Boer", email: null, rol: null },
      { naam: "Erik Smit", email: "erik@alfa.nl", rol: "Projectleider" },
    ]);
    // "mail Jan (jan.peters@alfa.nl)": niet Jan de Vries.
    const jp = await service.vindOfMaakContact(k.id, { naam: "Jan", email: "jan.peters@alfa.nl", functie: null }, db);
    expect(jp).toMatchObject({ naam: "Jan", email: "jan.peters@alfa.nl" });
    // Andere voornaam, zelfde achternaam/initiaal: bestaand contact krijgt niet het adres of de rol van een ander.
    const johan = await service.vindOfMaakContact(k.id, { naam: "Klaas de Boer", email: "klaas.deboer@alfa.nl", functie: "Projectleider" }, db);
    expect(johan).toMatchObject({ naam: "Klaas de Boer", email: "klaas.deboer@alfa.nl" });
    const kees = await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.naam, "Kees de Boer") });
    expect(kees).toMatchObject({ email: null, rol: null });
    // Bekend contact met een nieuw adres: het nieuwe adres wordt gebruikt (nieuw contact), het oude blijft.
    const nieuw = await service.vindOfMaakContact(k.id, { naam: "Erik Smit", email: "e.smit@alfa-nieuw.nl", functie: null }, db);
    expect(nieuw?.email).toBe("e.smit@alfa-nieuw.nl");
    expect((await contactMet("erik@alfa.nl"))?.naam).toBe("Erik Smit");
    // Zonder e-mail alleen op de volledige naam.
    expect((await service.vindOfMaakContact(k.id, { naam: "Jan", email: null, functie: null }, db))?.id).not.toBe((await contactMet("jan.devries@alfa.nl"))!.id);
    expect((await service.vindOfMaakContact(k.id, { naam: "J. de Vries", email: null, functie: null }, db))?.email).toBeNull();
    expect((await service.vindOfMaakContact(k.id, { naam: "jan de vries", email: null, functie: null }, db))?.email).toBe("jan.devries@alfa.nl");
    expect((await service.vindOfMaakContact(k.id, { naam: "Vries, Jan de", email: null, functie: null }, db))?.email).toBe("jan.devries@alfa.nl");
  });

  it("B-007: leidinggevende op de inzet: eerst de volledige naam, niet de eerste met dezelfde achternaam+initiaal", async () => {
    const { kiesOntvangerMedewerker } = await planning();
    const johan = { id: "c1", naam: "Johan de Vries", email: "johan@alfa.nl", rol: "Inkoop" };
    const jan = { id: "c2", naam: "Jan de Vries", email: "jan@alfa.nl", rol: null };
    expect(kiesOntvangerMedewerker({ enqueteContact: null, inzetContact: null, leidinggevende: "Jan de Vries", klantContacten: [johan, jan] })?.contactpersoonId).toBe("c2");
    // Alleen een treffer op achternaam+initiaal bij een inkoper: niet.
    expect(kiesOntvangerMedewerker({ enqueteContact: null, inzetContact: null, leidinggevende: "J. de Vries", klantContacten: [johan] })).toBeNull();
  });

  it("B-012: een reactie zonder uitnodiging leert niets (geen contact, geen projectleider, geen vinkje)", async () => {
    const k = await klant("Van Hattum en Blankevoort", [
      { naam: "Sanne de Vries", email: "s.devries@vhb.nl", rol: "Projectleider" },
      { naam: "Erik Smit", email: "e.smit@vhb.nl", rol: "Projectleider" },
      { naam: "Nancy Hage", email: "n.hage@vhb.nl", enqueteJaarlijks: true },
    ], ["VHB"]);
    const sanne = k.contacten.find((c) => c.naam === "Sanne de Vries")!;
    const boris = await medewerker("Boris Prins");
    const i = await inzet(boris.id, k.id, { project: "A10" });
    await db.update(inzetten).set({ enqueteContactpersoonId: sanne.id }).where(eq(inzetten.id, i.id));
    const aantal = (await db.query.contactpersonen.findMany()).length;
    const mRuw = { formId: M.id, externId: "x1", ingediendOp: new Date("2025-03-01T10:00:00Z"), waarden: { [vraag("Uw naam")]: "Erik Smit", [vraag("Uw organisatie")]: "VHB", [vraag("Medewerker die u beoordeelt")]: "Boris Prins" } };
    expect((await service.verwerkReactie(reacties.bouwReactie(M, mRuw), "medewerker", "excel", { database: db })).enqueteId).toBeNull();
    const jRuw = { formId: J.id, externId: "x2", ingediendOp: new Date("2025-01-20T10:00:00Z"), waarden: { [vraag("Uw naam", J)]: "Erik Smit", [vraag("Uw bedrijf", J)]: "VHB" } };
    const jRuw2 = { formId: J.id, externId: "x3", ingediendOp: new Date("2025-01-21T10:00:00Z"), waarden: { [vraag("Uw naam", J)]: "Piet Nieuw", [vraag("Uw bedrijf", J)]: "VHB" } };
    await service.verwerkReactie(reacties.bouwReactie(J, jRuw), "jaarlijks", "excel", { database: db });
    await service.verwerkReactie(reacties.bouwReactie(J, jRuw2), "jaarlijks", "excel", { database: db });
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.enqueteContactpersoonId).toBe(sanne.id);
    expect((await contactMet("n.hage@vhb.nl"))!.enqueteJaarlijks).toBe(true);
    expect((await contactMet("e.smit@vhb.nl"))!.enqueteJaarlijks).toBe(false);
    expect((await db.query.contactpersonen.findMany()).length).toBe(aantal);
  });

  it("B-019: 'Als concept in mijn Outlook' verzet de projectleider van de inzet niet; echt versturen wel", async () => {
    const k = await klant("Alfa Bouw", [
      { naam: "Anna Alfa", email: "anna@alfa.nl", rol: "Projectleider" },
      { naam: "Bert Alfa", email: "bert@alfa.nl", rol: "Projectleider" },
    ]);
    const jan = await medewerker("Jan Smit");
    const i = await inzet(jan.id, k.id, { project: "Brug" });
    await db.update(inzetten).set({ enqueteContactpersoonId: k.contacten[0].id }).where(eq(inzetten.id, i.id));
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: jan.id, onderwerp: null, status: "klaar", actieStatus: "conceptmail_klaar", ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    await service.enqueteNaVersturen(e.actie.id, { aan: ["bert@alfa.nl"], onderwerp: "Hoe bevalt Jan Smit? (Brug)", verstuurd: false }, db);
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.enqueteContactpersoonId).toBe(k.contacten[0].id);
    await service.enqueteNaVersturen(e.actie.id, { aan: ["bert@alfa.nl"], onderwerp: "Hoe bevalt Jan Smit? (Brug)", verstuurd: true }, db);
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.enqueteContactpersoonId).toBe(k.contacten[1].id);
  });

  it("B-029: een inzetcontact zonder rol is geen automatische ontvanger", async () => {
    const { kiesOntvangerMedewerker } = await planning();
    const petra = { id: "c1", naam: "Petra Uren", email: "petra@alfa.nl", rol: null };
    expect(kiesOntvangerMedewerker({ enqueteContact: null, inzetContact: petra, leidinggevende: null, klantContacten: [petra] })).toBeNull();
    expect(kiesOntvangerMedewerker({ enqueteContact: null, inzetContact: { ...petra, rol: "Projectleider" }, leidinggevende: null, klantContacten: [] })?.contactpersoonId).toBe("c1");
    // De enige projectleider bij de klant mag wel.
    const pl = { id: "c2", naam: "Erik Smit", email: "erik@alfa.nl", rol: "Projectleider" };
    expect(kiesOntvangerMedewerker({ enqueteContact: null, inzetContact: petra, leidinggevende: null, klantContacten: [petra, pl] })?.contactpersoonId).toBe("c2");
  });

  it("B-034: rolherkenning projectleider/leidinggevende", async () => {
    const { isLeidinggevendeRol } = await planning();
    for (const rol of ["Office manager", "Manager inkoop", "HR-manager", "Contractmanager", "Facility manager", "Inkoper", "", null]) expect(isLeidinggevendeRol(rol), String(rol)).toBe(false);
    for (const rol of ["Directeur", "Projectdirecteur", "Projectleider", "Projectmanager", "Senior projectleider", "Uitvoerder", "Teamleider", "Bouwmanager", "Ontwerpleider"])
      expect(isLeidinggevendeRol(rol), rol).toBe(true);
  });

  it("B-033: een handmatig ingevuld nieuw adres wordt bij echt versturen een contact en de projectleider", async () => {
    const k = await klant("Alfa Bouw");
    const jan = await medewerker("Jan Smit");
    const i = await inzet(jan.id, k.id, { project: "Brug" });
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: jan.id, onderwerp: null, status: "klaar", actieStatus: "conceptmail_klaar" });
    await service.enqueteNaVersturen(e.actie.id, { aan: ["karin.bos@alfa.nl"], onderwerp: "Hoe bevalt Jan Smit? (Brug)", verstuurd: false }, db);
    expect(await contactMet("karin.bos@alfa.nl")).toBeUndefined();
    await service.enqueteNaVersturen(e.actie.id, { aan: ["karin.bos@alfa.nl"], onderwerp: "Hoe bevalt Jan Smit? (Brug)", verstuurd: true }, db);
    const karin = await contactMet("karin.bos@alfa.nl");
    expect(karin).toMatchObject({ klantId: k.id, naam: "karin.bos" });
    expect((await enquete(e.id))!.contactpersoonId).toBe(karin!.id);
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.enqueteContactpersoonId).toBe(karin!.id);

    // Is de naam bekend (ontvanger van de uitnodiging), dan die naam.
    const k2 = await klant("Beta Bouw");
    const e2 = await uitnodiging({ soort: "jaarlijks", klantId: k2.id, onderwerp: null, status: "klaar", actieStatus: "conceptmail_klaar", ontvangerNaam: "Bea Beta", ontvangerEmail: "bea@beta.nl" });
    await service.enqueteNaVersturen(e2.actie.id, { aan: ["bea@beta.nl"], onderwerp: "Klanttevredenheid CI-Engineers 2027", verstuurd: true }, db);
    expect(await contactMet("bea@beta.nl")).toMatchObject({ klantId: k2.id, naam: "Bea Beta", enqueteJaarlijks: true });
  });
});

// ---------------------------------------------------------------------------
// Blok 4: toestanden en opvolging
// ---------------------------------------------------------------------------

describe("blok 4: toestanden en opvolging", () => {
  const { emailsUit } = schema;
  const faalBij = async (tabel: "enquetes" | "acties") => {
    await db.execute(sql.raw(`CREATE OR REPLACE FUNCTION qa_faal() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'qa: bijwerken mislukt'; END $$ LANGUAGE plpgsql`));
    await db.execute(sql.raw(`CREATE TRIGGER qa_faal BEFORE UPDATE ON ${tabel} FOR EACH ROW EXECUTE FUNCTION qa_faal()`));
  };
  const herstel = (tabel: "enquetes" | "acties") => db.execute(sql.raw(`DROP TRIGGER IF EXISTS qa_faal ON ${tabel}`));

  async function borisBijVhb() {
    const k = await klant("Van Hattum en Blankevoort", [{ naam: "Erik Smit", email: "e.smit@vhb.nl", rol: "Projectleider" }], ["VHB"]);
    const boris = await medewerker("Boris Prins");
    const i = await inzet(boris.id, k.id, { project: "A10" });
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: boris.id, onderwerp: "Hoe bevalt Boris Prins? (A10)", ontvangerNaam: "Erik Smit", ontvangerEmail: "e.smit@vhb.nl", opvolgenOp: "2026-11-15" });
    return { k, boris, i, e };
  }
  const flowJson = (id: number) => ({
    responseId: id,
    submitDate: "2026-11-20T10:15:00Z",
    [vraag("Uw naam")]: "Erik Smit",
    [vraag("Uw organisatie")]: "VHB",
    [vraag("Medewerker die u beoordeelt")]: "Boris Prins",
    [vraag("Begrijpt")]: "4",
  });

  it("B-005: mislukt het verwerken van een formulierreactie halverwege, dan koppelt opnieuw verwerken hem alsnog", async () => {
    const { e } = await borisBijVhb();
    const m = await mail("Forms-reactie 5", "Flow", "flow@ci-engineers.com", JSON.stringify(flowJson(5)));
    const o = { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "overig" }).fn };
    await faalBij("enquetes");
    await expect(service.verwerkEnqueteMail(m, o)).rejects.toThrow();
    await herstel("enquetes");
    expect(await service.verwerkEnqueteMail(m, o)).toBe(true);
    expect((await enquete(e.id))!.status).toBe("ingevuld");
    expect(await db.query.enqueteReacties.findFirst({ where: eq(enqueteReacties.externId, "5") })).toMatchObject({ enqueteId: e.id });
  });

  it("B-005: een al ingelezen maar losse reactie wordt bij opnieuw binnenkomen alsnog gekoppeld", async () => {
    const { e } = await borisBijVhb();
    await db.insert(enqueteReacties).values({ soort: "medewerker", formId: M.id, externId: "6", ingediendOp: new Date("2026-11-20T10:15:00Z"), naam: "Erik Smit", organisatie: "VHB", medewerkerTekst: "Boris Prins", bron: "flow" });
    const ruw = reacties.parseFlowMail("Forms-reactie 6", JSON.stringify(flowJson(6)), [M, J])!;
    const uit = await service.verwerkReactie(reacties.bouwReactie(ruw.def, ruw.ruw), "medewerker", "flow", { database: db });
    expect(uit.enqueteId).toBe(e.id);
    expect((await enquete(e.id))!.status).toBe("ingevuld");
    expect(await db.query.enqueteReacties.findMany()).toHaveLength(1);
  });

  it("B-017: een half toegepast antwoord wordt bij opnieuw verwerken één keer toegepast", async () => {
    const { e } = await borisBijVhb();
    const m = await mail("RE: Hoe bevalt Boris Prins? (A10)", "Erik Smit", "e.smit@vhb.nl", "Mail Sanne (s.devries@vhb.nl)");
    const o = { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "andere_persoon", naam: "Sanne de Vries", email: "s.devries@vhb.nl", toelichting: "Verwijst naar Sanne." }).fn };
    await faalBij("acties");
    await expect(service.verwerkEnqueteMail(m, o)).rejects.toThrow();
    await herstel("acties");
    expect((await enquete(e.id))!.status).toBe("verstuurd");
    expect(await service.verwerkEnqueteMail(m, o)).toBe(true);
    const na = await enquete(e.id);
    expect(na!.status).toBe("andere_persoon");
    expect(na!.logboek.filter((l) => l.tekst.includes("verwijst naar"))).toHaveLength(1);
    expect(na!.actie!.omschrijving!.split("Doorverwezen").length - 1).toBe(1);
  });

  it("B-006: een gecorrigeerde startdatum geeft geen tweede uitnodiging; ronde en vervaldatum schuiven mee", async () => {
    const k = await klant("Alfa Bouw");
    const anna = await medewerker("Anna Bos");
    const i = await inzet(anna.id, k.id, { start: "2026-10-01" });
    expect((await service.syncEnquetes(settings, { today: "2026-10-28", database: db })).aangemaakt).toBe(1);
    await db.update(inzetten).set({ startdatum: "2026-10-06" }).where(eq(inzetten.id, i.id));
    expect((await service.syncEnquetes(settings, { today: "2026-10-31", database: db })).aangemaakt).toBe(0);
    const lijst = await db.query.enquetes.findMany({ where: eq(enquetes.inzetId, i.id), with: { actie: true } });
    expect(lijst).toHaveLength(1);
    expect(lijst[0]).toMatchObject({ ronde: "2026-11-06", dedupeKey: `medewerker:${i.id}:r0` });
    expect(lijst[0].actie!.vervaldatum).toBe("2026-11-06");
  });

  it("B-006: een bestaande uitnodiging met een sleutel in de oude vorm (datum) geeft geen dubbele", async () => {
    const k = await klant("Alfa Bouw");
    const anna = await medewerker("Anna Bos");
    const i = await inzet(anna.id, k.id, { start: "2026-10-06" });
    await db.insert(enquetes).values({ soort: "medewerker", dedupeKey: `medewerker:${i.id}:2026-11-01`, ronde: "2026-11-01", inzetId: i.id, klantId: k.id, medewerkerId: anna.id });
    expect((await service.syncEnquetes(settings, { today: "2026-10-31", database: db })).aangemaakt).toBe(0);
    const lijst = await db.query.enquetes.findMany({ where: eq(enquetes.inzetId, i.id) });
    expect(lijst).toHaveLength(1);
    expect(lijst[0].ronde).toBe("2026-11-06");
  });

  it("B-008: bestaat de actie al (dedupe), dan wordt de uitnodiging eraan gekoppeld", async () => {
    const k = await klant("Alfa Bouw");
    const anna = await medewerker("Anna Bos");
    const i = await inzet(anna.id, k.id, { start: "2026-10-01" });
    const [a] = await db
      .insert(acties)
      .values({ soort: "tevredenheid_medewerker", titel: "Klanttevredenheid Anna", vervaldatum: "2026-11-01", dedupeKey: `tevredenheid:medewerker:${i.id}:r0`, inzetId: i.id, klantId: k.id })
      .returning();
    expect((await service.syncEnquetes(settings, { today: "2026-10-28", database: db })).aangemaakt).toBe(1);
    expect((await db.query.enquetes.findFirst({ where: eq(enquetes.inzetId, i.id) }))!.actieId).toBe(a.id);
  });

  it("B-009: actie afronden/negeren zet de uitnodiging op overgeslagen; heropenen zet hem terug; ingevuld blijft ingevuld", async () => {
    const k = await klant("Alfa Bouw");
    const anna = await medewerker("Anna Bos");
    const i = await inzet(anna.id, k.id);
    const klaar = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: anna.id, onderwerp: null, status: "klaar", actieStatus: "open" });
    await db.update(acties).set({ status: "afgerond" }).where(eq(acties.id, klaar.actie.id));
    await service.volgActieStatus(klaar.actie.id, "afgerond", db);
    expect((await enquete(klaar.id))!.status).toBe("overgeslagen");
    await db.update(acties).set({ status: "open" }).where(eq(acties.id, klaar.actie.id));
    await service.volgActieStatus(klaar.actie.id, "open", db);
    expect((await enquete(klaar.id))!.status).toBe("klaar");

    const verstuurd = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: anna.id, onderwerp: "x", status: "verstuurd" });
    await service.volgActieStatus(verstuurd.actie.id, "genegeerd", db);
    expect((await enquete(verstuurd.id))!.status).toBe("overgeslagen");
    await service.volgActieStatus(verstuurd.actie.id, "open", db);
    expect((await enquete(verstuurd.id))!.status).toBe("verstuurd");

    const ingevuld = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: anna.id, onderwerp: "y", status: "ingevuld", actieStatus: "afgerond" });
    await service.volgActieStatus(ingevuld.actie.id, "open", db);
    expect((await enquete(ingevuld.id))!.status).toBe("ingevuld");
    // Na heropenen opnieuw versturen: blijft ingevuld, en wordt dus ook nooit "geen reactie".
    await db.update(acties).set({ status: "verstuurd", herinneringen: 1, opvolgenOp: "2026-11-01" }).where(eq(acties.id, ingevuld.actie.id));
    await service.enqueteNaVersturen(ingevuld.actie.id, { aan: ["a@alfa.nl"], onderwerp: "y", verstuurd: true }, db);
    expect((await enquete(ingevuld.id))!.status).toBe("ingevuld");
    await service.syncEnquetes(settings, { today: "2026-12-30", database: db });
    expect((await enquete(ingevuld.id))!.status).toBe("ingevuld");
  });

  it("B-009: een op de Acties-pagina genegeerde actie laat de uitnodiging niet open (ook via de dagelijkse sync)", async () => {
    const k = await klant("Alfa Bouw");
    const anna = await medewerker("Anna Bos");
    const i = await inzet(anna.id, k.id);
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: anna.id, onderwerp: null, status: "klaar", actieStatus: "genegeerd" });
    await service.syncEnquetes(settings, { today: "2026-11-02", database: db });
    expect((await enquete(e.id))!.status).toBe("overgeslagen");
  });

  it("B-092: een overgeslagen uitnodiging is terug te zetten", async () => {
    const k = await klant("Alfa Bouw");
    const e = await uitnodiging({ soort: "jaarlijks", klantId: k.id, onderwerp: null, status: "overgeslagen", actieStatus: "genegeerd", verstuurdOp: null });
    await service.zetUitnodigingTerug(e.id, db);
    const na = await enquete(e.id);
    expect(na!.status).toBe("klaar");
    expect(na!.actie!.status).toBe("open");
    expect(na!.logboek.at(-1)!.tekst).toContain("Teruggezet");
  });

  it("B-010: doorverwijzing zonder e-mailadres: andere_persoon, teller op 0, gewone uitnodiging en geen voortijdige 'geen reactie'", async () => {
    const { e } = await borisBijVhb();
    await db.update(acties).set({ herinneringen: 1 }).where(eq(acties.id, e.actie.id));
    const m = await mail("RE: Hoe bevalt Boris Prins? (A10)", "Erik Smit", "e.smit@vhb.nl", "Kees Jansen is de projectleider.");
    await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "andere_persoon", naam: "Kees Jansen", toelichting: "Kees Jansen is de projectleider." }).fn });
    const na = await enquete(e.id);
    expect(na!.status).toBe("andere_persoon");
    expect(na!.actie).toMatchObject({ status: "open", herinneringen: 0 });
    const c = await service.maakEnqueteConcept(e.actie.id, { settings, dagdeel: "middag", herinnering: true, database: db });
    expect(c.body).not.toContain("herinnering");
    // De gebruiker vult kees@ in en verstuurt (saveConcept telt dat als tweede mail): geen herinnering.
    await db.update(acties).set({ status: "verstuurd", herinneringen: 1, opvolgenOp: "2026-11-25" }).where(eq(acties.id, e.actie.id));
    await service.enqueteNaVersturen(e.actie.id, { aan: ["kees@vhb.nl"], onderwerp: "Hoe bevalt Boris Prins? (A10)", verstuurd: true }, db);
    expect((await enquete(e.id))!.actie!.herinneringen).toBe(0);
    await service.syncEnquetes(settings, { today: "2026-11-26", database: db });
    expect((await enquete(e.id))!.status).toBe("verstuurd");
  });

  it("B-032: 'doorgestuurd' na een herinnering: teller op 0 en geen 'geen reactie' zonder herinnering aan de nieuwe persoon", async () => {
    const { e } = await borisBijVhb();
    await db.update(acties).set({ herinneringen: 1 }).where(eq(acties.id, e.actie.id));
    const m = await mail("RE: Hoe bevalt Boris Prins? (A10)", "Erik Smit", "e.smit@vhb.nl", "Doorgestuurd naar Sanne.");
    await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "doorgestuurd", naam: "Sanne de Vries", email: "s.devries@vhb.nl" }).fn });
    const na = await enquete(e.id);
    expect(na!.status).toBe("andere_persoon");
    expect(na!.ontvangerEmail).toBe("s.devries@vhb.nl");
    expect(na!.actie!.herinneringen).toBe(0);
    await service.syncEnquetes(settings, { today: "2027-01-31", database: db });
    expect((await enquete(e.id))!.status).not.toBe("geen_reactie");
    const c = await service.maakEnqueteConcept(e.actie.id, { settings, dagdeel: "middag", herinnering: true, database: db });
    expect(c.body).not.toContain("herinnering");
  });

  it("B-025: een vraag na een herinnering zet de actie terug op open met de notitie vooraan, zonder 'geen reactie' de volgende dag", async () => {
    const { e } = await borisBijVhb();
    await db.update(acties).set({ herinneringen: 1, opvolgenOp: "2026-11-30" }).where(eq(acties.id, e.actie.id));
    const m = await mail("RE: Hoe bevalt Boris Prins? (A10)", "Erik Smit", "e.smit@vhb.nl", "Mag ik hem na mijn vakantie invullen?");
    await service.verwerkEnqueteMail(m, { database: db, settings, internDomein: INTERN, classificeer: stub({ uitkomst: "overig", toelichting: "Vraagt of het na de vakantie mag." }).fn });
    const na = await enquete(e.id);
    expect(na!.actie!.status).toBe("open");
    expect(na!.actie!.omschrijving!.startsWith("Reactie ontvangen")).toBe(true);
    expect(na!.actie!.opvolgenOp).not.toBe(new Date().toISOString().slice(0, 10));
    await service.syncEnquetes(settings, { today: "2026-12-15", database: db });
    expect((await enquete(e.id))!.status).toBe("verstuurd");
  });

  it("B-014: 'Verstuurd vanuit Outlook' legt de verzending vast, voor elke actiesoort", async () => {
    const { verzendingVastleggen } = await import("@/lib/acties/verzending");
    const k = await klant("Alfa Bouw");
    const [verlenging] = await db.insert(acties).values({ soort: "verlenging_uitvragen", titel: "Verlenging", vervaldatum: "2026-11-30", klantId: k.id, status: "conceptmail_klaar" }).returning();
    const [concept] = await db.insert(emailsUit).values({ actieId: verlenging.id, aan: "a@alfa.nl", onderwerp: "Verlenging", body: "tekst", status: "in_outlook" }).returning();
    await verzendingVastleggen({ actieId: verlenging.id, mailId: concept.id, aan: ["a@alfa.nl"], onderwerp: "Verlenging", opvolgenNaDagen: 14, today: "2026-11-11" }, db);
    expect(await db.query.emailsUit.findFirst({ where: eq(emailsUit.id, concept.id) })).toMatchObject({ status: "verstuurd" });
    expect(await db.query.acties.findFirst({ where: eq(acties.id, verlenging.id) })).toMatchObject({ status: "verstuurd", opvolgenOp: "2026-11-25", herinneringen: 0 });

    const jan = await medewerker("Jan Smit");
    const i = await inzet(jan.id, k.id);
    const e = await uitnodiging({ klantId: k.id, inzetId: i.id, medewerkerId: jan.id, onderwerp: null, status: "klaar", actieStatus: "conceptmail_klaar" });
    const [c2] = await db.insert(emailsUit).values({ actieId: e.actie.id, aan: "anna@alfa.nl", onderwerp: "Hoe bevalt Jan Smit?", body: "tekst", status: "in_outlook" }).returning();
    await verzendingVastleggen({ actieId: e.actie.id, mailId: c2.id, aan: ["anna@alfa.nl"], onderwerp: "Hoe bevalt Jan Smit?", opvolgenNaDagen: 14, today: "2026-11-11" }, db);
    expect(await enquete(e.id)).toMatchObject({ status: "verstuurd", onderwerp: "Hoe bevalt Jan Smit?", ontvangerEmail: "anna@alfa.nl" });
  });

  it("B-018: een later gekozen projectleider wordt bij het concept de ontvanger (uitnodiging, actietekst en overzicht)", async () => {
    const k = await klant("Bouwcombinatie Nieuw-Zuid", [{ naam: "Johan Huizer", email: "j.huizer@mobilis.nl", rol: null }], ["Mobilis"]);
    const paul = await medewerker("Paul de Groot");
    const i = await inzet(paul.id, k.id, { start: "2026-10-01" });
    await service.syncEnquetes(settings, { today: "2026-10-28", database: db });
    const e = (await db.query.enquetes.findFirst({ where: eq(enquetes.inzetId, i.id), with: { actie: true } }))!;
    expect(e.ontvangerEmail).toBeNull();
    expect(e.actie!.omschrijving).toContain("Nog geen projectleider bekend");

    await db.update(inzetten).set({ enqueteContactpersoonId: k.contacten[0].id }).where(eq(inzetten.id, i.id));
    const overzicht = await service.enqueteOverzicht(db);
    expect(overzicht.uitnodigingen.find((u) => u.id === e.id)!.ontvangerActueel).toMatchObject({ naam: "Johan Huizer", email: "j.huizer@mobilis.nl" });

    const c = await service.maakEnqueteConcept(e.actieId!, { settings, dagdeel: "ochtend", herinnering: false, database: db });
    expect(c.aan).toBe("j.huizer@mobilis.nl");
    expect(c.body).toContain("Goedemorgen Johan,");
    const na = await enquete(e.id);
    expect(na).toMatchObject({ ontvangerNaam: "Johan Huizer", ontvangerEmail: "j.huizer@mobilis.nl", contactpersoonId: k.contacten[0].id });
    expect(na!.actie!.omschrijving).toContain("Ontvanger: Johan Huizer");
    expect(na!.actie!.omschrijving).not.toContain("Nog geen projectleider bekend");
  });

  it("B-088: de aanhef wisselt mee met de ontvanger, alleen als die nog exact de vorige naam heeft", () => {
    const body = "Goedemiddag Erik,\n\nBoris werkt nu ruim een maand bij jullie.";
    expect(mailMod.pasAanhefAan(body, "Erik Smit", "Sanne de Vries").split("\n")[0]).toBe("Goedemiddag Sanne,");
    expect(mailMod.pasAanhefAan(body, "Erik Smit", "Sanne de Vries").split("\n").slice(1).join("\n")).toBe(body.split("\n").slice(1).join("\n"));
    expect(mailMod.pasAanhefAan("Hoi Erik,\n\nx", "Erik Smit", "Sanne de Vries")).toBe("Hoi Erik,\n\nx");
    expect(mailMod.pasAanhefAan("Goedemiddag Kees,\n\nx", "Erik Smit", "Sanne de Vries")).toBe("Goedemiddag Kees,\n\nx");
    expect(mailMod.pasAanhefAan("Goedemorgen Erik,\nx", "Erik Smit", "S. de Vries")).toBe("Beste,\nx");
  });
});

// ---------------------------------------------------------------------------
// Blok 5: invoer en klein
// ---------------------------------------------------------------------------

describe("blok 5: invoer en klein", () => {
  const XLSX = () => import("xlsx");
  /** Excel-export zoals Forms hem maakt: ID, begin- en eindtijd, e-mail, naam en dan één kolom per vraag. */
  async function excel(def: typeof M, rijen: Array<{ id: unknown; tijd: unknown; waarden: Record<string, unknown> }>) {
    const X = await XLSX();
    const kop = ["ID", "Begintijd", "Tijd van voltooien", "E-mail", "Naam", ...def.vragen.map((v) => v.titel)];
    const data = rijen.map((r) => [r.id, r.tijd, r.tijd, "anonymous", "", ...def.vragen.map((v) => r.waarden[v.id] ?? null)]);
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([kop, ...data]), "Blad1");
    return X.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  }

  it("B-004: de jaarlijkse datum wordt echt gecontroleerd; 29 februari wordt 28 februari en de planning gooit nooit", async () => {
    const s = await import("@/lib/settings-schema");
    expect(s.maandDagUitInvoer("15", "1")).toEqual({ ok: true, waarde: "01-15" });
    expect(s.maandDagUitInvoer("29", "2")).toEqual({ ok: true, waarde: "02-28" });
    const fout = s.maandDagUitInvoer("31", "4");
    expect(fout.ok).toBe(false);
    expect(!fout.ok && fout.fout).toMatch(/april heeft geen 31 dagen/i);
    expect(s.maandDagUitInvoer("", "1").ok).toBe(false);
    expect(s.maandDagUitInvoer("40", "13").ok).toBe(false);
    expect(s.SettingsSchema.parse({ tevredenheidJaarlijksDatum: "02-29" }).tevredenheidJaarlijksDatum).toBe("02-28");
    expect(s.SettingsSchema.parse({ tevredenheidJaarlijksDatum: "13-40" }).tevredenheidJaarlijksDatum).toBe("01-15");

    const { planEnquetes } = await import("@/lib/tevredenheid/planning");
    const inzet = { id: "i1", medewerkerId: "m1", medewerkerNaam: "Anna", klantId: "k1", klantNaam: "Alfa", projectNaam: null, status: "actief", startdatum: "2026-02-01", einddatum: null, einddatumType: "einde_opdracht", actiehouderUserId: null };
    const v = planEnquetes([inzet], { today: "2027-02-25", jaarlijksDatum: "02-29" });
    expect(v.find((x) => x.soort === "jaarlijks")?.ronde).toBe("2027-02-28");
    expect(v.some((x) => x.soort === "medewerker")).toBe(true);
    expect(() => planEnquetes([inzet], { today: "2027-01-10", jaarlijksDatum: "13-40" })).not.toThrow();
    expect(planEnquetes([inzet], { today: "2027-01-10", jaarlijksDatum: "13-40" }).find((x) => x.soort === "jaarlijks")?.ronde).toBe("2027-01-15");
  });

  it("B-016: aanbeveling alleen 0–10 en sterren alleen 1–5; daarbuiten leeg, en de Excel-import gaat door", async () => {
    const r = reacties.bouwReactie(M, { formId: M.id, externId: "x", ingediendOp: null, waarden: { [vraag("Begrijpt")]: "7", [vraag("Is de analyse")]: "4", [vraag("Komt de medewerker")]: 120, [vraag("Aanbeveling")]: "11" } });
    expect(r.gemiddelde).toBe(4);
    expect(r.nps).toBeNull();
    expect(r.antwoorden.find((a) => a.vraag.startsWith("Begrijpt"))?.antwoord).toBeNull();
    expect(reacties.bouwReactie(M, { formId: M.id, externId: "y", ingediendOp: null, waarden: { [vraag("Aanbeveling")]: "-1" } }).nps).toBeNull();
    expect(reacties.bouwReactie(M, { formId: M.id, externId: "z", ingediendOp: null, waarden: { [vraag("Aanbeveling")]: "0" } }).nps).toBe(0);

    const buf = await excel(M, [
      { id: 1, tijd: "11/20/2026 10:15:00 AM", waarden: { [vraag("Uw naam")]: "A", [vraag("Begrijpt")]: 150, [vraag("Is de analyse")]: 150, [vraag("Komt de medewerker")]: 150, [vraag("Aanbeveling")]: 99 } },
      { id: 2, tijd: "11/20/2026 11:15:00 AM", waarden: { [vraag("Uw naam")]: "B", [vraag("Begrijpt")]: 4 } },
    ]);
    const uit = await service.importeerExcel(buf, settings, db);
    expect(uit.nieuw).toBe(2);
  });

  it("B-030: de JSON in de flow-mail wordt gevonden ondanks accolades in de handtekening, tekst ervoor en harde regelafbrekingen", () => {
    const json = { responseId: 12, [vraag("Uw naam")]: "Sanne", [vraag("Wat ging goed")]: "Snel {ingewerkt}", [vraag("Begrijpt")]: "5" };
    const metHandtekening = `Beste {naam},\n${JSON.stringify(json)}\n\nMet vriendelijke groet,\n{Ingenieurs}`;
    expect(reacties.parseFlowMail("Forms-reactie 12", metHandtekening, [M, J])?.ruw.waarden[vraag("Uw naam")]).toBe("Sanne");
    const afgebroken = JSON.stringify(json).replace("Snel {ingewerkt}", "Snel\r\n{ingewerkt}");
    expect(reacties.parseFlowMail("Forms-reactie 12", afgebroken, [M, J])?.ruw.waarden[vraag("Wat ging goed")]).toBe("Snel\n{ingewerkt}");
  });

  it("B-020: antwoord-ID uit het onderwerp zonder haakjes/hekje; terugval-ID onafhankelijk van de sleutelvolgorde", () => {
    const zonderId = { submitDate: "2026-11-20T10:15:00Z", [vraag("Uw naam")]: "Sanne", [vraag("Begrijpt")]: "5" };
    expect(reacties.parseFlowMail("Forms-reactie (12)", JSON.stringify(zonderId), [M, J])?.ruw.externId).toBe("12");
    expect(reacties.parseFlowMail("Forms-reactie #12", JSON.stringify(zonderId), [M, J])?.ruw.externId).toBe("12");
    const a = reacties.parseFlowMail("Forms-reactie", JSON.stringify(zonderId), [M, J])!.ruw.externId;
    const omgekeerd = Object.fromEntries(Object.entries(zonderId).reverse());
    const b = reacties.parseFlowMail("Forms-reactie", JSON.stringify(omgekeerd, null, 2), [M, J])!.ruw.externId;
    expect(a).toMatch(/^sha-/);
    expect(b).toBe(a);
  });

  it("B-020: dezelfde reactie via Excel en via de flow wordt als dubbel herkend", async () => {
    const buf = await excel(M, [{ id: 7, tijd: "20-11-2026 10:15:20", waarden: { [vraag("Uw naam")]: "Nancy Hage", [vraag("Begrijpt")]: 4 } }]);
    expect((await service.importeerExcel(buf, settings, db)).nieuw).toBe(1);
    const flow = reacties.parseFlowMail("Forms-reactie", JSON.stringify({ submitDate: "2026-11-20T09:15:45Z", [vraag("Uw naam")]: "Nancy Hage", [vraag("Begrijpt")]: "4" }), [M, J])!;
    const uit = await service.verwerkReactie(reacties.bouwReactie(flow.def, flow.ruw), "medewerker", "flow", { database: db });
    expect(uit.dubbel).toBe(true);
    expect(await db.query.enqueteReacties.findMany()).toHaveLength(1);
  });

  it("B-037/B-021: Excel-tijden als tekst (VS en NL) en als serieel getal; zonder zone in Nederlandse tijd", () => {
    expect(reacties.leesTijd("11/20/2026 10:15:00 AM")?.toISOString()).toBe("2026-11-20T09:15:00.000Z");
    expect(reacties.leesTijd("11/20/2026 1:05:00 PM")?.toISOString()).toBe("2026-11-20T12:05:00.000Z");
    expect(reacties.leesTijd("20-11-2026 10:15")?.toISOString()).toBe("2026-11-20T09:15:00.000Z");
    expect(reacties.leesTijd("1-7-2026 10:00:00")?.toISOString()).toBe("2026-07-01T08:00:00.000Z");
    const serieel = (Date.UTC(2026, 10, 20) - Date.UTC(1899, 11, 30)) / 86_400_000 + (10 * 60 + 15) / 1440;
    expect(reacties.leesTijd(serieel)?.toISOString()).toBe("2026-11-20T09:15:00.000Z");
    expect(reacties.leesTijd("2026-11-20T10:15:00Z")?.toISOString()).toBe("2026-11-20T10:15:00.000Z");
    expect(reacties.leesTijd("2026-11-20 10:15")?.toISOString()).toBe("2026-11-20T09:15:00.000Z");
    expect(reacties.leesTijd("geen datum")).toBeNull();
  });

  it("B-035: begroeting met de voornaam uit 'Achternaam, Voornaam' en 's avonds Goedenavond", async () => {
    const { voornaam } = await import("@/lib/tevredenheid/planning");
    expect(voornaam("Hage, Nancy")).toBe("Nancy");
    const m = mailMod.enqueteMail({ soort: "jaarlijks", ontvangerNaam: "Hage, Nancy", jaar: 2027, link: "x", dagdeel: "avond" });
    expect(m.body.split("\n")[0]).toBe("Goedenavond Nancy,");
  });

  it("B-090: de uitleg over vooraf invullen klopt met de instelling in Forms", () => {
    expect(mailMod.prefillUitleg("medewerker", false)).toBe(
      "De link opent het formulier leeg: de klant typt zelf de naam van de medewerker en het project. Zet in Forms 'vooraf ingevulde antwoorden' aan om dat te voorkomen (zie Klanttevredenheid).",
    );
    expect(mailMod.prefillUitleg("medewerker", true)).toMatch(/vult .*medewerker.* in/);
    expect(mailMod.prefillUitleg("jaarlijks", true)).not.toContain("medewerker");
  });

  it("B-094: de import meldt wat niet te koppelen was, en de overzichten tellen alleen herkende medewerkers/klanten", async () => {
    const k = await klant("Van Hattum en Blankevoort", [], ["VHB"]);
    const boris = await medewerker("Boris Prins");
    await inzet(boris.id, k.id, { start: "2025-01-01" });
    const buf = await excel(M, [
      { id: 1, tijd: "3/1/2025 10:00:00 AM", waarden: { [vraag("Uw naam")]: "Erik", [vraag("Uw organisatie")]: "VHB", [vraag("Medewerker die u beoordeelt")]: "Boris Prins", [vraag("Begrijpt")]: 4 } },
      { id: 2, tijd: "3/1/2025 11:00:00 AM", waarden: { [vraag("Uw naam")]: "X", [vraag("Uw organisatie")]: "Onbekende Bouw BV", [vraag("Medewerker die u beoordeelt")]: "Onbekende Medewerker", [vraag("Begrijpt")]: 2 } },
    ]);
    const uit = await service.importeerExcel(buf, settings, db);
    expect(uit).toMatchObject({ totaal: 2, nieuw: 2, nietGekoppeld: 1 });
    const { reacties: rijen } = await service.enqueteOverzicht(db);
    const perMedewerker = service.samenvattingMetNietHerkend(rijen, (r) => r.medewerker?.naam ?? null);
    expect(perMedewerker.rijen.map((r) => r.naam)).toEqual(["Boris Prins"]);
    expect(perMedewerker.nietHerkend).toBe(1);
    const perKlant = service.samenvattingMetNietHerkend(rijen, (r) => r.klant?.naam ?? null);
    expect(perKlant.rijen.map((r) => r.naam)).toEqual(["Van Hattum en Blankevoort"]);
    expect(perKlant.nietHerkend).toBe(1);
  });
});

describe("B-011: inzet verhuist naar een andere klant", () => {
  it("open uitnodiging en actie gaan mee, de projectleider van de oude klant wordt gewist", async () => {
    const { verhuisContractNaarKlant } = await import("@/lib/contracts/verhuis");
    const a = await klant("Alfa Bouw", [{ naam: "Anna Alfa", email: "anna@alfa.nl", rol: "Projectleider" }]);
    const b = await klant("Beta Bouw");
    const [contract] = await db.insert(schema.contracten).values({ nummer: "C-1", klantId: a.id }).returning();
    const jan = await medewerker("Jan Smit");
    const i = await inzet(jan.id, a.id);
    await db.update(inzetten).set({ contractId: contract.id, enqueteContactpersoonId: a.contacten[0].id }).where(eq(inzetten.id, i.id));
    const klaar = await uitnodiging({ klantId: a.id, inzetId: i.id, medewerkerId: jan.id, onderwerp: null, status: "klaar", actieStatus: "open", ontvangerNaam: "Anna Alfa", ontvangerEmail: "anna@alfa.nl" });
    await db.transaction((tx) => verhuisContractNaarKlant(tx, contract, b.id));
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.enqueteContactpersoonId).toBeNull();
    const na = await enquete(klaar.id);
    expect(na).toMatchObject({ klantId: b.id, ontvangerEmail: null, contactpersoonId: null });
    expect(na!.actie!.klantId).toBe(b.id);
  });
});
