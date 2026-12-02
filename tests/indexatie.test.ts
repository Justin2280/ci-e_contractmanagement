import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// Het CBS-cijfer is bekend (K1: 4,6 %, K2: 5,0 %); zonder cijfer maakt de engine geen aanvraag-actie.
vi.mock("@/lib/indexatie/cbs", async (orig) => ({
  ...(await orig<typeof import("@/lib/indexatie/cbs")>()),
  cbsIndexcijfer: async (jaar: number, kwartaal = 2) => ({ jaar, kwartaal, periode: `${jaar}KW0${kwartaal}`, prijsindex: 100, jaarmutatie: kwartaal === 1 ? 4.6 : 5.0, bron: "test" }),
}));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { verwerkIndexatie, lopendeInzettenVanContract } = await import("@/lib/indexatie/verwerk");
const { indexeerBedrag } = await import("@/lib/indexatie/bereken");
const { runDailyRules, ververseIndexatieAanvraag } = await import("@/lib/rules/run");
const { acties, contracten, inzetten, klanten, medewerkers, users } = await import("@/lib/db/schema");
const { normalizeCompanyName, normalizePersonName } = await import("@/lib/normalize");

describe("indexeerBedrag", () => {
  it("rounds according to the contract clause", () => {
    expect(indexeerBedrag(92.6, 3)).toBe(95.38);
    expect(indexeerBedrag(92.6, 3, "halve_euro")).toBe(95.5);
    expect(indexeerBedrag(92.6, 3, "hele_euro")).toBe(95);
    expect(indexeerBedrag(114.6, 4.4)).toBe(119.64);
  });
});

