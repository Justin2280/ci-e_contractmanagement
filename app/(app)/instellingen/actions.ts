"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { stijlVoorbeelden, stijlSoort, users, userRole } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { gebruikersFout } from "@/lib/foutmelding";
import { getSettings, saveSettings, SettingsSchema, type Settings } from "@/lib/settings";
import { maandDagUitInvoer } from "@/lib/settings-schema";
import { controleerAdressen, controleerFormsLink } from "@/lib/settings-validatie";
import { schrijfAudit, verschil } from "@/lib/audit";
import { ensureInboxSubscription } from "@/lib/graph/subscriptions";
import { listSentItems } from "@/lib/graph/mail";
import { graphConfigured } from "@/lib/graph/client";
import type { ActionState } from "../inzetten/actions";
import { formulierMelding } from "@/lib/formulier-meldingen";
import { INSTELLINGEN_LABELS } from "@/lib/formulier-labels";

function rev() {
  revalidatePath("/instellingen");
}

const ALLEEN_ADMIN = "alleen een beheerder kan dit wijzigen.";

function isAdmin(user: { role: string }): boolean {
  return user.role === "admin";
}

/**
 * Valideert alleen de opgegeven instellingen. Niet `SettingsSchema.partial()`: zod 4 vult daarin de standaardwaarden van
 * alle overige velden in, waardoor het opslaan van één formulier de andere instellingen (handtekening, stijl, links…)
 * terugzette op de standaard.
 */
function valideerDeel(velden: Record<string, unknown>): z.ZodSafeParseResult<Partial<Settings>> {
  const masker = Object.fromEntries(Object.keys(velden).map((k) => [k, true as const])) as Partial<Record<keyof Settings, true>>;
  return SettingsSchema.pick(masker).safeParse(velden) as z.ZodSafeParseResult<Partial<Settings>>;
}

function zodMelding(error: z.ZodError): string {
  return formulierMelding(error, INSTELLINGEN_LABELS);
}

/**
 * Slaat een wijziging van de instellingen op en schrijft wat er veranderde naar `audit_log`
 * (oud → nieuw; van handtekening en stijlinstructies alleen dát ze gewijzigd zijn).
 */
async function bewaarInstellingen(userId: string, patch: Partial<Settings>) {
  const oud = await getSettings();
  await saveSettings(patch);
  const details = verschil(oud, patch, ["stijlInstructies", "handtekening"]);
  if (Object.keys(details).length) await schrijfAudit({ userId, actie: "instellingen.gewijzigd", entiteit: "instellingen", details });
}

/** Velden van het maandoverzicht: die bepalen wat er naar wie gaat, dus alleen voor beheerders. */
const MAANDOVERZICHT_VELDEN = ["maandoverzichtActief", "maandoverzichtOntvangers", "maandoverzichtDag"] as const;

export async function updateRegels(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  const raw = Object.fromEntries(formData.entries());
  // Dag en maand als twee velden; opgeslagen als "MM-DD".
  const aanvraag = maandDagUitInvoer(String(raw.indexatieAchterafAanvraagMomentDag ?? ""), String(raw.indexatieAchterafAanvraagMomentMaand ?? ""), {
    veld: "Aanvraagmoment indexatie achteraf",
  });
  if (!aanvraag.ok) return { ok: false, message: aanvraag.fout };
  const parsed = valideerDeel({
    verlengingDagenVooraf: Number(raw.verlengingDagenVooraf),
    indexatieWekenVooraf: Number(raw.indexatieWekenVooraf),
    indexatieAchterafAanvraagMoment: aanvraag.waarde,
    opvolgenNaDagen: Number(raw.opvolgenNaDagen),
    indexatieVoorstelNaMaanden: Number(raw.indexatieVoorstelNaMaanden),
    contractOpvragenDagenNaStart: Number(raw.contractOpvragenDagenNaStart),
    einddatumControleKwartaal: raw.einddatumControleKwartaal === "on",
    reminderWeekdag: Number(raw.reminderWeekdag),
    eindeBeoordelenDagenNa: Number(raw.eindeBeoordelenDagenNa),
  });
  if (!parsed.success) return { ok: false, message: zodMelding(parsed.error) };
  const patch: Partial<Settings> = parsed.data;

  // Niet-beheerders zien de maandoverzicht-velden alleen-lezen (dan worden ze niet meegestuurd).
  // Komen ze toch binnen, dan negeren we ze en zeggen dat erbij.
  let melding = "Opgeslagen";
  if (isAdmin(me)) {
    const maand = valideerDeel({
      maandoverzichtActief: raw.maandoverzichtActief === "on",
      maandoverzichtOntvangers: String(raw.maandoverzichtOntvangers ?? "").trim(),
      maandoverzichtDag: Number(raw.maandoverzichtDag),
    });
    if (!maand.success) return { ok: false, message: zodMelding(maand.error) };
    const fout = controleerAdressen(maand.data.maandoverzichtOntvangers ?? "", "Ontvangers maandoverzicht");
    if (fout) return { ok: false, message: fout };
    Object.assign(patch, maand.data);
  } else if (MAANDOVERZICHT_VELDEN.some((k) => formData.has(k))) {
    melding = `Bewakingsregels opgeslagen. Ontvangers, dag en aan/uit van het maandoverzicht zijn niet gewijzigd: ${ALLEEN_ADMIN}`;
  }
  await bewaarInstellingen(me.id, patch);
  rev();
  return { ok: true, message: melding };
}

