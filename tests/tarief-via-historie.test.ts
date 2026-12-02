import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

/**
 * B1: tarief via de historie. Eén weg om een tarief te wijzigen ("Tarief wijzigen" → `legTariefVast`), historie te
 * verbeteren en in te trekken, alle routes via de historie, de server weigert een verlaging zonder akkoord, en vooral:
 * een bestaande afwijking tussen de inzet en de historie wordt door niets stil gelijkgetrokken.
 *
 * Vaste datum van vandaag: `todayIso` geeft in deze test altijd VANDAAG.
 */
const VANDAAG = "2026-12-02";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com", naam: "Justin" }) }));
vi.mock("@/lib/format", async (orig) => ({ ...(await orig<typeof import("@/lib/format")>()), todayIso: () => VANDAAG }));
vi.mock("@/lib/indexatie/cbs", async (orig) => ({
  ...(await orig<typeof import("@/lib/indexatie/cbs")>()),
  cbsIndexcijfer: async (jaar: number, kwartaal = 2) => ({ jaar, kwartaal, periode: `${jaar}KW0${kwartaal}`, prijsindex: 100, jaarmutatie: 4.6, bron: "test" }),
}));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { auditLog, contracten, emailsIn, inzetten, klanten, medewerkers, tarieven, users } = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const T = await import("@/lib/inzetten/tarieven");
const A = await import("@/app/(app)/inzetten/actions");
const { tariefOverzicht, listTariefAfwijkingen } = await import("@/lib/queries/inzetten");
const { verwerkIndexatie } = await import("@/lib/indexatie/verwerk");
const { approveExtraction } = await import("@/lib/review/approve");
const { VerlagingNietBevestigd } = await import("@/lib/review/verlaging");
const { applyIndexatie } = await import("@/lib/review/apply-indexatie");
const { runDailyRules } = await import("@/lib/rules/run");

let klantId: string;
let contractId: string;
let userId: string;
let nr = 0;

type Regel = [bedrag: string, vanaf: string, reden?: "initieel" | "indexatie" | "verlenging" | "handmatig"];
async function maakInzet(o: { tarief: string | null; vanaf?: string | null; start?: string | null; historie?: Regel[]; status?: "actief" | "beeindigd" }) {
  const [m] = await db.insert(medewerkers).values({ naam: `Persoon ${++nr}`, naamGenormaliseerd: `persoon ${nr}` }).returning();
  const [i] = await db
    .insert(inzetten)
    .values({
      medewerkerId: m.id,
      klantId,
      contractId,
      functie: "Modelleur",
      status: o.status ?? "actief",
      einddatumType: "einde_opdracht",
      startdatum: o.start === undefined ? "2024-01-01" : o.start,
      tarief: o.tarief,
      tariefGeldigVanaf: o.vanaf ?? null,
    })
    .returning();
  for (const [bedrag, vanaf, reden] of o.historie ?? []) await db.insert(tarieven).values({ inzetId: i.id, bedrag, geldigVanaf: vanaf, reden: reden ?? "handmatig", bron: "test" });
  return i.id;
}
const kopie = async (id: string) => {
  const i = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))!;
  return [i.tarief, i.tariefGeldigVanaf];
};
const historie = async (id: string) =>
  (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] })).map((t) => [t.geldigVanaf, t.bedrag, t.reden]);
const audit = async (id: string, actie: string) => db.query.auditLog.findMany({ where: and(eq(auditLog.entiteitId, id), eq(auditLog.actie, actie)) });

/** Bedragen staan in meldingen als "€ 95,50" met een vaste spatie; voor de vergelijking een gewone spatie. */
const nl = (t: string | undefined | null) => (t ?? "").replace(/\u00a0/g, " ");

function fd(v: Record<string, string>) {
  const f = new FormData();
  for (const [k, w] of Object.entries(v)) f.set(k, w);
  return f;
}
const wijzig = (inzetId: string, v: { bedrag: string; geldigVanaf?: string; reden?: string; toelichting?: string; omlaag?: boolean }) =>
  A.wijzigTarief(null, fd({ inzetId, bedrag: v.bedrag, geldigVanaf: v.geldigVanaf ?? VANDAAG, reden: v.reden ?? "indexatie", toelichting: v.toelichting ?? "", ...(v.omlaag ? { verlagingAkkoord: "on" } : {}) }));

