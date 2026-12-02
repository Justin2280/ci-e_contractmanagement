import { beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

/**
 * B1-aanvulling: ook de inzetafspraak uit de Inbox en de (her)import van het Excel-overzicht schrijven het tarief alleen
 * nog via de historie (`legTariefVast`). Vaste datum van vandaag in alle aanroepen.
 */
const VANDAAG = "2026-12-02";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { emailsIn, inzetten, klanten, medewerkers, tarieven, users } = await import("@/lib/db/schema");
const { applyInzetafspraak } = await import("@/lib/review/apply-inzetafspraak");
const { VerlagingNietBevestigd } = await import("@/lib/review/verlaging");
const { importFactureerOverzicht } = await import("@/lib/excel/import");
import type { ApplyInzetafspraakPayload } from "@/lib/review/apply-inzetafspraak";

let userId: string;
let klantId: string;
let nr = 0;

const kopie = async (id: string) => {
  const i = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))!;
  return [i.tarief, i.tariefGeldigVanaf];
};
const historie = async (id: string) =>
  (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] })).map((t) => [t.geldigVanaf, t.bedrag, t.reden]);

async function medewerker(naam: string) {
  return (await db.insert(medewerkers).values({ naam, naamGenormaliseerd: `${naam.toLowerCase()} ${++nr}` }).returning())[0].id;
}
async function bestaandeInzet(o: { tarief: string | null; vanaf: string | null; historie?: Array<[string, string]> }) {
  const mId = await medewerker(`Afspraak Persoon ${++nr}`);
  const [i] = await db
    .insert(inzetten)
    .values({ medewerkerId: mId, klantId, status: "actief", einddatumType: "ntb", startdatum: "2025-01-01", tarief: o.tarief, tariefGeldigVanaf: o.vanaf })
    .returning();
  for (const [b, d] of o.historie ?? []) await db.insert(tarieven).values({ inzetId: i.id, bedrag: b, geldigVanaf: d, reden: "initieel", bron: "test" });
  return { inzetId: i.id, medewerkerId: mId };
}

async function afspraak(persoon: { medewerkerId: string | null; bestaandeInzetId: string | null; tarief: number; startdatum: string; verlagingAkkoord?: boolean; naam?: string }) {
  const [mail] = await db.insert(emailsIn).values({ graphMessageId: `afspraak-${++nr}`, classificatie: "inzetafspraak", verwerkstatus: "te_beoordelen" }).returning();
  const payload: ApplyInzetafspraakPayload = {
    emailId: mail.id,
    klantId,
    nieuweKlantNaam: null,
    project: { naam: null, code: null, locatie: null },
    contactpersoon: null,
    contractVolgtTekst: null,
    verwachtContractSoort: "inhuur",
    actiehouderUserId: userId,
    personen: [
      {
        naam: persoon.naam ?? "Afspraak Persoon",
        medewerkerId: persoon.medewerkerId,
        bestaandeInzetId: persoon.bestaandeInzetId,
        functie: "Modelleur",
        startdatum: persoon.startdatum,
        startdatumVoorlopig: false,
        einddatum: null,
        einddatumType: "ntb",
        inzetOmvang: null,
        tarief: persoon.tarief,
        opslag: null,
        opslagToelichting: null,
        overslaan: false,
        verlagingAkkoord: persoon.verlagingAkkoord,
      },
    ],
  };
  return applyInzetafspraak(payload, userId, db, { today: VANDAAG });
}

beforeAll(async () => {
  await runMigrations(db);
  userId = (await db.insert(users).values({ email: "j.deweert@ci-engineers.com", naam: "Justin" }).returning())[0].id;
  klantId = (await db.insert(klanten).values({ naam: "Excel Klant", naamGenormaliseerd: "excel klant" }).returning())[0].id;
});