export async function updateTevredenheid(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, message: `Niet opgeslagen: ${ALLEEN_ADMIN}` };
  const raw = Object.fromEntries(formData.entries());
  // Dag en maand als twee velden; opgeslagen als "MM-DD".
  const datum = maandDagUitInvoer(String(raw.tevredenheidJaarlijksDag ?? ""), String(raw.tevredenheidJaarlijksMaand ?? ""));
  if (!datum.ok) return { ok: false, message: datum.fout };
  const parsed = valideerDeel({
    tevredenheidActief: raw.tevredenheidActief === "on",
    tevredenheidFormMedewerker: String(raw.tevredenheidFormMedewerker ?? "").trim(),
    tevredenheidFormJaarlijks: String(raw.tevredenheidFormJaarlijks ?? "").trim(),
    tevredenheidJaarlijksDatum: datum.waarde,
    tevredenheidInhaalDagen: Number(raw.tevredenheidInhaalDagen),
    tevredenheidMedewerkerVragen: raw.tevredenheidMedewerkerVragen === "on",
  });
  if (!parsed.success) return { ok: false, message: zodMelding(parsed.error) };
  const fout =
    controleerFormsLink(parsed.data.tevredenheidFormMedewerker ?? "", "Link medewerkerformulier") ??
    controleerFormsLink(parsed.data.tevredenheidFormJaarlijks ?? "", "Link jaarlijks formulier");
  if (fout) return { ok: false, message: fout };
  await bewaarInstellingen(me.id, parsed.data);
  rev();
  revalidatePath("/tevredenheid");
  return { ok: true, message: "Opgeslagen" };
}

export async function updateStijl(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  const patch: Partial<Settings> = {
    stijlInstructies: String(formData.get("stijlInstructies") ?? ""),
    handtekening: String(formData.get("handtekening") ?? ""),
    afzenderNaam: String(formData.get("afzenderNaam") ?? "CI-Engineers"),
  };
  let melding = "Opgeslagen";
  // De standaard-cc gaat mee op elke externe conceptmail: alleen een beheerder mag die zetten.
  if (isAdmin(me)) {
    const standaardCc = String(formData.get("standaardCc") ?? "").trim();
    const fout = controleerAdressen(standaardCc, "Standaard cc");
    if (fout) return { ok: false, message: fout };
    patch.standaardCc = standaardCc;
  } else if (formData.has("standaardCc")) {
    melding = `Schrijfstijl opgeslagen. De standaard cc is niet gewijzigd: ${ALLEEN_ADMIN}`;
  }
  await bewaarInstellingen(me.id, patch);
  rev();
  return { ok: true, message: melding };
}

const VoorbeeldSchema = z.object({
  titel: z.string().trim().optional(),
  tekst: z.string().trim().min(20, "Voorbeeld is te kort"),
  soort: z.enum(stijlSoort.enumValues).default("algemeen"),
});

export async function addVoorbeeld(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = VoorbeeldSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, INSTELLINGEN_LABELS) };
  await db.insert(stijlVoorbeelden).values({ titel: parsed.data.titel || null, tekst: parsed.data.tekst, soort: parsed.data.soort, bron: "handmatig" });
  rev();
  return { ok: true, message: "Voorbeeld toegevoegd" };
}

export async function toggleVoorbeeld(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  const actief = String(formData.get("actief")) === "true";
  await db.update(stijlVoorbeelden).set({ actief }).where(eq(stijlVoorbeelden.id, id));
  rev();
}

export async function deleteVoorbeeld(formData: FormData) {
  await requireUser();
  await db.delete(stijlVoorbeelden).where(eq(stijlVoorbeelden.id, String(formData.get("id"))));
  rev();
}

export interface SentCandidate {
  id: string;
  onderwerp: string;
  aan: string;
  datum: string;
  tekst: string;
}

