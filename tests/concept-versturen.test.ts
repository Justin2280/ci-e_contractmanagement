import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";
process.env.GRAPH_SHARED_MAILBOX = "contracten@ci-engineers.com";

// B-050: versturen controleert of het concept nog een concept is; een dubbelklik verstuurt niet twee keer.

const sendMail = vi.fn(async () => {
  // Graph doet er even over: zo overlappen twee gelijktijdige klikken echt.
  await new Promise((r) => setTimeout(r, 20));
});
vi.mock("@/lib/graph/mail", () => ({ sendMail, createDraft: vi.fn() }));
vi.mock("@/lib/graph/client", () => ({ graphConfigured: () => true, sharedMailbox: () => "contracten@ci-engineers.com" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
let ik: { id: string; email: string; naam: string; mailboxUpn: string | null; role: string; actief: boolean };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => ik }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { acties, emailsUit, users } = await import("@/lib/db/schema");
const { markeerVerstuurdVanuitOutlook, saveConcept } = await import("@/app/(app)/acties/[id]/mail/actions");

function formulier(mailId: string, actieId: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ id: mailId, actieId, aan: "klant@example.com", cc: "", onderwerp: "Verlenging", body: "Beste klant,", mode: "send" })) fd.set(k, v);
  return fd;
}

describe("concept versturen", () => {
  beforeAll(async () => {
    await runMigrations(db);
    const [u] = await db.insert(users).values({ email: "j.deweert@ci-engineers.com", naam: "Justin" }).returning();
    ik = { id: u.id, email: u.email, naam: "Justin", mailboxUpn: null, role: "admin", actief: true };
  });

  it("verstuurt bij een dubbelklik maar één keer", async () => {
    const [a] = await db.insert(acties).values({ soort: "verlenging_uitvragen", titel: "Verlenging", status: "conceptmail_klaar" }).returning();
    const [m] = await db.insert(emailsUit).values({ actieId: a.id, aan: "klant@example.com", onderwerp: "Verlenging", body: "Beste klant,", status: "concept" }).returning();
    const [r1, r2] = await Promise.all([saveConcept(null, formulier(m.id, a.id)), saveConcept(null, formulier(m.id, a.id))]);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect([r1?.ok, r2?.ok].sort()).toEqual([false, true]);
    expect([r1, r2].find((r) => !r?.ok)?.message).toContain("al verstuurd");
    // Ook later nog eens indienen (terugknop) verstuurt niet opnieuw en telt niet als herinnering.
    const r3 = await saveConcept(null, formulier(m.id, a.id));
    expect(r3?.ok).toBe(false);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect((await db.query.acties.findFirst({ where: eq(acties.id, a.id) }))!.herinneringen).toBe(0);
  });

  it("zet het concept terug als versturen mislukt, zodat opnieuw proberen kan", async () => {
    const [a] = await db.insert(acties).values({ soort: "verlenging_uitvragen", titel: "Verlenging 2", status: "conceptmail_klaar" }).returning();
    const [m] = await db.insert(emailsUit).values({ actieId: a.id, aan: "klant@example.com", onderwerp: "Verlenging", body: "Beste klant,", status: "concept" }).returning();
    sendMail.mockImplementationOnce(async () => {
      throw new Error("Graph 503");
    });
    const r = await saveConcept(null, formulier(m.id, a.id));
    expect(r?.ok).toBe(false);
    expect((await db.query.emailsUit.findFirst({ where: eq(emailsUit.id, m.id) }))!.status).toBe("concept");
    expect((await saveConcept(null, formulier(m.id, a.id)))?.ok).toBe(true);
  });
  it("eindcontrole: een opgeslagen concept dat je zelf vanuit Outlook verstuurt (zonder mailkoppeling) is als verstuurd vast te leggen, één keer", async () => {
    const [a] = await db.insert(acties).values({ soort: "verlenging_uitvragen", titel: "Verlenging 3", status: "conceptmail_klaar" }).returning();
    const [m] = await db.insert(emailsUit).values({ actieId: a.id, aan: "klant@example.com", onderwerp: "Verlenging", body: "Beste klant,", status: "concept" }).returning();
    const fd = new FormData();
    fd.set("id", m.id);
    const r = await markeerVerstuurdVanuitOutlook(null, fd);
    expect(r).toMatchObject({ ok: true });
    expect((await db.query.emailsUit.findFirst({ where: eq(emailsUit.id, m.id) }))!.status).toBe("verstuurd");
    const actie = (await db.query.acties.findFirst({ where: eq(acties.id, a.id) }))!;
    expect(actie.status).toBe("verstuurd");
    expect(actie.opvolgenOp).not.toBeNull();
    // Nog een keer klikken legt niets dubbel vast.
    expect(await markeerVerstuurdVanuitOutlook(null, fd)).toMatchObject({ ok: false });
    expect((await db.query.acties.findFirst({ where: eq(acties.id, a.id) }))!.herinneringen).toBe(0);
  });
});
