import { beforeAll, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { createTestDb } from "./helpers/test-db";
import type { Db } from "@/lib/db";
import { contracten, emailsIn, inzetten, klanten, medewerkers, tarieven, users } from "@/lib/db/schema";

/**
 * Testronde november 2026, blok 3: tarieven (B-069, B-100, B-113). Vaste datum van vandaag in alle aanroepen.
 */
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

const VANDAAG = "2026-11-11";
let db: Db;
let userId: string;
let klantId: string;
let contractId: string;
let approveExtraction: typeof import("@/lib/review/approve").approveExtraction;
let applyIndexatie: typeof import("@/lib/review/apply-indexatie").applyIndexatie;
let activeerGeplandeTarieven: typeof import("@/lib/inzetten/tarieven").activeerGeplandeTarieven;
let legTariefVast: typeof import("@/lib/inzetten/tarieven").legTariefVast;
let wijzigTarief: typeof import("@/app/(app)/inzetten/actions").wijzigTarief;

let nr = 0;
async function inzetMet(opts: { tarief: string; vanaf: string; start: string; historie?: Array<[string, string, "initieel" | "indexatie" | "handmatig"]> }) {
  const [m] = await db.insert(medewerkers).values({ naam: `Tarief Persoon ${++nr}`, naamGenormaliseerd: `persoon tarief ${nr}` }).returning();
  const [i] = await db
    .insert(inzetten)
    .values({ medewerkerId: m.id, klantId, contractId, functie: "Modelleur", status: "actief", einddatumType: "onbepaald", startdatum: opts.start, tarief: opts.tarief, tariefGeldigVanaf: opts.vanaf })
    .returning();
  for (const [bedrag, vanaf, reden] of opts.historie ?? []) await db.insert(tarieven).values({ inzetId: i.id, bedrag, geldigVanaf: vanaf, reden });
  return i;
}

async function tarievenbrief(inzetId: string, bedrag: number, geldigVanaf: string) {
  const huidig = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) }))?.tarief ?? null;
  const [mail] = await db.insert(emailsIn).values({ graphMessageId: `brief-${++nr}`, verwerkstatus: "te_beoordelen" }).returning();
  return approveExtraction(
    {
      emailId: mail.id,
      contract: {
        bestaandContractId: contractId,
        nummer: "RAM-1",
        titel: null,
        soort: "tarievenbrief",
        parentContractId: null,
        startdatum: geldigVanaf,
        einddatum: null,
        einddatumType: "onbepaald",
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
      // Zoals het beoordelingsscherm het verstuurt (B1): een aangevinkte regel lager dan het huidige tarief is een bewust akkoord.
      inzetTarieven: [{ inzetId, bedrag, geldigVanaf, functie: "Modelleur", toepassen: true, verlagingAkkoord: huidig !== null && bedrag < Number(huidig) }],
      personen: [],
    },
    userId,
    { today: VANDAAG },
  );
}

const historie = async (inzetId: string) =>
  (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] })).map((t) => [t.geldigVanaf, t.bedrag, t.reden]);
const inzet = async (id: string) => (await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))!;

