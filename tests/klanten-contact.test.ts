import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: null, email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { contactpersonen, klanten } = await import("@/lib/db/schema");
const { updateContactpersoon, addContactpersoon, updateKlant, createKlant } = await import("@/app/(app)/klanten/actions");

const fd = (velden: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(velden)) f.set(k, v);
  return f;
};

describe("klanten en contactpersonen (B-093, B-107, B-081)", () => {
  let klantId: string;
  let nancyId: string;
  let erikId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [k] = await db.insert(klanten).values({ naam: "Van Hattum en Blankevoort", naamGenormaliseerd: "van hattum en blankevoort", aliassen: ["VHB"] }).returning();
    klantId = k.id;
    const [n] = await db.insert(contactpersonen).values({ klantId, naam: "Nancy Hage", email: "n.hage@vhb.example", enqueteJaarlijks: true }).returning();
    const [e] = await db.insert(contactpersonen).values({ klantId, naam: "Erik Smit", email: "e.smit@vhb.example" }).returning();
    nancyId = n.id;
    erikId = e.id;
  });

  it("zet het jaarlijkse vinkje bij het vorige contact uit als een tweede het krijgt, en meldt dat", async () => {
    const r = await updateContactpersoon(null, fd({ id: erikId, klantId, naam: "Erik Smit", email: "e.smit@vhb.example", telefoon: "", rol: "", enqueteJaarlijks: "on" }));
    expect(r).toMatchObject({ ok: true });
    expect(r?.message).toContain("Nancy Hage");
    const nancy = await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.id, nancyId) });
    const erik = await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.id, erikId) });
    expect(nancy?.enqueteJaarlijks).toBe(false);
    expect(erik?.enqueteJaarlijks).toBe(true);
  });

  it("geeft een duidelijke melding bij een ongeldig e-mailadres of lege naam, en slaat niets op", async () => {
    const r = await updateContactpersoon(null, fd({ id: erikId, klantId, naam: "", email: "geen-mailadres", telefoon: "", rol: "" }));
    expect(r?.ok).toBe(false);
    expect(r?.message).toContain("Naam: vul dit in");
    expect(r?.message).toContain("E-mail: geen geldig e-mailadres");
    expect(r?.waarden?.email).toBe("geen-mailadres");
    expect((await db.query.contactpersonen.findFirst({ where: eq(contactpersonen.id, erikId) }))?.naam).toBe("Erik Smit");
    const r2 = await addContactpersoon(null, fd({ klantId, naam: "Piet", email: "piet@", telefoon: "", rol: "" }));
    expect(r2?.message).toContain("E-mail: geen geldig e-mailadres");
  });

  it("controleert factuur-e-mail en KvK-nummer van de klant", async () => {
    const basis = { id: klantId, naam: "Van Hattum en Blankevoort", soort: "aannemer", aliassen: "VHB", factuurEisen: "", portal: "", notities: "" };
    const r = await updateKlant(null, fd({ ...basis, kvk: "abc", factuurEmail: "geen-mailadres" }));
    expect(r?.ok).toBe(false);
    expect(r?.message).toContain("KvK-nummer: vul 8 cijfers in");
    expect(r?.message).toContain("Factuur-e-mail: geen geldig e-mailadres");
    expect(await updateKlant(null, fd({ ...basis, kvk: "1234 5678", factuurEmail: "facturen@vhb.example" }))).toMatchObject({ ok: true });
    expect((await db.query.klanten.findFirst({ where: eq(klanten.id, klantId) }))?.kvk).toBe("12345678");
  });

  it("weigert een nieuwe klant die al als andere naam (alias) van een klant bekend is", async () => {
    const r = await createKlant(null, fd({ naam: "VHB", soort: "aannemer", aliassen: "", kvk: "" }));
    expect(r?.ok).toBe(false);
    expect(r?.message).toContain("Van Hattum en Blankevoort");
    expect(r?.waarden?.naam).toBe("VHB");
  });
});