beforeAll(async () => {
  await runMigrations(db);
  await saveSettings({ tevredenheidActief: false });
  userId = (await db.insert(users).values({ email: "test@ci-engineers.com", naam: "Justin" }).returning())[0].id;
  klantId = (await db.insert(klanten).values({ naam: "Historie Klant", naamGenormaliseerd: "historie klant" }).returning())[0].id;
  contractId = (
    await db.insert(contracten).values({ nummer: "HK-1", soort: "overeenkomst_van_opdracht", klantId, startdatum: "2024-01-01", einddatumType: "einde_opdracht", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01" }).returning()
  )[0].id;
});

describe("Tarief wijzigen (de enige weg)", () => {
  it("vandaag: geldt meteen; het oorspronkelijke tarief komt eerst als beginregel in de historie; met audit-log", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01" });
    const r = await wijzig(id, { bedrag: "105,00", toelichting: "brief december" });
    expect(r).toMatchObject({ ok: true });
    expect(nl(r?.message)).toContain("Vastgelegd: € 105,00 per uur vanaf 02-12-2026");
    expect(await kopie(id)).toEqual(["105.00", VANDAAG]);
    expect(await historie(id)).toEqual([
      ["2025-01-01", "101.00", "initieel"],
      [VANDAAG, "105.00", "indexatie"],
    ]);
    const [log] = await audit(id, "tarief.gewijzigd");
    expect(log.details).toMatchObject({ bedrag: "105.00", geldigVanaf: VANDAAG, resultaat: "huidig", toelichting: "brief december" });
  });

  it("1.000,50 en 95,50 worden gelezen; onzin en 0 geven een melding in gewone taal met behoud van invoer, en er verandert niets", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01" });
    for (const bedrag of ["abc", "0", "-5", "0,00", ""]) {
      const r = await wijzig(id, { bedrag });
      expect(r, bedrag).toMatchObject({ ok: false });
      expect(nl(r?.message)).toContain("Nieuw tarief: vul een bedrag groter dan 0 en kleiner dan 10.000 in");
      expect(r?.waarden?.bedrag).toBe(bedrag);
    }
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
    expect(await historie(id)).toEqual([]);
    expect(await wijzig(id, { bedrag: "1.000,50" })).toMatchObject({ ok: true });
    expect((await kopie(id))[0]).toBe("1000.50");
  });

  it("toekomst: staat erbij als gepland, het huidige tarief blijft, en de dagelijkse run zet het op de ingangsdatum op de inzet", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01" });
    const r = await wijzig(id, { bedrag: "104", geldigVanaf: "2027-01-01" });
    expect(nl(r?.message)).toContain("Gepland: € 104,00 vanaf 01-01-2027");
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
    const o = (await tariefOverzicht(id, VANDAAG))!;
    expect(o.regels.map((x) => [x.geldigVanaf, x.stand])).toEqual([
      ["2025-01-01", "geldt"],
      ["2027-01-01", "gepland"],
    ]);
    await T.activeerGeplandeTarieven({ today: "2026-12-31" }, db);
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
    await T.activeerGeplandeTarieven({ today: "2027-01-01" }, db);
    expect(await kopie(id)).toEqual(["104.00", "2027-01-01"]);
  });

  it("vóór de start: begrensd op de startdatum, met een melding", async () => {
    const id = await maakInzet({ tarief: "90.00", vanaf: "2026-03-01", start: "2026-03-01" });
    const r = await wijzig(id, { bedrag: "92", geldigVanaf: "2026-01-01" });
    expect(nl(r?.message)).toContain("lag vóór de start van de inzet en is 01-03-2026 geworden");
    // Zelfde datum als de beginregel: die wordt verbeterd (reden blijft), geen tweede regel.
    expect(await historie(id)).toEqual([["2026-03-01", "92.00", "initieel"]]);
    expect(await kopie(id)).toEqual(["92.00", "2026-03-01"]);
  });

  it("dezelfde ingangsdatum als een bestaande regel: die regel wordt verbeterd (reden blijft, bron zegt wie)", async () => {
    const id = await maakInzet({ tarief: "104.60", vanaf: "2025-01-01", historie: [["100.00", "2024-01-01", "initieel"], ["104.60", "2025-01-01", "indexatie"]] });
    expect(await wijzig(id, { bedrag: "104,80", geldigVanaf: "2025-01-01", reden: "handmatig" })).toMatchObject({ ok: true });
    expect(await historie(id)).toEqual([
      ["2024-01-01", "100.00", "initieel"],
      ["2025-01-01", "104.80", "indexatie"],
    ]);
    const regel = (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) })).find((t) => t.geldigVanaf === "2025-01-01")!;
    expect(regel.bron).toContain("verbeterd door Justin");
    expect(await kopie(id)).toEqual(["104.80", "2025-01-01"]);
    const [log] = await audit(id, "tarief.gewijzigd");
    expect(log.details).toMatchObject({ verbeterd: { bedrag: "104.60", reden: "indexatie" } });
  });

  it("lager dan het tarief dat op die datum gold: de server weigert het zonder vinkje (niets gewijzigd), met vinkje gaat het door", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    const r = await wijzig(id, { bedrag: "95,50" });
    expect(r).toMatchObject({ ok: false, verlaging: true });
    expect(nl(r?.message)).toContain("Het tarief gaat omlaag: van € 101,00 naar € 95,50");
    expect(r?.waarden?.bedrag).toBe("95,50");
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
    expect(await historie(id)).toEqual([["2025-01-01", "101.00", "initieel"]]);
    expect(await audit(id, "tarief.gewijzigd")).toHaveLength(0);
    expect(await wijzig(id, { bedrag: "95,50", omlaag: true })).toMatchObject({ ok: true });
    expect(await kopie(id)).toEqual(["95.50", VANDAAG]);
    const [log] = await audit(id, "tarief.gewijzigd");
    expect(log.details).toMatchObject({ verlagingAkkoord: true });
  });

  it("de verlaging wordt vergeleken met het tarief op de ingangsdatum, niet met vandaag", async () => {
    // Nu € 101, gepland € 110 per 2027: € 105 per 2027-06-01 is lager dan wat dan geldt.
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"], ["110.00", "2027-01-01", "indexatie"]] });
    expect(await wijzig(id, { bedrag: "105", geldigVanaf: "2027-06-01" })).toMatchObject({ ok: false, verlaging: true });
    expect(await wijzig(id, { bedrag: "105", geldigVanaf: "2026-06-01" })).toMatchObject({ ok: true });
  });
});

describe("gepland tarief en het einde van de inzet", () => {
  it("einde besloten maar de inzet loopt nog tot zijn einddatum: het geplande tarief gaat op zijn datum in", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    await wijzig(id, { bedrag: "104", geldigVanaf: "2027-01-01" });
    await db.update(inzetten).set({ status: "beeindigd", einddatumType: "vast", einddatum: "2027-03-31" }).where(eq(inzetten.id, id));
    await T.activeerGeplandeTarieven({ today: "2027-01-01" }, db);
    expect(await kopie(id)).toEqual(["104.00", "2027-01-01"]);
  });

  it("al beëindigd vóór de ingangsdatum: het tarief op de inzet blijft zoals het was", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    await wijzig(id, { bedrag: "104", geldigVanaf: "2027-01-01" });
    await db.update(inzetten).set({ status: "beeindigd", einddatumType: "vast", einddatum: "2026-12-15" }).where(eq(inzetten.id, id));
    await T.activeerGeplandeTarieven({ today: "2027-01-01" }, db);
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
  });
});

