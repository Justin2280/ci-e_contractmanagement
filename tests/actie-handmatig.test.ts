import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ({ id: "00000000-0000-4000-8000-000000000001", email: "test@ci-engineers.com" }) }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { acties, users } = await import("@/lib/db/schema");
const { createActie, wijsActieToe, zetActieStatus } = await import("@/app/(app)/acties/actions");

/** Formulierdata zoals de browser hem stuurt: alleen de velden die in het formulier staan (B-111). */
function form(velden: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(velden)) fd.set(k, v);
  return fd;
}

describe("handmatige actie toevoegen (B-111)", () => {
  let userId: string;
  beforeAll(async () => {
    await runMigrations(db);
    const [u] = await db.insert(users).values({ id: "00000000-0000-4000-8000-000000000001", email: "test@ci-engineers.com", naam: "Test" }).returning();
    userId = u.id;
  });

  it("werkt zonder datum en zonder toegewezen gebruiker (lege velden)", async () => {
    const r = await createActie(null, form({ titel: "Bel Nancy", vervaldatum: "", toegewezenUserId: "", omschrijving: "" }));
    expect(r).toMatchObject({ ok: true });
    const a = await db.query.acties.findFirst({ where: eq(acties.titel, "Bel Nancy") });
    expect(a).toMatchObject({ soort: "handmatig", vervaldatum: null, toegewezenUserId: null, omschrijving: null, inzetId: null, status: "open" });
  });

  it("werkt als optionele velden helemaal ontbreken", async () => {
    const r = await createActie(null, form({ titel: "Alleen een titel" }));
    expect(r).toMatchObject({ ok: true });
    expect(await db.query.acties.findFirst({ where: eq(acties.titel, "Alleen een titel") })).toBeTruthy();
  });

  it("werkt met datum, toegewezen gebruiker, soort en omschrijving", async () => {
    const r = await createActie(null, form({ titel: "Contract VHB", vervaldatum: "2026-12-10", toegewezenUserId: userId, omschrijving: "  nabellen  ", soort: "contract_opvragen" }));
    expect(r).toMatchObject({ ok: true });
    const a = await db.query.acties.findFirst({ where: eq(acties.titel, "Contract VHB") });
    expect(a).toMatchObject({ soort: "contract_opvragen", vervaldatum: "2026-12-10", toegewezenUserId: userId, omschrijving: "nabellen" });
  });

  it("geeft een nette Nederlandse melding bij een lege titel en maakt niets aan", async () => {
    const voor = (await db.query.acties.findMany()).length;
    const r = await createActie(null, form({ titel: "   ", vervaldatum: "" }));
    expect(r?.ok).toBe(false);
    expect(r?.message).toBe("Vul een titel in.");
    expect((await db.query.acties.findMany()).length).toBe(voor);
  });

  it("weigert een ongeldige datum en een soort die je niet met de hand aanmaakt", async () => {
    expect((await createActie(null, form({ titel: "x", vervaldatum: "morgen" })))?.message).toBe("Vul een geldige datum in.");
    expect((await createActie(null, form({ titel: "x", soort: "urenbon_opvragen" })))?.message).toBe("Kies een soort uit de lijst.");
    expect((await createActie(null, form({ titel: "x", toegewezenUserId: "iemand" })))?.message).toBe("Kies een collega uit de lijst.");
    expect((await createActie(null, form({ titel: "x", toegewezenUserId: "00000000-0000-4000-8000-0000000000ff" })))?.message).toBe("Kies een collega uit de lijst.");
  });
});

describe("toewijzen en afronden met terugkoppeling (B-116)", () => {
  it("wijst direct toe, ook aan niemand, en weigert een onbekende collega", async () => {
    const a = await db.query.acties.findFirst({ where: eq(acties.titel, "Bel Nancy") });
    expect(await wijsActieToe({ ids: [a!.id], userId: "00000000-0000-4000-8000-000000000001" })).toEqual({ ok: true, message: "Toegewezen aan Test" });
    expect((await db.query.acties.findFirst({ where: eq(acties.id, a!.id) }))?.toegewezenUserId).toBe("00000000-0000-4000-8000-000000000001");
    expect(await wijsActieToe({ ids: [a!.id], userId: "" })).toEqual({ ok: true, message: "Toegewezen aan niemand" });
    expect((await db.query.acties.findFirst({ where: eq(acties.id, a!.id) }))?.toegewezenUserId).toBeNull();
    expect((await wijsActieToe({ ids: [a!.id], userId: "00000000-0000-4000-8000-0000000000ff" }))?.ok).toBe(false);
    // Een hele kaart tegelijk: alle acties van de inzet krijgen dezelfde actiehouder.
    const b = await db.query.acties.findFirst({ where: eq(acties.titel, "Alleen een titel") });
    expect((await wijsActieToe({ ids: [a!.id, b!.id], userId: "00000000-0000-4000-8000-000000000001" }))?.ok).toBe(true);
    for (const id of [a!.id, b!.id]) expect((await db.query.acties.findFirst({ where: eq(acties.id, id) }))?.toegewezenUserId).toBe("00000000-0000-4000-8000-000000000001");
    await wijsActieToe({ ids: [a!.id, b!.id], userId: "" });
  });

  it("rondt af, negeert en heropent met een melding die de actie noemt", async () => {
    const a = await db.query.acties.findFirst({ where: eq(acties.titel, "Bel Nancy") });
    expect(await zetActieStatus({ id: a!.id, status: "afgerond" })).toEqual({ ok: true, message: "Afgerond: Bel Nancy" });
    expect((await db.query.acties.findFirst({ where: eq(acties.id, a!.id) }))?.status).toBe("afgerond");
    expect(await zetActieStatus({ id: a!.id, status: "open" })).toEqual({ ok: true, message: "Weer open: Bel Nancy" });
    expect(await zetActieStatus({ id: a!.id, status: "genegeerd" })).toEqual({ ok: true, message: "Genegeerd: Bel Nancy" });
    expect((await zetActieStatus({ id: a!.id, status: "weg" }))?.ok).toBe(false);
    expect((await zetActieStatus({ id: "00000000-0000-4000-8000-0000000000aa", status: "afgerond" }))?.ok).toBe(false);
  });
});
