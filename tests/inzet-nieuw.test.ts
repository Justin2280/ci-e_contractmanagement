import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com", naam: "Test" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { inzetten, klanten, medewerkers, projecten, tarieven } = await import("@/lib/db/schema");
const { createInzet } = await import("@/app/(app)/inzetten/actions");

function formulier(velden: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(velden)) fd.set(k, v);
  return fd;
}

/** Roept createInzet aan; een doorverwijzing (bij succes) komt terug als { redirect }. */
async function maak(velden: Record<string, string>) {
  try {
    return await createInzet(null, formulier(velden));
  } catch (e) {
    const m = String(e).match(/NEXT_REDIRECT (\S+)/);
    if (m) return { redirect: m[1] };
    throw e;
  }
}

describe("nieuwe inzet zonder mail (R11)", () => {
  let klantId: string;
  let bestaandeId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(klanten).values({ naam: "Bouwbedrijf Noord", naamGenormaliseerd: "bouwbedrijf noord" }).returning();
    klantId = k.id;
    const [m] = await db.insert(medewerkers).values({ naam: "Walter Terpstra", naamGenormaliseerd: "terpstra w" }).returning();
    bestaandeId = m.id;
  });

  it("maakt een nieuwe medewerker aan, met een beginregel in de tariefhistorie, en stuurt door naar de inzet", async () => {
    const r = await maak({ medewerker: "Anna Jansen", klantId, startdatum: "2026-12-07", tarief: "1.000,50", einddatumType: "einde_opdracht", einddatum: "", functie: "Werkvoorbereider", nieuwProject: "Brug Zuid" });
    expect(r).toHaveProperty("redirect");
    const id = (r as { redirect: string }).redirect.split("/").pop()!;
    const inzet = await db.query.inzetten.findFirst({ where: eq(inzetten.id, id), with: { medewerker: true, project: true } });
    expect(inzet).toMatchObject({ klantId, startdatum: "2026-12-07", tarief: "1000.50", tariefGeldigVanaf: "2026-12-07", einddatumType: "einde_opdracht", einddatum: null, functie: "Werkvoorbereider", status: "actief" });
    expect(inzet?.medewerker).toMatchObject({ naam: "Anna Jansen", naamGenormaliseerd: "jansen anna" });
    expect(inzet?.project?.naam).toBe("Brug Zuid");
    const historie = await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, id) });
    expect(historie).toHaveLength(1);
    expect(historie[0]).toMatchObject({ bedrag: "1000.50", geldigVanaf: "2026-12-07", reden: "initieel" });
  });

  it("gebruikt een bestaande medewerker als de naam (anders gespeld) al bestaat", async () => {
    const r = await maak({ medewerker: "W. Terpstra", klantId, startdatum: "2026-12-01", tarief: "95,50", einddatumType: "vast", einddatum: "2027-06-30" });
    expect(r).toHaveProperty("redirect");
    const alle = await db.query.medewerkers.findMany();
    expect(alle.filter((m) => m.naamGenormaliseerd === "terpstra w")).toHaveLength(1);
    const id = (r as { redirect: string }).redirect.split("/").pop()!;
    expect((await db.query.inzetten.findFirst({ where: eq(inzetten.id, id) }))).toMatchObject({ medewerkerId: bestaandeId, einddatum: "2027-06-30", einddatumType: "vast", tarief: "95.50" });
  });

  it("hergebruikt een bestaand project van de klant met dezelfde naam", async () => {
    await maak({ medewerker: "Kees Bakker", klantId, startdatum: "2026-12-01", tarief: "90", einddatumType: "ntb", nieuwProject: "brug zuid" });
    expect((await db.query.projecten.findMany({ where: eq(projecten.klantId, klantId) })).length).toBe(1);
  });

  it("weigert ontbrekende of onzinnige invoer met Nederlandse meldingen en geeft de invoer terug", async () => {
    const aantal = (await db.query.inzetten.findMany()).length;
    const r = (await maak({ medewerker: "", klantId: "", startdatum: "", tarief: "abc", einddatumType: "vast", einddatum: "" })) as { ok: boolean; message: string; waarden: Record<string, string> };
    expect(r.ok).toBe(false);
    expect(r.message).toContain("Medewerker: vul dit in");
    expect(r.message).toContain("Klant: maak een keuze");
    expect(r.message).toContain("Startdatum: vul een geldige datum in");
    expect(r.message).toContain("Uurtarief: vul een bedrag in, bijvoorbeeld 95,50");
    expect(r.message).toContain("Einddatum: vul de einddatum in");
    expect(r.message).not.toMatch(/Invalid|expected|uuid|regex/i);
    expect(r.waarden.tarief).toBe("abc");
    expect((await db.query.inzetten.findMany()).length).toBe(aantal);
  });

  it("weigert tarief 0 en een einddatum vóór de startdatum", async () => {
    const r = (await maak({ medewerker: "Piet", klantId, startdatum: "2026-12-01", tarief: "0", einddatumType: "vast", einddatum: "2026-01-01" })) as { ok: boolean; message: string };
    expect(r.ok).toBe(false);
    expect(r.message).toContain("Uurtarief");
    expect(r.message).toContain("Einddatum: de einddatum ligt vóór de startdatum");
  });

  it("weigert een onbekende klant", async () => {
    const r = (await maak({ medewerker: "Piet", klantId: "00000000-0000-4000-8000-000000000000", startdatum: "2026-12-01", tarief: "90", einddatumType: "ntb" })) as { ok: boolean; message: string };
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/klant/i);
  });
});