describe("historie verbeteren en intrekken", () => {
  it("verbeteren: een typefout in de regel die nu geldt herstelt ook het tarief op de inzet; met audit-log", async () => {
    const id = await maakInzet({ tarief: "1010.00", vanaf: "2026-01-01", historie: [["100.00", "2024-01-01", "initieel"], ["1010.00", "2026-01-01", "indexatie"]] });
    const regel = (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) })).find((t) => t.geldigVanaf === "2026-01-01")!;
    const v = (extra: Record<string, string> = {}) => A.verbeterTarief(null, fd({ inzetId: id, regelId: regel.id, bedrag: "101,00", geldigVanaf: "2026-01-01", ...extra }));
    // Lager dan het oude bedrag: ook hier alleen met het vinkje.
    expect(await v()).toMatchObject({ ok: false, verlaging: true });
    expect(await kopie(id)).toEqual(["1010.00", "2026-01-01"]);
    const r = await v({ verlagingAkkoord: "on" });
    expect(nl(r?.message)).toContain("Verbeterd: € 1.010,00 per 01-01-2026 is nu € 101,00 per 01-01-2026");
    expect(await kopie(id)).toEqual(["101.00", "2026-01-01"]);
    expect(await historie(id)).toEqual([
      ["2024-01-01", "100.00", "initieel"],
      ["2026-01-01", "101.00", "indexatie"],
    ]);
    const [log] = await audit(id, "tarief.regel_verbeterd");
    expect(log.details).toMatchObject({ van: { bedrag: "1010.00", geldigVanaf: "2026-01-01" }, naar: { bedrag: "101.00", geldigVanaf: "2026-01-01" } });
  });

  it("verbeteren: de datum verschuiven naar een datum met al een regel wordt geweigerd; naar de toekomst maakt hem gepland", async () => {
    const id = await maakInzet({ tarief: "104.00", vanaf: "2026-01-01", historie: [["100.00", "2024-01-01", "initieel"], ["104.00", "2026-01-01", "indexatie"]] });
    const regel = (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) })).find((t) => t.geldigVanaf === "2026-01-01")!;
    const botsing = await A.verbeterTarief(null, fd({ inzetId: id, regelId: regel.id, bedrag: "104", geldigVanaf: "2024-01-01" }));
    expect(botsing).toMatchObject({ ok: false });
    expect(botsing?.message).toContain("Op 01-01-2024 staat al een tarief");
    expect(await A.verbeterTarief(null, fd({ inzetId: id, regelId: regel.id, bedrag: "104", geldigVanaf: "2027-01-01" }))).toMatchObject({ ok: true });
    // De regel is nu gepland: het tarief op de inzet volgt de historie terug naar € 100.
    expect(await kopie(id)).toEqual(["100.00", "2024-01-01"]);
  });

  it("de beginregel is te verbeteren maar niet in te trekken als het de enige is; een gepland tarief intrekken laat het huidige staan; met audit-log", async () => {
    const id = await maakInzet({ tarief: "90.00", vanaf: "2027-02-01", start: "2027-02-01", historie: [["90.00", "2027-02-01", "initieel"]] });
    const [begin] = await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) });
    expect(await A.trekTariefIn({ inzetId: id, regelId: begin.id })).toMatchObject({ ok: false, message: expect.stringContaining("enige tarief") });
    expect(await A.verbeterTarief(null, fd({ inzetId: id, regelId: begin.id, bedrag: "92", geldigVanaf: "2027-02-01" }))).toMatchObject({ ok: true });
    expect(await kopie(id)).toEqual(["92.00", "2027-02-01"]);

    const j = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"], ["104.00", "2027-01-01", "indexatie"]] });
    const rows = await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, j) });
    const geldend = rows.find((t) => t.geldigVanaf === "2025-01-01")!;
    const gepland = rows.find((t) => t.geldigVanaf === "2027-01-01")!;
    expect(await A.trekTariefIn({ inzetId: j, regelId: geldend.id })).toMatchObject({ ok: false, message: expect.stringContaining("Alleen een gepland tarief") });
    expect(await A.trekTariefIn({ inzetId: j, regelId: gepland.id })).toMatchObject({ ok: true });
    expect(await historie(j)).toEqual([["2025-01-01", "101.00", "initieel"]]);
    expect(await kopie(j)).toEqual(["101.00", "2025-01-01"]);
    const [log] = await audit(j, "tarief.regel_ingetrokken");
    expect(log.details).toMatchObject({ bedrag: "104.00", geldigVanaf: "2027-01-01" });
  });
});