/** Fetches recent sent mails of the current user that look like contract correspondence. */
export async function fetchSentCandidates(): Promise<{ ok: boolean; message?: string; items: SentCandidate[] }> {
  const user = await requireUser();
  if (!graphConfigured()) return { ok: false, message: "Microsoft Graph is niet geconfigureerd", items: [] };
  try {
    const mails = await listSentItems(user.mailboxUpn ?? user.email, { top: 100 });
    const kw = /verleng|indexat|tarief|tarieven|contract|werkopdracht|overeenkomst|inzet|opdracht/i;
    const items = mails
      .filter((m) => kw.test(`${m.subject ?? ""} ${m.body?.content ?? ""}`))
      .slice(0, 30)
      .map((m) => ({
        id: m.id,
        onderwerp: m.subject ?? "(geen onderwerp)",
        aan: (m.toRecipients ?? []).map((r) => r.emailAddress.address).join(", "),
        datum: m.sentDateTime ?? "",
        tekst: (m.body?.content ?? "").trim().slice(0, 4000),
      }));
    return { ok: true, items };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Verzonden mails ophalen mislukt"), items: [] };
  }
}

export async function importSentAsVoorbeelden(items: Array<{ titel: string; tekst: string; soort: string }>): Promise<ActionState> {
  await requireUser();
  const soorten = new Set<string>(stijlSoort.enumValues);
  for (const it of items) {
    await db.insert(stijlVoorbeelden).values({
      titel: it.titel,
      tekst: it.tekst,
      soort: (soorten.has(it.soort) ? it.soort : "algemeen") as (typeof stijlSoort.enumValues)[number],
      bron: "sent_items",
    });
  }
  rev();
  return { ok: true, message: `${items.length} voorbeeld(en) toegevoegd` };
}

const UserSchema = z.object({
  id: z.string().uuid(),
  naam: z.string().trim().min(1),
  email: z.string().trim().email(),
  mailboxUpn: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  role: z.enum(userRole.enumValues),
  actief: z.string().optional(),
});

export async function updateUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireUser();
  if (me.role !== "admin") return { ok: false, message: "Alleen beheerders kunnen gebruikers wijzigen" };
  const parsed = UserSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, INSTELLINGEN_LABELS) };
  const d = parsed.data;
  const blijftActieveAdmin = d.role === "admin" && d.actief === "on";
  if (!blijftActieveAdmin) {
    const andereAdmins = await db.query.users.findFirst({ where: and(eq(users.role, "admin"), eq(users.actief, true), ne(users.id, d.id)) });
    if (!andereAdmins) {
      return {
        ok: false,
        message:
          d.id === me.id
            ? "Je bent de enige actieve beheerder: maak eerst iemand anders beheerder voordat je jezelf op inactief zet of je beheerrol afneemt"
            : "Dit is de enige actieve beheerder: maak eerst iemand anders beheerder",
      };
    }
  }
  const oud = await db.query.users.findFirst({ where: eq(users.id, d.id) });
  if (!oud) return { ok: false, message: "Gebruiker niet gevonden" };
  const nieuw = { naam: d.naam, email: d.email.toLowerCase(), mailboxUpn: d.mailboxUpn?.toLowerCase() ?? d.email.toLowerCase(), role: d.role, actief: d.actief === "on" };
  if (nieuw.email !== oud.email && (await db.query.users.findFirst({ where: eq(users.email, nieuw.email) }))) {
    return { ok: false, message: "Er bestaat al een gebruiker met dit e-mailadres" };
  }
  await db.update(users).set(nieuw).where(eq(users.id, d.id));
  const details = verschil(oud, nieuw);
  if (Object.keys(details).length) await schrijfAudit({ userId: me.id, actie: "gebruiker.gewijzigd", entiteit: "user", entiteitId: d.id, details });
  rev();
  return { ok: true, message: "Opgeslagen" };
}

export async function verstuurMaandoverzicht(): Promise<ActionState> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, message: "Alleen een beheerder kan het maandoverzicht versturen." };
  try {
    const { sendMaandoverzicht } = await import("@/lib/reminders/maandoverzicht");
    const r = await sendMaandoverzicht({ force: true });
    if (r.sent) await schrijfAudit({ userId: me.id, actie: "maandoverzicht.verstuurd", entiteit: "instellingen", details: { maand: r.maand, handmatig: true, ontvangers: r.reason } });
    return r.sent ? { ok: true, message: `Verstuurd ${r.reason}` } : { ok: false, message: r.reason };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Instellingen-actie mislukt") };
  }
}

export async function renewSubscription(): Promise<ActionState> {
  const me = await requireUser();
  if (!isAdmin(me)) return { ok: false, message: "Alleen een beheerder kan de webhook vernieuwen." };
  try {
    const r = await ensureInboxSubscription();
    await schrijfAudit({ userId: me.id, actie: "webhook.vernieuwd", entiteit: "graph_subscription", details: { resultaat: r.action, geldigTot: r.expiration.toISOString() } });
    rev();
    return { ok: true, message: `Subscription ${r.action}, geldig tot ${r.expiration.toISOString()}` };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Instellingen-actie mislukt") };
  }
}
