import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { contactpersonen, contracten, inzetten, klanten, medewerkers, tarieven } = await import("@/lib/db/schema");
const { updateInzet } = await import("@/app/(app)/inzetten/actions");

/** De velden zoals het inzetformulier ze verstuurt; een niet-aangevinkt vakje zit niet in de formulierdata. */
function formulier(id: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  const velden: Record<string, string> = {
    id,
    status: "actief",
    startdatum: "2026-10-12",
    einddatum: "",
    einddatumType: "einde_opdracht",
    functie: "Modelleur",
    inzetOmvang: "",
    tarief: "92,50",
    tariefGeldigVanaf: "",
    actiehouderUserId: "",
    contactpersoonId: "",
    enqueteContactpersoonId: "",
    leidinggevende: "",
    contractnummerTekst: "",
    notities: "",
    tariefOpslag: "",
    tariefOpslagToelichting: "",
    ...extra,
  };
  for (const [k, v] of Object.entries(velden)) fd.set(k, v);
  return fd;
}

describe("inzet opslaan", () => {
  let inzetId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(medewerkers).values({ naam: "Boris Prins", naamGenormaliseerd: "prins b" }).returning();
    const [i] = await db.insert(inzetten).values({ medewerkerId: m.id, klantId: k.id, status: "actief", startdatum: "2026-10-12", einddatumType: "einde_opdracht" }).returning();
    inzetId = i.id;
  });

  it("slaagt als 'startdatum nog niet definitief' niet is aangevinkt (veld ontbreekt dan in de formulierdata)", async () => {
    const r = await updateInzet(null, formulier(inzetId));
    expect(r).toMatchObject({ ok: true });
    const na = await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) });
    expect(na).toMatchObject({ functie: "Modelleur", tarief: "92.50", startdatumVoorlopig: false });
  });

  it("zet de startdatum op voorlopig als het vakje is aangevinkt, en weer terug als het uit staat", async () => {
    expect(await updateInzet(null, formulier(inzetId, { startdatumVoorlopig: "on" }))).toMatchObject({ ok: true });
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) }))?.startdatumVoorlopig).toBe(true);
    expect(await updateInzet(null, formulier(inzetId))).toMatchObject({ ok: true });
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) }))?.startdatumVoorlopig).toBe(false);
  });

  it("B-101: bij een andere klant worden de contacten losgekoppeld en waarschuwt de melding voor het contract van de vorige klant", async () => {
    const [oud] = await db.insert(klanten).values({ naam: "Oude Klant", naamGenormaliseerd: "oude klant" }).returning();
    const [nieuw] = await db.insert(klanten).values({ naam: "Nieuwe Klant", naamGenormaliseerd: "nieuwe klant" }).returning();
    const [m] = await db.insert(medewerkers).values({ naam: "Wissel Klant", naamGenormaliseerd: "klant wissel" }).returning();
    const [cp] = await db.insert(contactpersonen).values({ klantId: oud.id, naam: "Piet Oud" }).returning();
    const [c] = await db.insert(contracten).values({ nummer: "OUD-1", klantId: oud.id }).returning();
    const [i] = await db
      .insert(inzetten)
      .values({ medewerkerId: m.id, klantId: oud.id, contractId: c.id, contactpersoonId: cp.id, enqueteContactpersoonId: cp.id, status: "actief", startdatum: "2026-10-12", einddatumType: "einde_opdracht" })
      .returning();
    const r = await updateInzet(null, formulier(i.id, { klantId: nieuw.id, contactpersoonId: cp.id, enqueteContactpersoonId: cp.id }));
    expect(r).toMatchObject({ ok: true });
    expect(r?.message).toContain("OUD-1 hoort bij Oude Klant");
    expect(await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) })).toMatchObject({ klantId: nieuw.id, contactpersoonId: null, enqueteContactpersoonId: null, contractId: c.id });
  });

  it("B-100: bij een handmatig gewijzigd tarief blijft het oorspronkelijke tarief in de historie staan, en twee keer opslaan stapelt niet", async () => {
    const [m] = await db.insert(medewerkers).values({ naam: "Tara Rief", naamGenormaliseerd: "rief tara" }).returning();
    const klantId = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) }))!.klantId;
    const [i] = await db.insert(inzetten).values({ medewerkerId: m.id, klantId, status: "actief", startdatum: "2025-03-01", einddatumType: "einde_opdracht", tarief: "88.00" }).returning();
    const historie = async () =>
      (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, i.id) })).map((t) => [t.geldigVanaf, t.bedrag, t.reden]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));

    expect(await updateInzet(null, formulier(i.id, { startdatum: "2025-03-01", tarief: "92,50", tariefGeldigVanaf: "2026-01-01" }))).toMatchObject({ ok: true });
    expect(await historie()).toEqual([
      ["2025-03-01", "88.00", "initieel"],
      ["2026-01-01", "92.50", "handmatig"],
    ]);

    // Typefout herstellen met dezelfde ingangsdatum: de regel wordt vervangen, er komt geen tweede bij.
    expect(await updateInzet(null, formulier(i.id, { startdatum: "2025-03-01", tarief: "92,75", tariefGeldigVanaf: "2026-01-01" }))).toMatchObject({ ok: true });
    expect(await historie()).toEqual([
      ["2025-03-01", "88.00", "initieel"],
      ["2026-01-01", "92.75", "handmatig"],
    ]);
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.tarief).toBe("92.75");
  });
  it("hertest C (B-100): een handmatige wijziging met de ingangsdatum van een bestaande regel verbetert die regel, er komen geen twee regels op één datum", async () => {
    const [m] = await db.insert(medewerkers).values({ naam: "Dubbel Datum", naamGenormaliseerd: "datum dubbel" }).returning();
    const klantId = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId) }))!.klantId;
    const [i] = await db
      .insert(inzetten)
      .values({ medewerkerId: m.id, klantId, status: "actief", startdatum: "2024-01-01", einddatumType: "einde_opdracht", tarief: "104.60", tariefGeldigVanaf: "2025-01-01" })
      .returning();
    await db.insert(tarieven).values([
      { inzetId: i.id, bedrag: "100.00", geldigVanaf: "2024-01-01", reden: "initieel", bron: "Oorspronkelijk tarief" },
      { inzetId: i.id, bedrag: "104.60", geldigVanaf: "2025-01-01", reden: "indexatie", bron: "Indexatie 2025: 4.6%" },
    ]);
    const historie = async () =>
      (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, i.id) })).map((t) => [t.geldigVanaf, t.bedrag, t.reden]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    // Het formulier vult "geldig vanaf" met de datum van het huidige tarief: wie alleen het bedrag aanpast, verstuurt dus dezelfde datum.
    expect(await updateInzet(null, formulier(i.id, { startdatum: "2024-01-01", tarief: "1.000,50", tariefGeldigVanaf: "2025-01-01" }))).toMatchObject({ ok: true });
    expect(await updateInzet(null, formulier(i.id, { startdatum: "2024-01-01", tarief: "104,00", tariefGeldigVanaf: "2025-01-01" }))).toMatchObject({ ok: true });
    expect(await historie()).toEqual([
      ["2024-01-01", "100.00", "initieel"],
      ["2025-01-01", "104.00", "indexatie"],
    ]);
    const regel = (await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, i.id) })).find((t) => t.geldigVanaf === "2025-01-01")!;
    expect(regel.bron).toContain("verbeterd door");
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, i.id) }))!.tarief).toBe("104.00");
  });
});