describe("alle routes via de historie", () => {
  it("updateInzet raakt het tarief niet meer, ook niet als een oud formulier nog tarief en ingangsdatum meestuurt", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    const r = await A.updateInzet(
      null,
      fd({ id, startdatum: "2024-01-01", einddatum: "", einddatumType: "einde_opdracht", functie: "Constructeur", inzetOmvang: "", tarief: "999", tariefGeldigVanaf: "2026-06-01", actiehouderUserId: "", contactpersoonId: "", leidinggevende: "", contractnummerTekst: "", notities: "", tariefOpslag: "4,50", tariefOpslagToelichting: "ICT" }),
    );
    expect(r).toMatchObject({ ok: true });
    const i = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))!;
    expect(i).toMatchObject({ tarief: "101.00", tariefGeldigVanaf: "2025-01-01", functie: "Constructeur", tariefOpslag: "4.50", tariefOpslagToelichting: "ICT" });
    expect(await historie(id)).toEqual([["2025-01-01", "101.00", "initieel"]]);
  });

  it("indexatieformulier op een actie: via de historie; een toekomstige ingangsdatum is gepland; twee keer verwerken stapelt niet", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: "2025-01-01" });
    const invoer = { contractId, percentage: 4, ingangsdatum: "2027-01-01", afronding: "cent" as const, inzetIds: [id] };
    const r1 = await verwerkIndexatie(invoer, null, db, { today: VANDAAG });
    expect(r1.resultaat.map((x) => x.naar)).toEqual([104]);
    expect(r1.meldingen.join(" ")).toMatch(/gepland/);
    expect(await kopie(id)).toEqual(["100.00", "2025-01-01"]);
    expect(await historie(id)).toEqual([
      ["2025-01-01", "100.00", "initieel"],
      ["2027-01-01", "104.00", "indexatie"],
    ]);
    const r2 = await verwerkIndexatie(invoer, null, db, { today: VANDAAG });
    expect(r2.resultaat.map((x) => x.naar)).toEqual([null]);
    expect(await historie(id)).toHaveLength(2);
  });

  it("indexatieformulier met een ingangsdatum vóór de start: begrensd, en een tweede keer stapelt ook dan niet", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: "2026-03-01", start: "2026-03-01" });
    const invoer = { contractId, percentage: 4, ingangsdatum: "2026-01-01", afronding: "cent" as const, inzetIds: [id] };
    await verwerkIndexatie(invoer, null, db, { today: VANDAAG });
    await verwerkIndexatie(invoer, null, db, { today: VANDAAG });
    expect(await historie(id)).toEqual([
      ["2026-03-01", "100.00", "initieel"],
      ["2026-03-01", "104.00", "indexatie"],
    ]);
    expect(await kopie(id)).toEqual(["104.00", "2026-03-01"]);
  });

  it("nieuwe inzet: het begintarief wordt de beginregel en de kopie volgt daaruit", async () => {
    const r = await A.createInzet(null, fd({ medewerker: "Nina Nieuw", klantId, startdatum: "2027-01-04", tarief: "1.000,50", einddatumType: "einde_opdracht", einddatum: "", functie: "Werkvoorbereider" }));
    expect(r).toBeUndefined(); // redirect (gemockt)
    const m = (await db.query.medewerkers.findFirst({ where: eq(medewerkers.naam, "Nina Nieuw") }))!;
    const i = (await db.query.inzetten.findFirst({ where: eq(inzetten.medewerkerId, m.id) }))!;
    expect([i.tarief, i.tariefGeldigVanaf]).toEqual(["1000.50", "2027-01-04"]);
    expect(await historie(i.id)).toEqual([["2027-01-04", "1000.50", "initieel"]]);
  });
});

/** Een werkopdracht of tarievenbrief zoals het beoordelingsscherm hem verstuurt. */
async function keurGoed(o: {
  soort: "werkopdracht" | "tarievenbrief";
  inzetId: string;
  bedrag: number | null;
  geldigVanaf: string;
  akkoord?: boolean;
  tariefHistorie?: Array<{ bedrag: number; geldigVanaf: string; toelichting: string | null }>;
}) {
  const inzet = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, o.inzetId), with: { medewerker: true } }))!;
  const [mail] = await db.insert(emailsIn).values({ graphMessageId: `mail-${++nr}`, verwerkstatus: "te_beoordelen" }).returning();
  return approveExtraction(
    {
      emailId: mail.id,
      contract: {
        bestaandContractId: contractId,
        nummer: "HK-1",
        titel: null,
        soort: o.soort === "werkopdracht" ? "overeenkomst_van_opdracht" : "tarievenbrief",
        parentContractId: null,
        startdatum: o.geldigVanaf,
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
      inzetTarieven: o.soort === "tarievenbrief" ? [{ inzetId: o.inzetId, bedrag: o.bedrag!, geldigVanaf: o.geldigVanaf, functie: "Modelleur", toepassen: true, verlagingAkkoord: o.akkoord }] : [],
      personen:
        o.soort === "werkopdracht"
          ? [
              {
                naam: inzet.medewerker.naam,
                medewerkerId: inzet.medewerkerId,
                bestaandeInzetId: o.inzetId,
                functie: "Modelleur",
                tarief: o.bedrag,
                tariefGeldigVanaf: o.geldigVanaf,
                tariefHistorie: o.tariefHistorie,
                startdatum: null,
                einddatum: null,
                einddatumType: "einde_opdracht",
                inzetOmvang: null,
                actiehouderUserId: null,
                overslaan: false,
                verlagingAkkoord: o.akkoord,
              },
            ]
          : [],
    },
    userId,
    { today: VANDAAG },
  );
}

describe("B-113: de server weigert een tariefverlaging zonder akkoord bij werkopdracht en tarievenbrief", () => {
  for (const soort of ["werkopdracht", "tarievenbrief"] as const) {
    it(`${soort}: € 118 → € 88 zonder akkoord wordt geweigerd en verandert niets; met akkoord gaat het door`, async () => {
      const id = await maakInzet({ tarief: "118.00", vanaf: "2025-01-01", historie: [["118.00", "2025-01-01", "initieel"]] });
      await expect(keurGoed({ soort, inzetId: id, bedrag: 88, geldigVanaf: "2026-09-08" })).rejects.toThrow(/gaat omlaag van €\s118,00 naar €\s88,00/);
      expect(await kopie(id)).toEqual(["118.00", "2025-01-01"]);
      expect(await historie(id)).toEqual([["2025-01-01", "118.00", "initieel"]]);
      await keurGoed({ soort, inzetId: id, bedrag: 88, geldigVanaf: "2026-09-08", akkoord: true });
      expect(await kopie(id)).toEqual(["88.00", "2026-09-08"]);
    });
  }

  it("een hoger tarief heeft geen akkoord nodig", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: "2025-01-01" });
    await keurGoed({ soort: "werkopdracht", inzetId: id, bedrag: 103, geldigVanaf: "2026-09-01" });
    expect(await kopie(id)).toEqual(["103.00", "2026-09-01"]);
  });
});