describe("inzetafspraak uit de Inbox: tarief via de historie", () => {
  it("nieuwe inzet: het tarief wordt de beginregel per de startdatum", async () => {
    const mId = await medewerker("Nieuw Afspraak");
    const r = await afspraak({ medewerkerId: mId, bestaandeInzetId: null, tarief: 95.1, startdatum: "2027-01-04", naam: "Nieuw Afspraak" });
    const id = r.inzetIds[0];
    expect(await kopie(id)).toEqual(["95.10", "2027-01-04"]);
    expect(await historie(id)).toEqual([["2027-01-04", "95.10", "initieel"]]);
  });

  it("bestaande inzet, hoger tarief met een ingangsdatum in de toekomst: gepland, het huidige tarief blijft", async () => {
    const b = await bestaandeInzet({ tarief: "100.00", vanaf: "2025-01-01", historie: [["100.00", "2025-01-01"]] });
    const r = await afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 104, startdatum: "2027-01-01" });
    expect(await kopie(b.inzetId)).toEqual(["100.00", "2025-01-01"]);
    expect(await historie(b.inzetId)).toEqual([
      ["2025-01-01", "100.00", "initieel"],
      ["2027-01-01", "104.00", "verlenging"],
    ]);
    expect(r.tariefMeldingen.join(" ")).toMatch(/gepland/);
  });

  it("bestaande inzet, lager tarief: de server weigert het zonder akkoord (niets gewijzigd), met akkoord gaat het door", async () => {
    const b = await bestaandeInzet({ tarief: "100.00", vanaf: "2025-01-01", historie: [["100.00", "2025-01-01"]] });
    await expect(afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 90, startdatum: "2026-11-01" })).rejects.toThrow(/gaat omlaag/);
    expect(await kopie(b.inzetId)).toEqual(["100.00", "2025-01-01"]);
    expect(await historie(b.inzetId)).toEqual([["2025-01-01", "100.00", "initieel"]]);
    await afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 90, startdatum: "2026-11-01", verlagingAkkoord: true });
    expect(await kopie(b.inzetId)).toEqual(["90.00", "2026-11-01"]);
  });

  it("bestaande inzet, lager dan een tarief dat al gepland staat: de server weigert het zonder akkoord (hertest)", async () => {
    const b = await bestaandeInzet({ tarief: "100.00", vanaf: "2025-01-01", historie: [["100.00", "2025-01-01"]] });
    await db.insert(tarieven).values({ inzetId: b.inzetId, bedrag: "120.00", geldigVanaf: "2027-01-01", reden: "indexatie", bron: "test" });
    const fout = await afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 110, startdatum: "2027-06-01" }).catch((e) => e);
    expect(fout).toBeInstanceOf(VerlagingNietBevestigd);
    expect(fout.bij).toEqual({ soort: "persoon", index: 0 });
    expect(fout.message.replace(/\u00a0/g, " ")).toMatch(/van € 120,00 naar € 110,00 per 01-06-2027/);
    expect((await historie(b.inzetId)).length).toBe(2);
    await afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 110, startdatum: "2027-06-01", verlagingAkkoord: true });
    expect((await historie(b.inzetId)).map((r) => r[1])).toEqual(["100.00", "120.00", "110.00"]);
  });

  it("de afspraak vervroegt de start: de beginregel staat op de nieuwe startdatum, ook als hij er al stond (hertest)", async () => {
    for (const metRegel of [false, true]) {
      const mId = await medewerker(`Vervroegd ${metRegel}`);
      const [i] = await db.insert(inzetten).values({ medewerkerId: mId, klantId, status: "actief", einddatumType: "ntb", startdatum: "2026-12-23", tarief: "95.10" }).returning();
      if (metRegel) await db.insert(tarieven).values({ inzetId: i.id, bedrag: "95.10", geldigVanaf: "2026-12-23", reden: "initieel", bron: "test" });
      await afspraak({ medewerkerId: mId, bestaandeInzetId: i.id, tarief: 95.1, startdatum: "2026-11-02" });
      expect(await historie(i.id)).toEqual([["2026-11-02", "95.10", "initieel"]]);
      expect((await kopie(i.id))[0]).toBe("95.10");
    }
  });

  it("bestaande inzet die al afweek van zijn historie: de historie krijgt de regel, het tarief op de inzet blijft, en dat wordt gemeld", async () => {
    const b = await bestaandeInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01"]] });
    const r = await afspraak({ medewerkerId: b.medewerkerId, bestaandeInzetId: b.inzetId, tarief: 115, startdatum: "2026-11-01" });
    expect(await kopie(b.inzetId)).toEqual(["110.00", "2025-06-01"]);
    expect(await historie(b.inzetId)).toContainEqual(["2026-11-01", "115.00", "verlenging"]);
    expect(r.tariefMeldingen.join(" ")).toContain("klopte al niet met de historie");
  });
});