describe("blok 3: tarieven", () => {
  beforeAll(async () => {
    db = (await createTestDb()) as unknown as Db;
    globalThis.__contractDb = db;
    ({ approveExtraction } = await import("@/lib/review/approve"));
    ({ applyIndexatie } = await import("@/lib/review/apply-indexatie"));
    ({ activeerGeplandeTarieven, legTariefVast } = await import("@/lib/inzetten/tarieven"));
    ({ wijzigTarief } = await import("@/app/(app)/inzetten/actions"));
    userId = (await db.insert(users).values({ email: "test@ci-engineers.com", naam: "Test" }).returning())[0].id;
    klantId = (await db.insert(klanten).values({ naam: "Tarief Klant", naamGenormaliseerd: "tarief klant" }).returning())[0].id;
    contractId = (await db.insert(contracten).values({ nummer: "RAM-1", soort: "raamovereenkomst", klantId, indexatie: "jaarlijks_cbs" }).returning())[0].id;
  });

  it("B-069: een tarief dat pas later ingaat wordt gepland, niet het huidige tarief; de dagelijkse run zet het op de ingangsdatum actief", async () => {
    const i = await inzetMet({ tarief: "99.00", vanaf: "2026-07-01", start: "2025-01-01", historie: [["99.00", "2026-07-01", "handmatig"]] });
    const r = await tarievenbrief(i.id, 101.5, "2027-01-01");
    expect(await inzet(i.id)).toMatchObject({ tarief: "99.00", tariefGeldigVanaf: "2026-07-01" });
    expect(await historie(i.id)).toContainEqual(["2027-01-01", "101.50", "indexatie"]);
    expect(r.tariefMeldingen.join(" ")).toMatch(/gepland/);
    await activeerGeplandeTarieven({ today: "2026-12-31" }, db);
    expect((await inzet(i.id)).tarief).toBe("99.00");
    await activeerGeplandeTarieven({ today: "2027-01-01" }, db);
    expect(await inzet(i.id)).toMatchObject({ tarief: "101.50", tariefGeldigVanaf: "2027-01-01" });
  });

  it("B-069: een late brief met een oudere ingangsdatum komt in de historie maar verandert het huidige tarief niet", async () => {
    const i = await inzetMet({ tarief: "99.00", vanaf: "2026-07-01", start: "2025-01-01", historie: [["92.00", "2025-01-01", "initieel"], ["99.00", "2026-07-01", "handmatig"]] });
    await tarievenbrief(i.id, 96.5, "2026-01-01");
    expect(await inzet(i.id)).toMatchObject({ tarief: "99.00", tariefGeldigVanaf: "2026-07-01" });
    expect(await historie(i.id)).toEqual([
      ["2025-01-01", "92.00", "initieel"],
      ["2026-01-01", "96.50", "indexatie"],
      ["2026-07-01", "99.00", "handmatig"],
    ]);
  });

  it("B-069: een oude indexatiebon zet een nieuwer tarief niet terug", async () => {
    const i = await inzetMet({ tarief: "108.15", vanaf: "2026-01-01", start: "2024-01-01", historie: [["105.00", "2024-01-01", "initieel"], ["108.15", "2026-01-01", "indexatie"]] });
    const [mail] = await db.insert(emailsIn).values({ graphMessageId: `bon-${++nr}`, verwerkstatus: "te_beoordelen" }).returning();
    await applyIndexatie(
      { emailId: mail.id, klantId, percentage: -3.8, ingangsdatum: "2025-01-01", akkoordOp: null, periodeTmWeek: null, correcties: [], regels: [{ naam: "x", inzetId: i.id, nieuwTarief: 101, toepassen: true, verlagingAkkoord: true }] },
      userId,
      db,
      { today: VANDAAG },
    );
    expect((await inzet(i.id)).tarief).toBe("108.15");
    expect(await historie(i.id)).toContainEqual(["2025-01-01", "101.00", "indexatie"]);
  });

  it("B-112/3C-F2: een bon met een lager tarief wordt zonder uitdrukkelijk akkoord niet toegepast, ook niet als de regel is aangevinkt", async () => {
    const i = await inzetMet({ tarief: "105.00", vanaf: "2024-01-01", start: "2024-01-01", historie: [["105.00", "2024-01-01", "initieel"]] });
    const [mail] = await db.insert(emailsIn).values({ graphMessageId: `bon-${++nr}`, verwerkstatus: "te_beoordelen" }).returning();
    const r = await applyIndexatie(
      { emailId: mail.id, klantId, percentage: -3.8, ingangsdatum: "2026-01-01", akkoordOp: null, periodeTmWeek: null, correcties: [], regels: [{ naam: "x", inzetId: i.id, nieuwTarief: 101, toepassen: true }] },
      userId,
      db,
      { today: VANDAAG },
    );
    expect((await inzet(i.id)).tarief).toBe("105.00");
    expect(r.bijgewerkt).toEqual([]);
    expect(r.overgeslagen.join(" ")).toMatch(/lager/);
    expect(await historie(i.id)).toEqual([["2024-01-01", "105.00", "initieel"]]);
  });

  it("B-113: een ingangsdatum vóór de start van de inzet wordt begrensd op de startdatum en gemeld", async () => {
    const i = await inzetMet({ tarief: "92.50", vanaf: "2026-10-11", start: "2026-10-11" });
    const r = await tarievenbrief(i.id, 96.5, "2026-01-01");
    expect(r.tariefMeldingen.join(" ")).toMatch(/begrensd op de startdatum 2026-10-11/);
    const h = await historie(i.id);
    expect(h.every(([vanaf]) => vanaf! >= "2026-10-11")).toBe(true);
    // B-100: het oorspronkelijke tarief staat in de historie.
    expect(h[0]).toEqual(["2026-10-11", "92.50", "initieel"]);
    expect(await inzet(i.id)).toMatchObject({ tarief: "96.50", tariefGeldigVanaf: "2026-10-11" });
  });

  it("B-100: het oorspronkelijke tarief komt bij de eerste wijziging in de historie; dezelfde ingangsdatum en reden vervangt", async () => {
    const i = await inzetMet({ tarief: "80.00", vanaf: "2026-01-01", start: "2026-01-01" });
    await db.transaction((tx) => legTariefVast(tx, { inzetId: i.id, bedrag: 84, geldigVanaf: "2026-06-01", reden: "indexatie", bron: "test", today: VANDAAG, verlagingAkkoord: false }));
    await db.transaction((tx) => legTariefVast(tx, { inzetId: i.id, bedrag: 85, geldigVanaf: "2026-06-01", reden: "indexatie", bron: "correctie", today: VANDAAG, verlagingAkkoord: false }));
    expect(await historie(i.id)).toEqual([
      ["2026-01-01", "80.00", "initieel"],
      ["2026-06-01", "85.00", "indexatie"],
    ]);
    expect((await inzet(i.id)).tarief).toBe("85.00");
  });

  it("B-100: een tarief van 0 of minder wordt bij handmatig wijzigen geweigerd", async () => {
    const i = await inzetMet({ tarief: "80.00", vanaf: "2026-01-01", start: "2026-01-01" });
    // B1: handmatig wijzigen gaat via "Tarief wijzigen" (het tariefveld is uit het inzetformulier).
    for (const tarief of ["0", "-5", "0,00"]) {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ inzetId: i.id, bedrag: tarief, geldigVanaf: "2026-06-01", reden: "handmatig", toelichting: "" })) fd.set(k, v);
      const r = await wijzigTarief(null, fd);
      expect(r, tarief).toMatchObject({ ok: false });
    }
    expect((await inzet(i.id)).tarief).toBe("80.00");
  });
});