describe("hertest: de server weigert elke verlaging zonder akkoord, ook een die het scherm niet kan zien", () => {
  for (const soort of ["werkopdracht", "tarievenbrief"] as const) {
    it(`${soort}: lager dan een tarief dat al gepland staat wordt geweigerd (met de regel erbij); met akkoord gaat het door`, async () => {
      const id = await maakInzet({ tarief: "100.00", vanaf: "2025-01-01", historie: [["100.00", "2025-01-01", "initieel"], ["120.00", "2027-01-01", "indexatie"]] });
      const fout = await keurGoed({ soort, inzetId: id, bedrag: 110, geldigVanaf: "2027-06-01" }).catch((e) => e);
      expect(fout).toBeInstanceOf(VerlagingNietBevestigd);
      expect(nl(fout.message)).toMatch(/gaat omlaag van € 120,00 naar € 110,00 per 01-06-2027/);
      expect(fout.bij).toEqual(soort === "werkopdracht" ? { soort: "persoon", index: 0 } : { soort: "inzetTarief", inzetId: id });
      expect(await historie(id)).toEqual([
        ["2025-01-01", "100.00", "initieel"],
        ["2027-01-01", "120.00", "indexatie"],
      ]);
      await keurGoed({ soort, inzetId: id, bedrag: 110, geldigVanaf: "2027-06-01", akkoord: true });
      expect((await historie(id)).map((r) => r.slice(0, 2))).toEqual([
        ["2025-01-01", "100.00"],
        ["2027-01-01", "120.00"],
        ["2027-06-01", "110.00"],
      ]);
      expect(await kopie(id)).toEqual(["100.00", "2025-01-01"]);
    });
  }

  it("werkopdracht met een tarieventabel die het tarief van nu verlaagt: geweigerd zonder akkoord, ook als het tarief zelf leeg is", async () => {
    for (const bedrag of [118, null]) {
      const id = await maakInzet({ tarief: "118.00", vanaf: "2025-01-01", historie: [["118.00", "2025-01-01", "initieel"]] });
      const tabel = [{ bedrag: 100, geldigVanaf: "2026-01-01", toelichting: null }];
      const fout = await keurGoed({ soort: "werkopdracht", inzetId: id, bedrag, geldigVanaf: "2026-01-01", tariefHistorie: tabel }).catch((e) => e);
      expect(fout).toBeInstanceOf(VerlagingNietBevestigd);
      expect(nl(fout.message)).toMatch(/gaat omlaag van € 118,00 naar € 100,00/);
      expect(await kopie(id)).toEqual(["118.00", "2025-01-01"]);
      expect(await historie(id)).toEqual([["2025-01-01", "118.00", "initieel"]]);
      await keurGoed({ soort: "werkopdracht", inzetId: id, bedrag, geldigVanaf: "2026-01-01", tariefHistorie: tabel, akkoord: true });
      expect(await kopie(id)).toEqual(["100.00", "2026-01-01"]);
    }
  });

  it("werkopdracht met een tarieventabel die alleen het verleden aanvult (75 → 88, nu 88): geen akkoord nodig, het tarief blijft", async () => {
    const id = await maakInzet({ tarief: "88.00", start: "2021-08-18" });
    await keurGoed({
      soort: "werkopdracht",
      inzetId: id,
      bedrag: 88,
      geldigVanaf: "2026-09-08",
      tariefHistorie: [
        { bedrag: 75, geldigVanaf: "2021-08-18", toelichting: "Start" },
        { bedrag: 84.25, geldigVanaf: "2025-04-01", toelichting: "verhoging 4,2%" },
        { bedrag: 88, geldigVanaf: "2026-09-08", toelichting: null },
      ],
    });
    expect(await kopie(id)).toEqual(["88.00", "2026-09-08"]);
  });

  it("werkopdracht met een tarieventabel die een gepland tarief lager zet: geweigerd zonder akkoord", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: "2025-01-01", historie: [["100.00", "2025-01-01", "initieel"], ["120.00", "2027-01-01", "indexatie"]] });
    const tabel = [{ bedrag: 105, geldigVanaf: "2027-03-01", toelichting: null }];
    const fout = await keurGoed({ soort: "werkopdracht", inzetId: id, bedrag: 100, geldigVanaf: "2025-01-01", tariefHistorie: tabel }).catch((e) => e);
    expect(fout).toBeInstanceOf(VerlagingNietBevestigd);
    expect(nl(fout.message)).toMatch(/van € 120,00 naar € 105,00 per 01-03-2027/);
    expect((await historie(id)).length).toBe(2);
  });
});

describe("hertest: een inzet zonder 'tarief geldig vanaf' krijgt zijn geplande tarief op de datum", () => {
  it("tarief gelijk aan de eerste regel van de historie: het geplande tarief gaat op zijn datum in en staat niet als afwijking", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: null, historie: [["100.00", "2024-01-01", "initieel"], ["110.00", "2026-12-15", "indexatie"]] });
    expect((await T.tariefAfwijkingen("2026-12-15", db, { inzetIds: [id] })).length).toBe(0);
    await T.activeerGeplandeTarieven({ today: "2026-12-14" }, db);
    expect(await kopie(id)).toEqual(["100.00", null]);
    await T.activeerGeplandeTarieven({ today: "2026-12-15" }, db);
    expect(await kopie(id)).toEqual(["110.00", "2026-12-15"]);
  });

  it("tarief dat niet bij de eerste regel past: blijft een afwijking en wordt niet aangepast", async () => {
    const id = await maakInzet({ tarief: "100.00", vanaf: null, historie: [["90.00", "2024-01-01", "initieel"], ["110.00", "2026-12-15", "indexatie"]] });
    await T.activeerGeplandeTarieven({ today: "2026-12-15" }, db);
    expect(await kopie(id)).toEqual(["100.00", null]);
    expect((await T.tariefAfwijkingen("2026-12-15", db, { inzetIds: [id] })).length).toBe(1);
  });
});