describe("indexatie achteraf: aanvraag-actie en verwerking", () => {
  let userId: string;
  let contractId: string;
  let aanvullingId: string;
  let paul: string;
  let klaes: string;

  beforeAll(async () => {
    await runMigrations(db);
    userId = (await db.insert(users).values({ email: "j.deweert@ci-engineers.com", naam: "Justin" }).returning())[0].id;
    const [k] = await db.insert(klanten).values({ naam: "Bouwcombinatie Nieuw-Zuid", naamGenormaliseerd: normalizeCompanyName("Bouwcombinatie Nieuw-Zuid"), aliassen: ["Mobilis"] }).returning();
    const [c] = await db
      .insert(contracten)
      .values({
        nummer: "21116-037C",
        soort: "overeenkomst_van_opdracht",
        klantId: k.id,
        startdatum: "2022-07-01",
        einddatumType: "einde_opdracht",
        indexatie: "jaarlijks_cbs",
        indexatieMoment: "01-01",
        indexatieWijze: "achteraf_correctie",
        indexatieToelichting: "CBS 7112 (voorheen 71121)",
      })
      .returning();
    contractId = c.id;
    const [ca] = await db.insert(contracten).values({ nummer: "21116-037Ca", soort: "nadere_overeenkomst", klantId: k.id, parentContractId: c.id, startdatum: "2024-01-01", einddatumType: "einde_opdracht" }).returning();
    aanvullingId = ca.id;
    const [m1] = await db.insert(medewerkers).values({ naam: "Paul van Apeldoorn", naamGenormaliseerd: normalizePersonName("Paul van Apeldoorn") }).returning();
    const [m2] = await db.insert(medewerkers).values({ naam: "Klaes van Dulst", naamGenormaliseerd: normalizePersonName("Klaes van Dulst") }).returning();
    paul = (await db.insert(inzetten).values({ medewerkerId: m1.id, klantId: k.id, contractId, status: "actief", einddatumType: "einde_opdracht", tarief: "92.60", tariefGeldigVanaf: "2025-01-01", actiehouderUserId: userId }).returning())[0].id;
    klaes = (await db.insert(inzetten).values({ medewerkerId: m2.id, klantId: k.id, contractId: aanvullingId, status: "actief", einddatumType: "einde_opdracht", tarief: "114.60", tariefGeldigVanaf: "2025-01-01" }).returning())[0].id;
  });

  it("the daily rules create one aanvraag-actie for the contract in September", async () => {
    const r1 = await runDailyRules({ today: "2026-09-10" });
    expect(r1.aangemaakt).toBeGreaterThanOrEqual(1);
    const open = await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "indexatie_aanvragen") });
    expect(open).toHaveLength(1);
    expect(open[0].dedupeKey).toBe(`indexatie_aanvragen:${contractId}:2026`);
    expect(open[0].contractId).toBe(contractId);
    // Idempotent
    await runDailyRules({ today: "2026-09-11" });
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "indexatie_aanvragen") })).toHaveLength(1);
    // Ook de inzet op de aanvulling hoort bij dit contract
    const lopend = await lopendeInzettenVanContract(contractId);
    expect(lopend.map((i) => i.id).sort()).toEqual([paul, klaes].sort());
  });

  it("verwerken zet nieuwe tarieven met historie, sluit de aanvraag en maakt een correctie-actie", async () => {
    const aanvraag = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.soort, "indexatie_aanvragen") }))!;
    const r = await verwerkIndexatie(
      { contractId, actieId: aanvraag.id, percentage: 3, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [paul, klaes], akkoordOp: "2026-11-17", toelichting: "CBS 7112" },
      userId,
      db,
      { today: "2026-11-18" },
    );
    expect(r.resultaat.map((x) => x.naar)).toEqual([95.38, 118.04]);
    expect(r.correctieActieId).toBeTruthy();

    const p = (await db.query.inzetten.findFirst({ where: (i, { eq }) => eq(i.id, paul), with: { tarieven: true } }))!;
    expect(p.tarief).toBe("95.38");
    expect(p.tariefGeldigVanaf).toBe("2026-01-01");
    expect(p.tarieven.some((t) => t.reden === "indexatie" && t.bedrag === "95.38" && (t.bron ?? "").includes("3%"))).toBe(true);

    expect((await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, aanvraag.id) }))!.status).toBe("afgerond");
    const correctie = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.soort, "indexatie_verwerken") }))!;
    expect(correctie.contractId).toBe(contractId);
    expect(correctie.titel).toContain("3%");
    // B-043: dezelfde correctieperiode als het verzoek (t/m de laatst afgesloten periode), niet de ISO-week van vandaag (47).
    expect(correctie.omschrijving).toContain("t/m week 44 (periode 11, afgesloten 04-11-2026)");
    expect(correctie.omschrijving).toContain("vanaf periode 12 (week 45)");
    expect(correctie.vervaldatum).toBe("2026-12-02");
    expect(correctie.toegewezenUserId).toBe(userId);

    // Nogmaals verwerken maakt geen tweede correctie-actie voor hetzelfde jaar.
    const r2 = await verwerkIndexatie({ contractId, percentage: 0, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [] }, userId, db, { today: "2026-11-18" });
    expect(r2.correctieActieId).toBeNull();
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "indexatie_verwerken") })).toHaveLength(1);
    // De regels-engine maakt voor 2026 geen nieuwe aanvraag meer (dedupeKey bestaat, status afgerond).
    await runDailyRules({ today: "2026-11-19" });
    expect(await db.query.acties.findMany({ where: (a, { eq }) => eq(a.soort, "indexatie_aanvragen") })).toHaveLength(1);
    void acties;
  });

  it("een oude bon sluit de aanvraag van dit jaar niet, en een onterecht afgeronde aanvraag wordt heropend", async () => {
    const [k] = await db.insert(klanten).values({ naam: "Combinatie Zuidplein", naamGenormaliseerd: "combinatie zuidplein" }).returning();
    const [c] = await db
      .insert(contracten)
      .values({ nummer: "21200-001C", soort: "overeenkomst_van_opdracht", klantId: k.id, startdatum: "2023-01-01", einddatumType: "einde_opdracht", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", indexatieWijze: "achteraf_correctie" })
      .returning();
    const [m] = await db.insert(medewerkers).values({ naam: "Robert Rier", naamGenormaliseerd: normalizePersonName("Robert Rier") }).returning();
    const [i] = await db.insert(inzetten).values({ medewerkerId: m.id, klantId: k.id, contractId: c.id, status: "actief", einddatumType: "einde_opdracht", tarief: "94.74", tariefGeldigVanaf: "2025-01-01" }).returning();

    await runDailyRules({ today: "2026-09-16" });
    const key = `indexatie_aanvragen:${c.id}:2026`;
    const aanvraag = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.dedupeKey, key) }))!;
    expect(aanvraag.status).toBe("open");
    expect(aanvraag.omschrijving).toContain("prijspeil 01-01-2025; indexeren naar 01-01-2026");

    // De bon van 2025 (achteraf verwerkt in 2026) hoort de aanvraag 2026 niet te sluiten.
    await verwerkIndexatie({ contractId: c.id, percentage: 3, ingangsdatum: "2025-01-01", afronding: "cent", inzetIds: [i.id], nieuweTarieven: [{ inzetId: i.id, nieuwTarief: 94.74 }], historisch: true }, userId, db, { today: "2026-09-16" });
    expect((await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.dedupeKey, key) }))!.status).toBe("open");
    expect((await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.dedupeKey, `indexatie_verwerken:${c.id}:2025`) }))!.status).toBe("afgerond");

    // B-054 (bewuste wijziging): met de hand afgerond zonder verwerking blijft afgerond (bv. de klant sprak 0 % af);
    // hij gaat pas weer open als er daarna een te indexeren inzet bijkomt (zie tests/indexatie-qa.test.ts).
    await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, aanvraag.id));
    const r = await runDailyRules({ today: "2026-09-17" });
    expect(r.heropend).toBe(0);
    expect((await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, aanvraag.id) }))!.status).toBe("afgerond");
    await db.update(acties).set({ status: "open", afgerondOp: null }).where(eq(acties.id, aanvraag.id));

    // Genegeerd is een bewuste keuze en blijft staan.
    await db.update(acties).set({ status: "genegeerd" }).where(eq(acties.id, aanvraag.id));
    await runDailyRules({ today: "2026-09-18" });
    expect((await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, aanvraag.id) }))!.status).toBe("genegeerd");
  });

  it("sluit de aanvraag niet omdat de ankerinzet beëindigd wordt en herstelt een eerder zo gesloten actie", async () => {
    const [k] = await db.insert(klanten).values({ naam: "Combinatie Noordhaven", naamGenormaliseerd: "combinatie noordhaven" }).returning();
    const [c] = await db
      .insert(contracten)
      .values({ nummer: "21300-001C", soort: "overeenkomst_van_opdracht", klantId: k.id, startdatum: "2023-01-01", einddatumType: "einde_opdracht", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", indexatieWijze: "achteraf_correctie" })
      .returning();
    const [m1] = await db.insert(medewerkers).values({ naam: "Anker Eerste", naamGenormaliseerd: "anker eerste" }).returning();
    const [m2] = await db.insert(medewerkers).values({ naam: "Tweede Blijft", naamGenormaliseerd: "tweede blijft" }).returning();
    const nieuw = { klantId: k.id, contractId: c.id, einddatumType: "einde_opdracht" as const, tarief: "90.00", tariefGeldigVanaf: "2025-01-01", startdatum: "2024-01-01" };
    const [i1] = await db.insert(inzetten).values({ ...nieuw, medewerkerId: m1.id, status: "actief" }).returning();
    const [i2] = await db.insert(inzetten).values({ ...nieuw, medewerkerId: m2.id, status: "actief" }).returning();

    await runDailyRules({ today: "2026-10-02" });
    const key = `indexatie_aanvragen:${c.id}:2026`;
    const eerste = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.dedupeKey, key) }))!;
    expect(eerste.status).toBe("open");
    expect(eerste.vervaldatum).toBe("2026-10-07"); // einde periode 10
    expect(eerste.omschrijving).toContain("5,0 %");

    // De ankerinzet wordt beëindigd (einde in de toekomst): de actie blijft open en schuift naar een lopende inzet.
    await db.update(inzetten).set({ status: "beeindigd", einddatum: "2026-11-01", einddatumType: "vast" }).where(eq(inzetten.id, i1.id));
    await db.update(acties).set({ inzetId: i1.id }).where(eq(acties.id, eerste.id));
    await runDailyRules({ today: "2026-10-03" });
    const na = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, eerste.id) }))!;
    expect(na.status).toBe("open");
    expect(na.inzetId).toBe(i2.id);
    expect(na.omschrijving).not.toContain("Anker Eerste"); // beëindigd: telt niet meer mee

    // Zoals in productie gebeurde: automatisch op genegeerd gezet met een beëindigde ankerinzet.
    await db.update(acties).set({ status: "genegeerd", afgerondOp: new Date(), inzetId: i1.id }).where(eq(acties.id, eerste.id));
    const r = await runDailyRules({ today: "2026-10-04" });
    expect(r.heropend).toBe(1);
    const hersteld = (await db.query.acties.findFirst({ where: (a, { eq }) => eq(a.id, eerste.id) }))!;
    expect(hersteld.status).toBe("open");
    expect(hersteld.inzetId).toBe(i2.id);
  });

  it("Nieuw-Zuid 2026 (mailwisseling 2023-2025): aanvraag met 1e kwartaal, correctie t/m week 40, juiste mensen", async () => {
    const [k] = await db.insert(klanten).values({ naam: "Bouwcombinatie Nieuw-Zuid (2026)", naamGenormaliseerd: "bouwcombinatie nieuw zuid 2026" }).returning();
    const [c] = await db
      .insert(contracten)
      .values({
        nummer: "21116-037C-T",
        soort: "overeenkomst_van_opdracht",
        klantId: k.id,
        startdatum: "2022-07-01",
        einddatumType: "einde_opdracht",
        indexatie: "jaarlijks_cbs",
        indexatieMoment: "01-01",
        indexatieWijze: "achteraf_correctie",
        indexatieKwartaal: 1,
        indexatieToelichting: "CBS 71121 (sinds 2024 7112)",
      })
      .returning();
    const vindOfMaak = async (naam: string) =>
      (await db.query.medewerkers.findFirst({ where: (m, { eq }) => eq(m.naamGenormaliseerd, normalizePersonName(naam)) })) ??
      (await db.insert(medewerkers).values({ naam, naamGenormaliseerd: normalizePersonName(naam) }).returning())[0];
    // Tarieven op prijspeil 01-01-2025 (de bon van december 2025), zoals in de mails.
    const mensen: Array<[string, string]> = [
      ["Jelle Schenk", "92.47"],
      ["Klaes van Dulst", "94.74"],
      ["Paul van Apeldoorn", "116.30"],
      ["Sander van Dalen", "116.30"],
      ["Robert Rier", "94.74"],
      ["Ramkishoor Badloe", "81.68"],
      ["Semere Fisseha", "115.88"],
    ];
    const basis = { klantId: k.id, contractId: c.id, einddatumType: "einde_opdracht" as const, tariefGeldigVanaf: "2025-01-01", startdatum: "2024-01-08" };
    for (const [naam, tarief] of mensen) {
      const m = await vindOfMaak(naam);
      await db.insert(inzetten).values({ ...basis, medewerkerId: m.id, status: "actief", tarief });
    }
    // Boris: actief op Nieuw-Zuid t/m 1 november (zoals op het scherm Inzetten) en heeft een nieuwe inzet per 12 oktober 2026.
    const boris = await vindOfMaak("Boris Prins");
    await db.insert(inzetten).values({ ...basis, medewerkerId: boris.id, status: "actief", einddatum: "2026-11-01", einddatumType: "vast", tarief: "87.93" });
    // Glenn (gestopt per 31-12-2025) en Peter Broek (overleden in 2025) werkten in 2026 niet meer op dit contract. Ook als hun inzet
    // als beëindigd met een einddatum op of na 1 januari in de database staat, horen ze niet in de aanvraag.
    for (const [naam, tarief] of [["Glenn Jadoenathmisier", "77.50"], ["Peter Broek", "83.50"]]) {
      const m = await vindOfMaak(naam);
      await db.insert(inzetten).values({ ...basis, medewerkerId: m.id, status: "beeindigd", einddatum: "2026-09-10", einddatumType: "vast", tarief });
    }
    // Zijn nieuwe inzet per 12 oktober is bij Van Hattum en Blankevoort, een ander project en contract: dat raakt de Nieuw-Zuid-indexatie niet.
    const [vhb] = await db.insert(klanten).values({ naam: "Van Hattum en Blankevoort (Boris)", naamGenormaliseerd: "van hattum en blankevoort boris" }).returning();
    const [vhbContract] = await db.insert(contracten).values({ nummer: "VHB-BORIS-1", soort: "overeenkomst_van_opdracht", klantId: vhb.id, einddatumType: "ntb", indexatie: "geen" }).returning();
    await db.insert(inzetten).values({ klantId: vhb.id, contractId: vhbContract.id, medewerkerId: boris.id, status: "contract_wachten", startdatum: "2026-10-12", startdatumVoorlopig: true, einddatumType: "ntb", tarief: "98.00", tariefGeldigVanaf: "2026-10-12" });

    await runDailyRules({ today: "2026-10-02" });
    const a = (await db.query.acties.findFirst({ where: (x, { eq }) => eq(x.dedupeKey, `indexatie_aanvragen:${c.id}:2026`) }))!;
    expect(a.status).toBe("open");
    expect(a.titel).toContain("Indexatie 2026 aanvragen: 21116-037C-T");
    expect(a.vervaldatum).toBe("2026-10-07"); // einde periode 10
    expect(a.omschrijving).toContain("CBS 7112 jaarmutatie 1e kwartaal 2026: 4,6 %"); // het contractkwartaal, niet K2
    expect(a.omschrijving).not.toContain("5,0 %");
    expect(a.omschrijving).toContain("Tarieven staan op prijspeil 01-01-2025; indexeren naar 01-01-2026.");
    expect(a.omschrijving).toContain("week 1 t/m week 40 (periode 10, loopt t/m 07-10-2026) en vanaf periode 11 (week 41)");
    for (const [naam] of mensen) expect(a.omschrijving).toContain(naam);
    expect(a.omschrijving).toContain("Boris Prins (€ 87,93)");
    // Wie niet meer op het project werkt (beëindigd) wordt niet genoemd, ook niet met een einddatum later dit jaar of daarna.
    expect(a.omschrijving).not.toContain("Glenn");
    expect(a.omschrijving).not.toContain("Broek");

    // Zoals na een deploy: de opgeslagen omschrijving is nog van de oude versie en noemt Glenn en Peter "[eindigt 10-09-2026]".
    // Het conceptmail-pad ververst de aanvraag eerst, zodat die lijst nooit in een mail komt.
    await db
      .update(acties)
      .set({ omschrijving: "Betreft: Jelle Schenk (€ 92.47), Glenn Jadoenathmisier (€ 77.50) [eindigt 10-09-2026], Peter Broek (€ 83.50) [eindigt 10-09-2026]." })
      .where(eq(acties.id, a.id));
    expect(await ververseIndexatieAanvraag(a.id, { today: "2026-10-02" })).toBe(true);
    const vers = (await db.query.acties.findFirst({ where: (x, { eq: gelijk }) => gelijk(x.id, a.id) }))!;
    expect(vers.omschrijving).toContain("Jelle Schenk (€ 92,47)");
    expect(vers.omschrijving).not.toContain("Glenn");
    expect(vers.omschrijving).not.toContain("Broek");
    expect(vers.omschrijving).not.toContain("eindigt");
    // Een afgesloten actie of een andere soort wordt niet aangeraakt.
    await db.update(acties).set({ status: "afgerond" }).where(eq(acties.id, a.id));
    expect(await ververseIndexatieAanvraag(a.id, { today: "2026-10-02" })).toBe(false);
    // Boris werkt al langer op dit project en wordt geïndexeerd; zijn nieuwe inzet elders komt niet in deze actie voor.
    expect(a.omschrijving).not.toContain("Niet indexeren");
    expect(a.omschrijving).not.toContain("12-10-2026");
    expect((a.omschrijving ?? "").match(/Boris Prins/g)).toHaveLength(1);
  });
});