function rij(o: { medewerker: string; tarief: number | null; startdatum?: string }) {
  return {
    rij: 2,
    medewerker: o.medewerker,
    startdatum: o.startdatum ?? "2026-01-05",
    einddatum: "2029-12-31",
    einddatumType: "vast" as const,
    notitieD: null,
    contractnummer: null,
    tarief: o.tarief,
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
}
const bestand = (...rijen: ReturnType<typeof rij>[]) => ({ jaar: 2026, inzetten: rijen, periodes: [], waarschuwingen: [] });
const inzetVan = async (naam: string) => {
  const m = (await db.query.medewerkers.findFirst({ where: eq(medewerkers.naam, naam) }))!;
  return (await db.query.inzetten.findFirst({ where: and(eq(inzetten.medewerkerId, m.id)) }))!.id;
};

describe("(her)import van het Excel-overzicht: tarief alleen bij aanmaken", () => {
  it("nieuwe inzet: het tarief wordt de beginregel (bron Excel-import) en de kopie volgt daaruit", async () => {
    const r = await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Nieuw", tarief: 84.25 })), { today: VANDAAG });
    expect(r.inzetten).toBe(1);
    const id = await inzetVan("Import Nieuw");
    expect(await kopie(id)).toEqual(["84.25", "2026-01-05"]);
    expect(await historie(id)).toEqual([["2026-01-05", "84.25", "initieel"]]);
    expect((await db.query.tarieven.findFirst({ where: eq(tarieven.inzetId, id) }))!.bron).toBe("Excel-import");
  });

  it("herimport met een ander tarief: het bestaande tarief blijft, de historie blijft, en de afwijking wordt geteld", async () => {
    await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Her", tarief: 90 })), { today: VANDAAG });
    const id = await inzetVan("Import Her");
    const r = await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Her", tarief: 99 })), { today: VANDAAG });
    expect(await kopie(id)).toEqual(["90.00", "2026-01-05"]);
    expect(await historie(id)).toEqual([["2026-01-05", "90.00", "initieel"]]);
    expect(r.tariefAfwijkend).toBe(1);
    expect(r.waarschuwingen.join(" ")).toContain("1 tarief in het bestand wijkt af en is niet overgenomen");
    // Hetzelfde tarief: geen afwijking.
    expect((await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Her", tarief: 90 })), { today: VANDAAG })).tariefAfwijkend).toBe(0);
  });

  it("herimport bij een bestaande inzet zonder tarief: het tarief komt erbij via de historie", async () => {
    await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Leeg", tarief: null })), { today: VANDAAG });
    const id = await inzetVan("Import Leeg");
    expect(await kopie(id)).toEqual([null, null]);
    await importFactureerOverzicht(db, bestand(rij({ medewerker: "Import Leeg", tarief: 77 })), { today: VANDAAG });
    expect(await kopie(id)).toEqual(["77.00", "2026-01-05"]);
    expect(await historie(id)).toEqual([["2026-01-05", "77.00", "initieel"]]);
  });
});