describe("hertest: kleine punten", () => {
  it("een datum die niet bestaat (30 februari) geeft 'vul een geldige datum in' en wijzigt niets", async () => {
    const id = await maakInzet({ tarief: "101.00", vanaf: "2025-01-01" });
    const r = await wijzig(id, { bedrag: "104", geldigVanaf: "2026-02-30" });
    expect(r?.ok).toBe(false);
    expect(r?.message).toMatch(/geldige datum/i);
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
  });

  it("startdatum vervroegd in het inzetformulier: de beginregel schuift mee, het bedrag blijft", async () => {
    const id = await maakInzet({ tarief: "95.10", vanaf: null, start: "2026-12-23", historie: [["95.10", "2026-12-23", "initieel"]] });
    const r = await A.updateInzet(
      null,
      fd({ id, startdatum: "2026-11-02", einddatum: "", einddatumType: "einde_opdracht", functie: "Modelleur", inzetOmvang: "", actiehouderUserId: "", contactpersoonId: "", leidinggevende: "", contractnummerTekst: "", notities: "", tariefOpslag: "", tariefOpslagToelichting: "" }),
    );
    expect(r?.ok).toBe(true);
    expect(await historie(id)).toEqual([["2026-11-02", "95.10", "initieel"]]);
    expect((await kopie(id))[0]).toBe("95.10");
  });

  it("startdatum vervroegd terwijl vastligt sinds wanneer het tarief geldt: de regel blijft waar hij is", async () => {
    const id = await maakInzet({ tarief: "118.00", vanaf: "2024-01-01", start: "2024-01-01", historie: [["118.00", "2024-01-01", "initieel"]] });
    await A.updateInzet(
      null,
      fd({ id, startdatum: "2021-08-18", einddatum: "", einddatumType: "einde_opdracht", functie: "Modelleur", inzetOmvang: "", actiehouderUserId: "", contactpersoonId: "", leidinggevende: "", contractnummerTekst: "", notities: "", tariefOpslag: "", tariefOpslagToelichting: "" }),
    );
    expect(await historie(id)).toEqual([["2024-01-01", "118.00", "initieel"]]);
    expect(await kopie(id)).toEqual(["118.00", "2024-01-01"]);
  });
});

describe("bestaande gegevens: beginregel in de dagelijkse run", () => {
  it("maakt een beginregel voor een inzet zonder historie, verandert geen tarief, is idempotent en slaat een inzet zonder datum over", async () => {
    const metVanaf = await maakInzet({ tarief: "95.00", vanaf: "2025-04-01" });
    const alleenStart = await maakInzet({ tarief: "96.00", vanaf: null, start: "2023-05-01" });
    const geenDatum = await maakInzet({ tarief: "97.00", vanaf: null, start: null });
    const beeindigd = await maakInzet({ tarief: "98.00", vanaf: "2022-01-01", status: "beeindigd" });
    const voor = await Promise.all([metVanaf, alleenStart, geenDatum, beeindigd].map(kopie));
    const r1 = await T.maakOntbrekendeBeginregels(db, VANDAAG);
    expect(r1.aangemaakt).toEqual(expect.arrayContaining([metVanaf, alleenStart, beeindigd]));
    expect(r1.zonderDatum).toContain(geenDatum);
    expect(await historie(metVanaf)).toEqual([["2025-04-01", "95.00", "initieel"]]);
    expect(await historie(alleenStart)).toEqual([["2023-05-01", "96.00", "initieel"]]);
    expect(await historie(geenDatum)).toEqual([]);
    const r2 = await T.maakOntbrekendeBeginregels(db, VANDAAG);
    expect(r2.aangemaakt).toEqual([]);
    expect(await historie(metVanaf)).toHaveLength(1);
    expect(await Promise.all([metVanaf, alleenStart, geenDatum, beeindigd].map(kopie))).toEqual(voor);
    // Zonder datum: op de lijst afwijkingen, met alleen de knop "Tarief op de inzet klopt".
    const a = (await T.tariefAfwijkingen(VANDAAG, db)).find((x) => x.inzetId === geenDatum)!;
    expect(a).toMatchObject({ verwacht: null, kopieKloptPer: VANDAAG });
  });

  it("historie met alleen een later tarief (het oorspronkelijke ontbreekt): beginregel, geen afwijking, en het geplande tarief gaat op zijn datum in", async () => {
    const id = await maakInzet({ tarief: "96.00", vanaf: "2026-01-01", historie: [["99.00", "2027-01-01", "indexatie"]] });
    expect((await T.tariefAfwijkingen(VANDAAG, db)).map((a) => a.inzetId)).not.toContain(id);
    expect((await T.maakOntbrekendeBeginregels(db, VANDAAG)).aangemaakt).toContain(id);
    expect(await historie(id)).toEqual([
      ["2026-01-01", "96.00", "initieel"],
      ["2027-01-01", "99.00", "indexatie"],
    ]);
    expect(await kopie(id)).toEqual(["96.00", "2026-01-01"]);
    await T.activeerGeplandeTarieven({ today: "2027-01-01" }, db);
    expect(await kopie(id)).toEqual(["99.00", "2027-01-01"]);
  });

  it("een inzet die nog moet starten: het begintarief staat als het tarief dat geldt, niet als gepland", async () => {
    const id = await maakInzet({ tarief: "90.00", vanaf: "2027-02-01", start: "2027-02-01", historie: [["90.00", "2027-02-01", "initieel"], ["93.00", "2027-06-01", "indexatie"]] });
    const o = (await tariefOverzicht(id, VANDAAG))!;
    expect(o.regels.map((r) => [r.geldigVanaf, r.stand])).toEqual([
      ["2027-02-01", "geldt"],
      ["2027-06-01", "gepland"],
    ]);
  });

  it("het openen van de inzetpagina maakt de beginregel en verandert het tarief niet", async () => {
    const id = await maakInzet({ tarief: "93.00", vanaf: "2025-02-01" });
    const o = (await tariefOverzicht(id, VANDAAG))!;
    expect(o.regels.map((r) => [r.geldigVanaf, r.bedrag, r.stand])).toEqual([["2025-02-01", "93.00", "geldt"]]);
    expect(o.controle).toEqual({ soort: "klopt" });
    expect(await kopie(id)).toEqual(["93.00", "2025-02-01"]);
  });
});

