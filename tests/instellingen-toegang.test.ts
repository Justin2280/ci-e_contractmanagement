import { beforeAll, describe, expect, it, vi } from "vitest";
import { desc, eq } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// B-062: instellingen die gegevens naar buiten kunnen sturen of de koppelingen raken zijn admin-only,
// worden gevalideerd en komen in audit_log.

let ik: { id: string; email: string; role: "admin" | "gebruiker"; actief: boolean } | null = null;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({
  requireUser: async () => {
    if (!ik) throw new Error("Niet ingelogd");
    return ik;
  },
}));
const verstuur = vi.fn(async () => ({ sent: true, reason: "naar x", maand: "2026-11" }));
vi.mock("@/lib/reminders/maandoverzicht", () => ({ sendMaandoverzicht: verstuur }));
const vernieuw = vi.fn(async () => ({ action: "renewed", expiration: new Date("2026-11-14T00:00:00Z") }));
vi.mock("@/lib/graph/subscriptions", () => ({ ensureInboxSubscription: vernieuw }));

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { auditLog, users } = await import("@/lib/db/schema");
const { getSettings, DEFAULT_SETTINGS } = await import("@/lib/settings");
const A = await import("@/app/(app)/instellingen/actions");

const ID = "A".repeat(44);

function regelsForm(extra: Record<string, string> = {}) {
  const fd = new FormData();
  const s = DEFAULT_SETTINGS;
  const velden: Record<string, string> = {
    verlengingDagenVooraf: String(s.verlengingDagenVooraf),
    indexatieWekenVooraf: String(s.indexatieWekenVooraf),
    // Aanvraagmoment als dag + maand (B-039); opgeslagen als "MM-DD".
    indexatieAchterafAanvraagMomentDag: String(Number(s.indexatieAchterafAanvraagMoment.slice(3, 5))),
    indexatieAchterafAanvraagMomentMaand: String(Number(s.indexatieAchterafAanvraagMoment.slice(0, 2))),
    opvolgenNaDagen: String(s.opvolgenNaDagen),
    indexatieVoorstelNaMaanden: String(s.indexatieVoorstelNaMaanden),
    contractOpvragenDagenNaStart: String(s.contractOpvragenDagenNaStart),
    einddatumControleKwartaal: "on",
    reminderWeekdag: String(s.reminderWeekdag),
    eindeBeoordelenDagenNa: String(s.eindeBeoordelenDagenNa),
    maandoverzichtActief: "on",
    maandoverzichtOntvangers: s.maandoverzichtOntvangers,
    maandoverzichtDag: String(s.maandoverzichtDag),
    ...extra,
  };
  for (const [k, v] of Object.entries(velden)) fd.set(k, v);
  return fd;
}

function tevredenheidForm(medewerker: string, jaarlijks = `https://forms.office.com/Pages/ResponsePage.aspx?id=${ID}`) {
  const fd = new FormData();
  fd.set("tevredenheidActief", "on");
  fd.set("tevredenheidFormMedewerker", medewerker);
  fd.set("tevredenheidFormJaarlijks", jaarlijks);
  // Dag en maand zijn twee velden op het formulier (opgeslagen als "MM-DD").
  fd.set("tevredenheidJaarlijksDag", "15");
  fd.set("tevredenheidJaarlijksMaand", "01");
  fd.set("tevredenheidInhaalDagen", "30");
  return fd;
}

function stijlForm(extra: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ stijlInstructies: "", handtekening: "", afzenderNaam: "CI-Engineers", standaardCc: "", ...extra })) fd.set(k, v);
  return fd;
}

async function laatsteAudit() {
  return db.query.auditLog.findFirst({ orderBy: [desc(auditLog.createdAt)] });
}

