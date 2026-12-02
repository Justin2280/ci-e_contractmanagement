import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";
process.env.GRAPH_SHARED_MAILBOX = "contracten@ci-engineers.com";

// B-048 / B-049: wekelijkse herinnering en maandoverzicht: niemand valt buiten de boot, één fout stopt de rest
// niet, een gemiste dag wordt ingehaald en er gaat nooit twee keer op één dag iets uit.

type Mail = { to: string[]; subject: string; bodyText: string };
const sendMail = vi.fn<(mailbox: string, mail: Mail) => Promise<void>>(async () => undefined);
vi.mock("@/lib/graph/mail", () => ({ sendMail: (mailbox: string, mail: Mail) => sendMail(mailbox, mail) }));
vi.mock("@/lib/graph/client", () => ({ graphConfigured: () => true, sharedMailbox: () => "contracten@ci-engineers.com" }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { acties, users } = await import("@/lib/db/schema");
const { sendReminderDigests } = await import("@/lib/reminders/digest");
const { sendMaandoverzicht } = await import("@/lib/reminders/maandoverzicht");

const aan = (adres: string) => sendMail.mock.calls.filter((c) => c[1].to.includes(adres));

describe("wekelijkse herinnering: robuust en ingehaald", () => {
  beforeAll(async () => {
    await runMigrations(db);
    const [admin] = await db.insert(users).values({ email: "admin@ci-engineers.com", naam: "Admin Beheer", role: "admin" }).returning();
    const [twee] = await db.insert(users).values({ email: "twee@ci-engineers.com", naam: "Twee" }).returning();
    const [drie] = await db.insert(users).values({ email: "drie@ci-engineers.com", naam: "Drie" }).returning();
    const [oud] = await db.insert(users).values({ email: "oud@ci-engineers.com", naam: "Oud", actief: false }).returning();
    const [onbekend] = await db.insert(users).values({ email: "x123@onbekend.local", naam: "Onbekend" }).returning();
    await db.insert(acties).values([
      { soort: "handmatig", titel: "Taak van admin", toegewezenUserId: admin.id, vervaldatum: "2026-11-01" },
      { soort: "handmatig", titel: "Taak van twee", toegewezenUserId: twee.id, vervaldatum: "2026-11-01" },
      { soort: "handmatig", titel: "Taak van drie", toegewezenUserId: drie.id, vervaldatum: "2026-11-01" },
      { soort: "handmatig", titel: "Taak van inactieve collega", toegewezenUserId: oud.id, vervaldatum: "2026-11-01" },
      { soort: "handmatig", titel: "Taak van placeholder", toegewezenUserId: onbekend.id, vervaldatum: "2026-11-01" },
      { soort: "handmatig", titel: "Niemand toegewezen", vervaldatum: "2026-11-01" },
    ]);
  });
  beforeEach(() => {
    sendMail.mockClear();
  });

  it("eerste maandag: één mislukte mail stopt de rest niet; acties zonder (geldige) ontvanger gaan naar de beheerder", async () => {
    sendMail.mockImplementation(async (_mb, mail) => {
      if (mail.to.includes("twee@ci-engineers.com")) throw new Error("mailbox niet bereikbaar");
    });
    const r = await sendReminderDigests({ today: "2026-11-16" });
    expect(aan("admin@ci-engineers.com")).toHaveLength(1);
    expect(aan("drie@ci-engineers.com")).toHaveLength(1);
    expect(r.results.find((x) => x.user === "twee@ci-engineers.com")).toMatchObject({ sent: false, reason: expect.stringContaining("mailbox niet bereikbaar") });
    // B-048: de beheerder ziet de acties van de inactieve en de placeholder-gebruiker onder een eigen kopje.
    const body = aan("admin@ci-engineers.com")[0][1].bodyText;
    expect(body).toContain("Niet toegewezen / geen ontvanger");
    expect(body).toContain("Taak van inactieve collega");
    expect(body).toContain("Taak van placeholder");
    expect(body).toContain("Niemand toegewezen");
    expect(body).not.toContain("Taak van drie");
  });

  it("de volgende dag krijgt alleen wie de mail miste hem alsnog; daarna niets meer", async () => {
    sendMail.mockImplementation(async () => undefined);
    await sendReminderDigests({ today: "2026-11-17" });
    expect(sendMail.mock.calls.map((c) => c[1].to[0])).toEqual(["twee@ci-engineers.com"]);
    sendMail.mockClear();
    await sendReminderDigests({ today: "2026-11-18" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("een gemiste digestdag (cron viel uit op maandag) wordt de dag erna ingehaald, één keer", async () => {
    // Maandag 23-11 draait er niets. Dinsdag 24-11 wel: iedereen krijgt de mail van deze week.
    await sendReminderDigests({ today: "2026-11-24" });
    expect(aan("admin@ci-engineers.com")).toHaveLength(1);
    expect(aan("twee@ci-engineers.com")).toHaveLength(1);
    expect(aan("drie@ci-engineers.com")).toHaveLength(1);
    // Nog een keer dezelfde dag, of woensdag: niet opnieuw.
    await sendReminderDigests({ today: "2026-11-24" });
    await sendReminderDigests({ today: "2026-11-25" });
    expect(sendMail).toHaveBeenCalledTimes(3);
  });
});

describe("maandoverzicht: gemiste dag wordt ingehaald, nooit dubbel", () => {
  beforeEach(() => {
    sendMail.mockClear();
  });

  it("haalt een gemiste maand de eerstvolgende dag in", async () => {
    sendMail.mockImplementation(async () => undefined);
    expect((await sendMaandoverzicht({ today: "2026-10-01" })).sent).toBe(true);
    // 1 november: de cron faalde of draaide niet. 3 november: alsnog, één keer.
    const r = await sendMaandoverzicht({ today: "2026-11-03" });
    expect(r.sent).toBe(true);
    expect((await sendMaandoverzicht({ today: "2026-11-03" })).sent).toBe(false);
    expect((await sendMaandoverzicht({ today: "2026-11-04" })).sent).toBe(false);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("een mislukte verzending wordt de volgende dag opnieuw geprobeerd", async () => {
    sendMail.mockImplementationOnce(async () => {
      throw new Error("Graph 503");
    });
    await expect(sendMaandoverzicht({ today: "2026-12-01" })).rejects.toThrow("Graph 503");
    expect((await sendMaandoverzicht({ today: "2026-12-02" })).sent).toBe(true);
  });
});

void eq;
