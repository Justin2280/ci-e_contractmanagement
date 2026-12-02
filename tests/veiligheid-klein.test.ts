import { beforeAll, describe, expect, it, vi } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";

process.env.DATABASE_URL = "pglite://memory";

// B-063: open redirect, doorlekkende databasefouten, beveiligingsheaders en de tenantcheck.

const ingelogd = true;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("@/auth", () => ({ auth: async () => null, signIn: async () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({
  requireUser: async () => ({ id: null, email: "test@ci-engineers.com", role: "gebruiker" }),
  getCurrentUser: async () => (ingelogd ? { id: null, email: "test@ci-engineers.com" } : null),
}));
vi.mock("@/lib/intake/sync", () => ({
  syncInbox: async () => {
    throw new DrizzleQueryError('select "id", "email_in_id" from "bijlagen" where "id" = $1', ["x"], new Error('invalid input syntax for type uuid: "x"'));
  },
}));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { klanten } = await import("@/lib/db/schema");
const { updateKlant } = await import("@/app/(app)/klanten/actions");
const { syncNow } = await import("@/app/(app)/inbox/actions");
const { default: LoginPage } = await import("@/app/(auth)/login/page");
const { veiligPad } = await import("@/lib/veilig-pad");
const { tenantToegestaan } = await import("@/lib/auth/allowlist");
const { default: nextConfig } = await import("@/next.config");

async function loginRedirect(callbackUrl: string): Promise<string | undefined> {
  try {
    await LoginPage({ searchParams: Promise.resolve({ callbackUrl }) } as never);
  } catch (err) {
    return (err as { url?: string }).url;
  }
  return undefined;
}

describe("B-063: kleine veiligheidspunten", () => {
  beforeAll(async () => {
    await runMigrations(db);
  });

  it("login stuurt alleen door naar een pad binnen de app", async () => {
    expect(await loginRedirect("/inzetten?x=1")).toBe("/inzetten?x=1");
    expect(await loginRedirect("https://evil.example/login")).toBe("/");
    expect(await loginRedirect("//evil.example")).toBe("/");
    expect(await loginRedirect("/\\evil.example")).toBe("/");
    expect(veiligPad("/\t/evil.example")).toBe("/");
    expect(veiligPad("javascript:alert(1)")).toBe("/");
    expect(veiligPad(undefined)).toBe("/");
  });

  it("klant hernoemen naar een bestaande naam geeft een nette melding", async () => {
    await db.insert(klanten).values({ naam: "Alfa Bouw", naamGenormaliseerd: "alfa bouw" });
    const [b] = await db.insert(klanten).values({ naam: "Beta", naamGenormaliseerd: "beta" }).returning();
    const fd = new FormData();
    for (const [k, v] of Object.entries({ id: b.id, naam: "Alfa Bouw", soort: b.soort, aliassen: "", kvk: "", factuurEmail: "", factuurEisen: "", portal: "", notities: "" })) fd.set(k, v);
    const r = await updateKlant(null, fd);
    expect(r).toEqual({ ok: false, message: "Er bestaat al een klant met deze naam" });
    // Eigen naam (andere schrijfwijze) opslaan mag gewoon.
    fd.set("naam", "BETA");
    expect((await updateKlant(null, fd))?.ok).toBe(true);
  });

  it("geeft geen SQL-tekst terug aan de gebruiker", async () => {
    const fout = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await syncNow();
    expect(r?.ok).toBe(false);
    expect(r?.message).not.toMatch(/select|query|bijlagen|uuid/i);
    expect(fout).toHaveBeenCalled();
    fout.mockRestore();
  });

  it("zet beveiligingsheaders voor de hele app", async () => {
    const regels = await nextConfig.headers!();
    const alles = regels.find((r) => r.source === "/:path*");
    const h = Object.fromEntries((alles?.headers ?? []).map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["x-frame-options"]).toBe("DENY");
  });

  it("tenantcheck faalt dicht in productie", () => {
    const T = "11111111-2222-3333-4444-555555555555";
    // productie
    expect(tenantToegestaan(T, { NODE_ENV: "production", AZURE_TENANT_ID: T })).toBe(true);
    expect(tenantToegestaan("99999999-2222-3333-4444-555555555555", { NODE_ENV: "production", AZURE_TENANT_ID: T })).toBe(false);
    expect(tenantToegestaan(undefined, { NODE_ENV: "production", AZURE_TENANT_ID: T })).toBe(false);
    // Geen tenant ingesteld: niet op tenant toetsen (voorkomt dat een ontbrekende instelling iedereen buitensluit).
    expect(tenantToegestaan(T, { NODE_ENV: "production" })).toBe(true);
    // tenant uit de issuer als AZURE_TENANT_ID ontbreekt
    expect(tenantToegestaan(T, { NODE_ENV: "production", AUTH_MICROSOFT_ENTRA_ID_ISSUER: `https://login.microsoftonline.com/${T}/v2.0` })).toBe(true);
    expect(tenantToegestaan(T, { NODE_ENV: "production", AUTH_MICROSOFT_ENTRA_ID_ISSUER: "https://login.microsoftonline.com/common/v2.0" })).toBe(true);
    // lokaal blijft het zoals het was
    expect(tenantToegestaan(undefined, { NODE_ENV: "development" })).toBe(true);
    expect(tenantToegestaan("99999999-2222-3333-4444-555555555555", { NODE_ENV: "development", AZURE_TENANT_ID: T })).toBe(false);
  });
});
