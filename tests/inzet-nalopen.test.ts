import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

// A2: de oude statussen "In contact" en "Verlengen" bestaan niet meer. Zulke inzetten staan op de pagina Inzetten
// in een lijst om na te lopen; "Klopt zo" zet de opgeslagen status op actief, waarna ze uit die lijst verdwijnen.
// Het inzetformulier zet geen status meer.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { auditLog, inzetten, klanten, medewerkers } = await import("@/lib/db/schema");
const { bevestigOudeStatus, updateInzet } = await import("@/app/(app)/inzetten/actions");
const { aantalNaTeLopen, listInzetten, parseInzetFilter } = await import("@/lib/queries/inzetten");

let mId: string;
let kId: string;
const maak = async (status: "actief" | "verlengen" | "in_contact" | "contract_wachten" | "beeindigd", extra: Partial<typeof inzetten.$inferInsert> = {}) =>
  (await db.insert(inzetten).values({ medewerkerId: mId, klantId: kId, status, startdatum: "2025-03-01", einddatumType: "ntb", ...extra }).returning())[0];
const status = async (id: string) => (await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))!.status;

describe("oude statussen nalopen", () => {
  beforeAll(async () => {
    await runMigrations(db);
    kId = (await db.insert(klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning())[0].id;
    mId = (await db.insert(medewerkers).values({ naam: "Piet", naamGenormaliseerd: "piet" }).returning())[0].id;
  });

  it("de lijst 'nalopen' toont precies de inzetten op 'In contact' of 'Verlengen'", async () => {
    const contact = await maak("in_contact", { startdatum: "2024-01-01" });
    const verlengen = await maak("verlengen", { einddatumType: "vast", einddatum: "2026-01-31" });
    await maak("actief");
    await maak("contract_wachten");
    await maak("beeindigd", { einddatumType: "vast", einddatum: "2025-12-31" });
    expect(await aantalNaTeLopen()).toBe(2);
    const lijst = await listInzetten({ status: "nalopen", today: "2026-12-02" });
    expect(lijst.map((i) => i.id).sort()).toEqual([contact.id, verlengen.id].sort());
  });

  it("'Klopt zo' zet de status op actief; daarna staat de inzet niet meer in de lijst", async () => {
    const i = await maak("in_contact");
    const voor = await aantalNaTeLopen();
    expect(await bevestigOudeStatus({ id: i.id })).toMatchObject({ ok: true });
    expect(await status(i.id)).toBe("actief");
    expect(await aantalNaTeLopen()).toBe(voor - 1);
    const log = await db.query.auditLog.findFirst({ where: eq(auditLog.entiteitId, i.id) });
    expect(log).toMatchObject({ actie: "inzet.oude_status_klopt", details: { van: "in_contact" } });
  });

  it("raakt een inzet die intussen anders staat niet aan (bv. al beëindigd)", async () => {
    const i = await maak("beeindigd", { einddatumType: "vast", einddatum: "2025-12-31" });
    expect(await bevestigOudeStatus({ id: i.id })).toMatchObject({ ok: false });
    expect(await status(i.id)).toBe("beeindigd");
    expect((await bevestigOudeStatus({ id: "geen-uuid" })).ok).toBe(false);
  });

  it("oude filterwaarden in de URL verwijzen door naar het nieuwe filter", () => {
    expect(parseInzetFilter(undefined)).toEqual({ status: "actueel", doorverwijzen: false });
    expect(parseInzetFilter("lopend")).toEqual({ status: "actueel", doorverwijzen: true });
    expect(parseInzetFilter("in_contact")).toEqual({ status: "nalopen", doorverwijzen: true });
    expect(parseInzetFilter("verlengen")).toEqual({ status: "nalopen", doorverwijzen: true });
    expect(parseInzetFilter("contract_wachten")).toEqual({ status: "contract_ontbreekt", doorverwijzen: true });
    expect(parseInzetFilter("actief")).toEqual({ status: "loopt", doorverwijzen: true });
    expect(parseInzetFilter("beeindigd")).toEqual({ status: "beeindigd", doorverwijzen: false });
    expect(parseInzetFilter("onzin")).toEqual({ status: "actueel", doorverwijzen: true });
  });
});

describe("inzetformulier zet geen status meer", () => {
  it("opslaan laat de opgeslagen status ongemoeid, ook als er (uit een oud formulier) een status meekomt", async () => {
    for (const oud of ["in_contact", "beeindigd", "contract_wachten"] as const) {
      const i = await maak(oud, oud === "beeindigd" ? { einddatumType: "vast", einddatum: "2025-12-31" } : {});
      const fd = new FormData();
      const velden: Record<string, string> = {
        id: i.id,
        status: "actief",
        startdatum: "2025-03-01",
        einddatum: oud === "beeindigd" ? "2025-12-31" : "",
        einddatumType: oud === "beeindigd" ? "vast" : "ntb",
        functie: "Modelleur",
        inzetOmvang: "",
        tarief: "",
        tariefGeldigVanaf: "",
        actiehouderUserId: "",
        contactpersoonId: "",
        leidinggevende: "",
        contractnummerTekst: "",
        notities: "",
        tariefOpslag: "",
        tariefOpslagToelichting: "",
      };
      for (const [k, v] of Object.entries(velden)) fd.set(k, v);
      expect(await updateInzet(null, fd)).toMatchObject({ ok: true });
      const na = await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) });
      expect(na).toMatchObject({ status: oud, functie: "Modelleur" });
    }
  });
});