describe("instellingen: alleen beheerders voor wat naar buiten gaat", () => {
  let admin: NonNullable<typeof ik>;
  let gewoon: NonNullable<typeof ik>;
  beforeAll(async () => {
    await runMigrations(db);
    const [a] = await db.insert(users).values({ email: "admin@ci-engineers.com", role: "admin" }).returning();
    const [g] = await db.insert(users).values({ email: "gebruiker@ci-engineers.com", role: "gebruiker" }).returning();
    admin = { id: a.id, email: a.email, role: "admin", actief: true };
    gewoon = { id: g.id, email: g.email, role: "gebruiker", actief: true };
  });

  it("een gewone gebruiker kan de bewakingsregels wijzigen maar niet de ontvangers van het maandoverzicht", async () => {
    ik = gewoon;
    const r = await A.updateRegels(null, regelsForm({ opvolgenNaDagen: "21", maandoverzichtOntvangers: "lek@evil.example", maandoverzichtActief: "", maandoverzichtDag: "5" }));
    expect(r?.ok).toBe(true);
    expect(r?.message).toMatch(/beheerder/);
    const s = await getSettings();
    expect(s.opvolgenNaDagen).toBe(21);
    expect(s.maandoverzichtOntvangers).toBe(DEFAULT_SETTINGS.maandoverzichtOntvangers);
    expect(s.maandoverzichtActief).toBe(true);
    expect(s.maandoverzichtDag).toBe(DEFAULT_SETTINGS.maandoverzichtDag);
  });

  it("een gewone gebruiker zonder maandoverzicht-velden (alleen-lezen formulier) zet het overzicht niet uit", async () => {
    ik = gewoon;
    const fd = regelsForm();
    fd.delete("maandoverzichtActief");
    fd.delete("maandoverzichtOntvangers");
    fd.delete("maandoverzichtDag");
    const r = await A.updateRegels(null, fd);
    expect(r).toEqual({ ok: true, message: "Opgeslagen" });
    expect((await getSettings()).maandoverzichtActief).toBe(true);
  });

  it("een gewone gebruiker kan niet versturen, de webhook vernieuwen, de Forms-links of de standaard-cc wijzigen", async () => {
    ik = gewoon;
    expect((await A.verstuurMaandoverzicht())?.ok).toBe(false);
    expect(verstuur).not.toHaveBeenCalled();
    expect((await A.renewSubscription())?.ok).toBe(false);
    expect(vernieuw).not.toHaveBeenCalled();
    expect((await A.updateTevredenheid(null, tevredenheidForm(`https://forms.office.com/Pages/ResponsePage.aspx?id=${"B".repeat(44)}`)))?.ok).toBe(false);
    const r = await A.updateStijl(null, stijlForm({ stijlInstructies: "Kort en zakelijk.", standaardCc: "lek@evil.example" }));
    expect(r?.ok).toBe(true);
    expect(r?.message).toMatch(/beheerder/);
    const s = await getSettings();
    expect(s.stijlInstructies).toBe("Kort en zakelijk.");
    expect(s.standaardCc).toBe("");
    expect(s.tevredenheidFormMedewerker).toBe(DEFAULT_SETTINGS.tevredenheidFormMedewerker);
  });

  it("weigert een javascript:-link en een link op een ander domein", async () => {
    ik = admin;
    const js = await A.updateTevredenheid(null, tevredenheidForm(`javascript:alert(document.domain)//?id=${ID}`));
    expect(js?.ok).toBe(false);
    expect(js?.message).toMatch(/https/);
    const ander = await A.updateTevredenheid(null, tevredenheidForm(`https://evil.example/phish?id=${ID}`));
    expect(ander?.ok).toBe(false);
    expect(ander?.message).toMatch(/forms\.office\.com/);
    const zonderId = await A.updateTevredenheid(null, tevredenheidForm("https://forms.office.com/Pages/ResponsePage.aspx"));
    expect(zonderId?.ok).toBe(false);
    expect((await getSettings()).tevredenheidFormMedewerker).toBe(DEFAULT_SETTINGS.tevredenheidFormMedewerker);
    const goed = `https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=${"C".repeat(44)}`;
    expect((await A.updateTevredenheid(null, tevredenheidForm(goed)))?.ok).toBe(true);
    expect((await getSettings()).tevredenheidFormMedewerker).toBe(goed);
  });

  it("weigert ongeldige e-mailadressen voor ontvangers en standaard-cc", async () => {
    ik = admin;
    const r = await A.updateRegels(null, regelsForm({ maandoverzichtOntvangers: "directie@ci-engineers.com, geen-adres" }));
    expect(r?.ok).toBe(false);
    expect(r?.message).toContain("geen-adres");
    const c = await A.updateStijl(null, stijlForm({ standaardCc: "x@" }));
    expect(c?.ok).toBe(false);
  });

  it("aanvraagmoment indexatie achteraf: dag + maand, onmogelijke datum in gewoon Nederlands geweigerd (B-039)", async () => {
    ik = admin;
    const fout = await A.updateRegels(null, regelsForm({ indexatieAchterafAanvraagMomentDag: "31", indexatieAchterafAanvraagMomentMaand: "9" }));
    expect(fout?.ok).toBe(false);
    expect(fout?.message).toContain("September heeft geen 31 dagen");
    const ok = await A.updateRegels(null, regelsForm({ indexatieAchterafAanvraagMomentDag: "1", indexatieAchterafAanvraagMomentMaand: "10" }));
    expect(ok?.ok).toBe(true);
    expect((await getSettings()).indexatieAchterafAanvraagMoment).toBe("10-01");
    await A.updateRegels(null, regelsForm());
  });

  it("het opslaan van één formulier zet de instellingen van een ander formulier niet terug op de standaard", async () => {
    ik = admin;
    expect((await A.updateStijl(null, stijlForm({ handtekening: "Met vriendelijke groet, Justin", stijlInstructies: "Kort en zakelijk." })))?.ok).toBe(true);
    expect((await A.updateRegels(null, regelsForm({ verlengingDagenVooraf: "75" })))?.ok).toBe(true);
    let s = await getSettings();
    expect(s.verlengingDagenVooraf).toBe(75);
    expect(s.handtekening).toBe("Met vriendelijke groet, Justin");
    expect(s.stijlInstructies).toBe("Kort en zakelijk.");
    expect((await A.updateTevredenheid(null, tevredenheidForm(`https://forms.office.com/Pages/ResponsePage.aspx?id=${ID}`)))?.ok).toBe(true);
    s = await getSettings();
    expect(s.verlengingDagenVooraf).toBe(75);
    expect(s.handtekening).toBe("Met vriendelijke groet, Justin");
    await A.updateRegels(null, regelsForm());
    await A.updateStijl(null, stijlForm());
  });

  it("schrijft wijzigingen naar audit_log met oude en nieuwe waarde, zonder stijlteksten", async () => {
    ik = admin;
    expect((await A.updateRegels(null, regelsForm({ maandoverzichtOntvangers: "directie@ci-engineers.com, fin@ci-engineers.com" })))?.ok).toBe(true);
    let log = await laatsteAudit();
    expect(log).toMatchObject({ userId: admin.id, actie: "instellingen.gewijzigd" });
    expect((log?.details as Record<string, unknown>).maandoverzichtOntvangers).toEqual({ oud: "directie@ci-engineers.com", nieuw: "directie@ci-engineers.com, fin@ci-engineers.com" });

    expect((await A.updateStijl(null, stijlForm({ stijlInstructies: "Kort en zakelijk.", handtekening: "Geheime handtekening 06-12345678" })))?.ok).toBe(true);
    log = await laatsteAudit();
    const details = log?.details as Record<string, unknown>;
    expect(details.handtekening).toEqual({ gewijzigd: true });
    expect(JSON.stringify(details)).not.toContain("06-12345678");

    // Rol/actief/mailbox van een gebruiker
    const fd = new FormData();
    for (const [k, v] of Object.entries({ id: gewoon.id, naam: "Gewoon", email: gewoon.email, mailboxUpn: "ander@ci-engineers.com", role: "admin" })) fd.set(k, v);
    expect((await A.updateUser(null, fd))?.ok).toBe(true);
    log = await laatsteAudit();
    expect(log).toMatchObject({ userId: admin.id, actie: "gebruiker.gewijzigd", entiteit: "user", entiteitId: gewoon.id });
    expect(log?.details).toMatchObject({ role: { oud: "gebruiker", nieuw: "admin" }, actief: { oud: true, nieuw: false }, mailboxUpn: { oud: null, nieuw: "ander@ci-engineers.com" } });
    expect((await db.query.users.findFirst({ where: eq(users.id, gewoon.id) }))?.role).toBe("admin");
  });
});