describe("een bestaande afwijking wordt door niets stil gelijkgetrokken", () => {
  /** Op de inzet € 110 sinds 01-06-2025 (bv. via het oude formulier), de historie zegt € 101 sinds 01-01-2025. */
  const afwijkend = (extra: Regel[] = []) => maakInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01", "initieel"], ...extra] });

  it("de dagelijkse run (ook als er intussen een gepland tarief ingaat) laat de inzet staan", async () => {
    const id = await afwijkend([["106.00", "2026-12-15", "indexatie"]]);
    for (const dag of ["2026-12-02", "2026-12-15", "2027-03-01"]) {
      const r = await T.activeerGeplandeTarieven({ today: dag }, db);
      expect(r.bijgewerkt).not.toContain(id);
      expect(r.afwijkingen).toContain(id);
      expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    }
  });

  it("de volledige dagelijkse run (runDailyRules) laat de inzet staan", async () => {
    const id = await afwijkend();
    await runDailyRules({ today: VANDAAG });
    await runDailyRules({ today: "2027-01-01" });
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
  });

  it("een tarief op de inzet dat ouder is dan de regel die nu geldt krijgt geen beginregel en wordt niet 'bijgewerkt' (oude regel 'alleen vooruit')", async () => {
    const id = await maakInzet({ tarief: "99.00", vanaf: "2024-06-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    expect((await T.maakOntbrekendeBeginregels(db, VANDAAG)).aangemaakt).not.toContain(id);
    for (const dag of [VANDAAG, "2027-01-01"]) {
      await runDailyRules({ today: dag });
      expect(await kopie(id)).toEqual(["99.00", "2024-06-01"]);
    }
    expect(await historie(id)).toEqual([["2025-01-01", "101.00", "initieel"]]);
    expect((await T.tariefAfwijkingen(VANDAAG, db)).map((a) => a.inzetId)).toContain(id);
  });

  it("het oude B-069-geval (een ingangsdatum in de toekomst gold meteen) wordt niet teruggezet", async () => {
    const id = await maakInzet({ tarief: "104.00", vanaf: "2027-01-01", historie: [["101.00", "2025-01-01", "initieel"], ["104.00", "2027-01-01", "handmatig"]] });
    await T.activeerGeplandeTarieven({ today: VANDAAG }, db);
    expect(await kopie(id)).toEqual(["104.00", "2027-01-01"]);
    expect((await T.tariefAfwijkingen(VANDAAG, db)).map((a) => a.inzetId)).toContain(id);
  });

  it("het openen van de pagina toont de afwijking maar wijzigt niets", async () => {
    const id = await afwijkend();
    const o = (await tariefOverzicht(id, VANDAAG))!;
    expect(o.afwijking).toMatchObject({ kopie: { bedrag: "110.00" }, verwacht: { bedrag: "101.00", geldigVanaf: "2025-01-01" }, kopieKloptPer: "2025-06-01" });
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    expect(await historie(id)).toEqual([["2025-01-01", "101.00", "initieel"]]);
  });

  it("een andere tariefwijziging (Tarief wijzigen, verbeteren, indexatie, tarievenbrief, werkopdracht, indexatiebon) schrijft de historie maar laat het tarief op de inzet staan, en meldt dat", async () => {
    const id = await afwijkend();
    const r = await wijzig(id, { bedrag: "115", geldigVanaf: VANDAAG });
    expect(r).toMatchObject({ ok: true });
    expect(nl(r?.message)).toContain("klopte al niet met de historie");
    expect(await wijzig(id, { bedrag: "118", geldigVanaf: "2027-01-01" })).toMatchObject({ ok: true });
    const regel = (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) })).find((t) => t.geldigVanaf === "2025-01-01")!;
    expect(await A.verbeterTarief(null, fd({ inzetId: id, regelId: regel.id, bedrag: "102", geldigVanaf: "2025-01-01" }))).toMatchObject({ ok: true });
    await verwerkIndexatie({ contractId, percentage: 3, ingangsdatum: "2026-01-01", afronding: "cent", inzetIds: [id] }, null, db, { today: VANDAAG });
    const b = await keurGoed({ soort: "tarievenbrief", inzetId: id, bedrag: 120, geldigVanaf: "2027-02-01" });
    expect(b.tariefMeldingen.join(" ")).toContain("klopte al niet met de historie");
    await keurGoed({ soort: "werkopdracht", inzetId: id, bedrag: 121, geldigVanaf: "2026-11-01" });
    const [bon] = await db.insert(emailsIn).values({ graphMessageId: `bon-${++nr}`, verwerkstatus: "te_beoordelen" }).returning();
    const rb = await applyIndexatie(
      { emailId: bon.id, klantId, percentage: 2, ingangsdatum: "2026-10-01", akkoordOp: null, periodeTmWeek: null, correcties: [], regels: [{ naam: "x", inzetId: id, nieuwTarief: 125, toepassen: true }] },
      null,
      db,
      { today: VANDAAG },
    );
    expect(rb.meldingen.join(" ")).toContain("klopte al niet met de historie");
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    await T.activeerGeplandeTarieven({ today: "2027-02-01" }, db);
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    expect((await T.tariefAfwijkingen(VANDAAG, db)).map((a) => a.inzetId)).toContain(id);
  });
});

