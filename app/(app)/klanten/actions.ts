"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { isUniekeIndexFout } from "@/lib/foutmelding";
import { z } from "zod";
import { db } from "@/lib/db";
import { contactpersonen, klanten, klantSoort } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { normalizeCompanyName } from "@/lib/normalize";
import { formulierMelding, waardenUit, type VeldLabels } from "@/lib/formulier-meldingen";
import type { ActionState } from "../inzetten/actions";

const opt = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const optEmail = opt.pipe(z.string().email().nullable());

/** KvK-nummer: 8 cijfers; spaties en punten mogen ("1234 5678"). */
const optKvk = opt
  .transform((v) => (v === null ? null : v.replace(/[\s.]/g, "")))
  .refine((v) => v === null || /^\d{8}$/.test(v), { message: "Vul 8 cijfers in, of laat het leeg." });

const aliassenVeld = z
  .string()
  .trim()
  .optional()
  .default("")
  .transform((v) => Array.from(new Set(v.split(/[,;\n]/).map((a) => a.trim()).filter(Boolean))));

const KLANT_LABELS: VeldLabels = {
  naam: "Naam",
  soort: "Soort",
  aliassen: "Aliassen",
  kvk: { label: "KvK-nummer", hint: "vul 8 cijfers in, of laat het leeg" },
  factuurEmail: "Factuur-e-mail",
  factuurEisen: "Factuureisen",
  portal: "Portal / urenregistratie",
  notities: "Notities",
};

const CONTACT_LABELS: VeldLabels = { naam: "Naam", email: "E-mail", telefoon: "Telefoon", rol: "Rol" };

const KlantSchema = z.object({
  id: z.string().uuid(),
  naam: z.string().trim().min(1),
  soort: z.enum(klantSoort.enumValues),
  aliassen: aliassenVeld,
  kvk: optKvk,
  factuurEmail: optEmail,
  factuurEisen: opt,
  portal: opt,
  notities: opt,
});

/** Een klant die deze naam als eigen naam of als alias heeft (anders dan `behalve`). */
async function klantMetNaamOfAlias(naam: string, behalve?: string) {
  const norm = normalizeCompanyName(naam);
  const alle = await db.query.klanten.findMany({ columns: { id: true, naam: true, naamGenormaliseerd: true, aliassen: true } });
  return alle.find((k) => k.id !== behalve && (k.naamGenormaliseerd === norm || k.aliassen.some((a) => normalizeCompanyName(a) === norm)));
}

export async function updateKlant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const waarden = waardenUit(formData);
  const parsed = KlantSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, KLANT_LABELS), waarden };
  const d = parsed.data;
  const norm = normalizeCompanyName(d.naam);
  const bestaand = await db.query.klanten.findFirst({ where: and(eq(klanten.naamGenormaliseerd, norm), ne(klanten.id, d.id)) });
  // (Ingevulde waarden zet het formulier zelf terug; zie useFormulierActie.)
  if (bestaand) return { ok: false, message: "Er bestaat al een klant met deze naam" };
  try {
    await db
      .update(klanten)
      .set({ ...d, naamGenormaliseerd: norm })
      .where(eq(klanten.id, d.id));
  } catch (err) {
    // Tegelijk door iemand anders aangemaakt: de unieke index vangt het alsnog af.
    if (isUniekeIndexFout(err)) return { ok: false, message: "Er bestaat al een klant met deze naam" };
    throw err;
  }
  revalidatePath(`/klanten/${d.id}`);
  revalidatePath("/klanten");
  return { ok: true, message: "Opgeslagen" };
}

const NieuweKlantSchema = z.object({
  naam: z.string().trim().min(2),
  soort: z.enum(klantSoort.enumValues).default("aannemer"),
  aliassen: aliassenVeld,
  kvk: optKvk,
});

export async function createKlant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const waarden = waardenUit(formData);
  const parsed = NieuweKlantSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, { ...KLANT_LABELS, naam: { label: "Naam", hint: "vul de naam van de klant in" } }), waarden };
  const d = parsed.data;
  const bestaand = await klantMetNaamOfAlias(d.naam);
  if (bestaand) {
    const alsAlias = bestaand.naamGenormaliseerd !== normalizeCompanyName(d.naam);
    return { ok: false, message: alsAlias ? `"${d.naam}" is al bekend als andere naam van klant "${bestaand.naam}".` : `Klant "${bestaand.naam}" bestaat al.`, waarden };
  }
  const [k] = await db.insert(klanten).values({ naam: d.naam, naamGenormaliseerd: normalizeCompanyName(d.naam), soort: d.soort, aliassen: d.aliassen, kvk: d.kvk }).returning();
  revalidatePath("/klanten");
  redirect(`/klanten/${k.id}`);
}

const ContactSchema = z.object({
  klantId: z.string().uuid(),
  naam: z.string().trim().min(1),
  email: optEmail,
  telefoon: opt,
  rol: opt,
});

export async function addContactpersoon(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const waarden = waardenUit(formData);
  const parsed = ContactSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, CONTACT_LABELS), waarden };
  await db.insert(contactpersonen).values(parsed.data);
  revalidatePath(`/klanten/${parsed.data.klantId}`);
  return { ok: true, message: `${parsed.data.naam} toegevoegd.` };
}

const ContactUpdateSchema = ContactSchema.extend({ id: z.string().uuid() });

/**
 * Contactpersoon bijwerken (o.a. e-mailadres aanvullen en het jaarlijkse tevredenheidsformulier aan/uit).
 * Per klant krijgt één contact het jaarlijkse formulier: wie het vinkje krijgt, neemt het over van de vorige.
 */
export async function updateContactpersoon(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const waarden = waardenUit(formData);
  const parsed = ContactUpdateSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, CONTACT_LABELS), waarden };
  const { id, klantId, ...d } = parsed.data;
  const jaarlijks = formData.get("enqueteJaarlijks") === "on";
  const vorigen = jaarlijks
    ? await db.query.contactpersonen.findMany({ where: and(eq(contactpersonen.klantId, klantId), eq(contactpersonen.enqueteJaarlijks, true), ne(contactpersonen.id, id)) })
    : [];
  await db.transaction(async (tx) => {
    if (jaarlijks) await tx.update(contactpersonen).set({ enqueteJaarlijks: false }).where(and(eq(contactpersonen.klantId, klantId), ne(contactpersonen.id, id)));
    await tx.update(contactpersonen).set({ ...d, enqueteJaarlijks: jaarlijks }).where(and(eq(contactpersonen.id, id), eq(contactpersonen.klantId, klantId)));
  });
  revalidatePath(`/klanten/${klantId}`);
  revalidatePath("/tevredenheid");
  const overgenomen = vorigen.length ? ` Het jaarlijkse tevredenheidsformulier gaat nu naar ${d.naam} in plaats van ${vorigen.map((v) => v.naam).join(" en ")}.` : "";
  return { ok: true, message: `Opgeslagen.${overgenomen}` };
}

export async function deleteContactpersoon(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  const klantId = String(formData.get("klantId"));
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(contactpersonen).where(eq(contactpersonen.id, id));
  revalidatePath(`/klanten/${klantId}`);
  revalidatePath("/inzetten");
}
