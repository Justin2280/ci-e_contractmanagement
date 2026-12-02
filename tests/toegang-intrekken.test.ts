import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";
delete process.env.AUTH_DEV_BYPASS_EMAIL;

// B-061: toegang intrekken (actief = uit, of uit ALLOWED_EMAILS) moet direct werken, ook met een geldige sessie.

let sessie: { user: { email: string; name?: string; oid?: string } } | null = null;
vi.mock("@/auth", () => ({ auth: async () => sessie }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { users } = await import("@/lib/db/schema");
const { getCurrentUser, requireUser } = await import("@/lib/auth/current-user");
const { updateUser } = await import("@/app/(app)/instellingen/actions");

function alsGebruiker(email: string) {
  sessie = { user: { email, name: email.split("@")[0] } };
}

function gebruikerFormulier(u: { id: string; naam: string | null; email: string; role: string; actief: boolean }) {
  const fd = new FormData();
  fd.set("id", u.id);
  fd.set("naam", u.naam ?? "x");
  fd.set("email", u.email);
  fd.set("mailboxUpn", u.email);
  fd.set("role", u.role);
  if (u.actief) fd.set("actief", "on");
  return fd;
}

describe("toegang intrekken", () => {
  beforeAll(async () => {
    await runMigrations(db);
  });
  beforeEach(() => {
    delete process.env.ALLOWED_EMAILS;
  });

  it("een inactieve gebruiker is niet ingelogd, ook met een geldige sessie", async () => {
    alsGebruiker("baas@ci-engineers.com"); // eerste gebruiker wordt admin
    expect((await getCurrentUser())?.role).toBe("admin");
    alsGebruiker("oud@ci-engineers.com");
    const oud = await getCurrentUser();
    expect(oud?.email).toBe("oud@ci-engineers.com");
    await db.update(users).set({ actief: false }).where(eq(users.id, oud!.id));
    expect(await getCurrentUser()).toBeNull();
    await expect(requireUser()).rejects.toThrow();
  });

  it("toetst ALLOWED_EMAILS per verzoek", async () => {
    alsGebruiker("baas@ci-engineers.com");
    process.env.ALLOWED_EMAILS = "baas@ci-engineers.com, iemand@ci-engineers.com";
    expect(await getCurrentUser()).not.toBeNull();
    process.env.ALLOWED_EMAILS = "iemand@ci-engineers.com";
    expect(await getCurrentUser()).toBeNull();
    alsGebruiker("nieuw@ci-engineers.com");
    expect(await getCurrentUser()).toBeNull();
    expect(await db.query.users.findFirst({ where: eq(users.email, "nieuw@ci-engineers.com") })).toBeUndefined();
  });

  it("de enige actieve admin kan zichzelf niet op inactief zetten of zijn adminrol afnemen", async () => {
    alsGebruiker("baas@ci-engineers.com");
    const baas = (await getCurrentUser())!;
    const zonderActief = await updateUser({ ok: true }, gebruikerFormulier({ ...baas, actief: false }));
    expect(zonderActief?.ok).toBe(false);
    expect(zonderActief?.message).toMatch(/enige actieve beheerder/i);
    const zonderRol = await updateUser({ ok: true }, gebruikerFormulier({ ...baas, role: "gebruiker" }));
    expect(zonderRol?.ok).toBe(false);
    const nu = await db.query.users.findFirst({ where: eq(users.id, baas.id) });
    expect(nu).toMatchObject({ role: "admin", actief: true });

    // Met een tweede actieve admin mag het wel.
    const [tweede] = await db.insert(users).values({ email: "tweede@ci-engineers.com", role: "admin" }).returning();
    expect(tweede.actief).toBe(true);
    expect((await updateUser({ ok: true }, gebruikerFormulier({ ...baas, role: "gebruiker" })))?.ok).toBe(true);
  });
});
