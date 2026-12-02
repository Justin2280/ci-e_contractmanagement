import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { contactpersonen, contracten, inzetten, klanten, medewerkers } = await import("@/lib/db/schema");
const { listInzetten } = await import("@/lib/queries/inzetten");

describe("zoeken in Inzetten (B-099)", () => {
  beforeAll(async () => {
    await runMigrations(db);
    const [nz] = await db.insert(klanten).values({ naam: "Bouwcombinatie Nieuw-Zuid", naamGenormaliseerd: "bouwcombinatie nieuw zuid" }).returning();
    const [vhb] = await db.insert(klanten).values({ naam: "Van Hattum en Blankevoort", naamGenormaliseerd: "van hattum en blankevoort" }).returning();
    const [nancy] = await db.insert(contactpersonen).values({ klantId: vhb.id, naam: "Nancy Hage" }).returning();
    const [c] = await db.insert(contracten).values({ nummer: "21116-037C", klantId: nz.id }).returning();
    const [paul] = await db.insert(medewerkers).values({ naam: "Paul van Apeldoorn", naamGenormaliseerd: "apeldoorn p" }).returning();
    const [boris] = await db.insert(medewerkers).values({ naam: "Boris Prins", naamGenormaliseerd: "prins b" }).returning();
    const [andre] = await db.insert(medewerkers).values({ naam: "Andre Epker", naamGenormaliseerd: "epker a" }).returning();
    await db.insert(inzetten).values([
      { medewerkerId: paul.id, klantId: nz.id, contractId: c.id, status: "actief", einddatumType: "einde_opdracht" },
      { medewerkerId: boris.id, klantId: vhb.id, contactpersoonId: nancy.id, status: "actief", einddatumType: "einde_opdracht" },
      { medewerkerId: andre.id, klantId: vhb.id, contractnummerTekst: "JOB161110", status: "actief", einddatumType: "einde_opdracht" },
    ]);
  });

  const namen = async (q: string) => (await listInzetten({ status: "alle", q })).map((i) => i.medewerker.naam).sort();

  it("vindt het nummer van het gekoppelde contract, ook een deel ervan", async () => {
    expect(await namen("21116-037C")).toEqual(["Paul van Apeldoorn"]);
    expect(await namen("21116")).toEqual(["Paul van Apeldoorn"]);
    expect(await namen("21116 037c")).toEqual(["Paul van Apeldoorn"]);
  });

  it("vindt het contractnummer als tekst, hoofdletterongevoelig", async () => {
    expect(await namen("job161110")).toEqual(["Andre Epker"]);
  });

  it("vindt de contactpersoon", async () => {
    expect(await namen("Nancy")).toEqual(["Boris Prins"]);
  });

  it("is ongevoelig voor streepjes en spaties", async () => {
    expect(await namen("nieuw zuid")).toEqual(["Paul van Apeldoorn"]);
    expect(await namen("nieuwzuid")).toEqual(["Paul van Apeldoorn"]);
    expect(await namen("Nieuw-Zuid")).toEqual(["Paul van Apeldoorn"]);
    expect(await namen("vanhattum")).toEqual(["Andre Epker", "Boris Prins"]);
  });

  it("vindt niets bij een onbekende term", async () => {
    expect(await namen("bestaat-niet")).toEqual([]);
  });
});