describe("lijst afwijkingen: de twee knoppen", () => {
  it("Tarief op de inzet klopt: legt het bedrag vast per de datum die erbij hoort; het tarief op de inzet blijft; met audit-log", async () => {
    const id = await maakInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    expect((await listTariefAfwijkingen(VANDAAG)).map((a) => a.inzetId)).toContain(id);
    const r = await A.loopTariefNaActie({ inzetId: id, keuze: "kopie", tarief: "110.00" });
    expect(r.ok).toBe(true);
    expect(nl(r.message)).toBe("Vastgelegd in de historie: € 110,00 per 01-06-2025.");
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    expect(await historie(id)).toEqual([
      ["2025-01-01", "101.00", "initieel"],
      ["2025-06-01", "110.00", "handmatig"],
    ]);
    expect((await listTariefAfwijkingen(VANDAAG)).map((a) => a.inzetId)).not.toContain(id);
    const [log] = await audit(id, "tarief.nagelopen_inzet_klopt");
    expect(log.details).toMatchObject({ van: { bedrag: "110.00" }, vastgelegdPer: "2025-06-01" });
  });

  it("Tarief op de inzet klopt terwijl de historie een nieuwere regel heeft: die regel wordt verbeterd zodat ze gelijk zijn", async () => {
    const id = await maakInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01", "initieel"], ["105.00", "2026-01-01", "indexatie"]] });
    const a = (await T.tariefAfwijkingen(VANDAAG, db)).find((x) => x.inzetId === id)!;
    expect(a.kopieKloptPer).toBe("2026-01-01");
    await A.loopTariefNaActie({ inzetId: id, keuze: "kopie", tarief: "110.00" });
    expect(await historie(id)).toEqual([
      ["2025-01-01", "101.00", "initieel"],
      ["2026-01-01", "110.00", "indexatie"],
    ]);
    expect((await kopie(id))[0]).toBe("110.00");
    expect((await T.controleVan(db as never, id, VANDAAG)).soort).toBe("klopt");
  });

  it("Tarief op de inzet klopt zonder historie en zonder datum: wordt de beginregel", async () => {
    const id = await maakInzet({ tarief: "97.00", vanaf: null, start: null });
    expect(await A.loopTariefNaActie({ inzetId: id, keuze: "historie", tarief: "97.00" })).toMatchObject({ ok: false });
    expect(await A.loopTariefNaActie({ inzetId: id, keuze: "kopie", tarief: "97.00" })).toMatchObject({ ok: true });
    expect(await historie(id)).toEqual([[VANDAAG, "97.00", "initieel"]]);
    expect((await kopie(id))[0]).toBe("97.00");
    expect((await T.controleVan(db as never, id, VANDAAG)).soort).toBe("klopt");
  });

  it("Tarief op de inzet klopt verandert nooit het bedrag op de inzet: lukt gelijktrekken niet, dan gebeurt er niets", async () => {
    // Inzet zonder startdatum: de beginregel telt als "vanaf het begin", welke datum er ook op staat. Het bedrag op de
    // inzet vastleggen op die datum laat de latere regel (85) gelden; dan mag de inzet niet stil op 85 komen.
    const id = await maakInzet({ tarief: "90.00", vanaf: "2026-05-01", start: null, historie: [["80.00", "2026-05-01", "initieel"], ["85.00", "2026-03-01", "handmatig"]] });
    const r = await A.loopTariefNaActie({ inzetId: id, keuze: "kopie", tarief: "90.00" });
    expect(r.ok).toBe(false);
    expect(await kopie(id)).toEqual(["90.00", "2026-05-01"]);
    expect(await historie(id)).toEqual([
      ["2026-03-01", "85.00", "handmatig"],
      ["2026-05-01", "80.00", "initieel"],
    ]);
  });

  it("Historie klopt: zet het tarief op de inzet gelijk aan de historie; met audit-log", async () => {
    const id = await maakInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    const r = await A.loopTariefNaActie({ inzetId: id, keuze: "historie", tarief: "110.00" });
    expect(r).toMatchObject({ ok: true });
    expect(await kopie(id)).toEqual(["101.00", "2025-01-01"]);
    expect(await historie(id)).toEqual([["2025-01-01", "101.00", "initieel"]]);
    const [log] = await audit(id, "tarief.nagelopen_historie_klopt");
    expect(log.details).toMatchObject({ van: { bedrag: "110.00", geldigVanaf: "2025-06-01" }, naar: { bedrag: "101.00", geldigVanaf: "2025-01-01" } });
  });

  it("doet niets als het tarief intussen anders is dan wat de gebruiker zag, of als er niets meer afwijkt", async () => {
    const id = await maakInzet({ tarief: "110.00", vanaf: "2025-06-01", historie: [["101.00", "2025-01-01", "initieel"]] });
    expect(await A.loopTariefNaActie({ inzetId: id, keuze: "historie", tarief: "111.00" })).toMatchObject({ ok: false, message: expect.stringContaining("intussen gewijzigd") });
    expect(await kopie(id)).toEqual(["110.00", "2025-06-01"]);
    await A.loopTariefNaActie({ inzetId: id, keuze: "historie", tarief: "110.00" });
    expect(await A.loopTariefNaActie({ inzetId: id, keuze: "kopie", tarief: "101.00" })).toMatchObject({ ok: false, message: expect.stringContaining("klopt al") });
  });
});
