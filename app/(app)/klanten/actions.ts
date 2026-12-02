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
import type { ActionState } from "../inzetten/actions";

const opt = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable();

/** Optioneel e-mailadres: leeg = geen; anders moet het een geldig adres zijn (B-081). */
const optEmail = opt.pipe(z.email("Vul een geldig e-mailadres in (of laat het leeg)").nullable());

const KlantSchema = z.object({
  id: z.string().uuid(),
  naam: z.string().trim().min(1),
  soort: z.enum(klantSoort.enumValues),
  aliassen: z
    .string()
    .trim()
    .transform((v) =>
      v
        .split(/[,;\n]/)
        .map((a) => a.trim())
        .filter(Boolean),
    ),
  kvk: opt,
  factuurEmail: optEmail,
  factuurEisen: opt,
  portal: opt,
  notities: opt,
});

export async function updateKlant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = KlantSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  const d = parsed.data;
  const norm = normalizeCompanyName(d.naam);
  const bestaand = await db.query.klanten.findFirst({ where: and(eq(klanten.naamGenormaliseerd, norm), ne(klanten.id, d.id)) });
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
  naam: z.string().trim().min(2, "Vul een naam in"),
  soort: z.enum(klantSoort.enumValues).default("aannemer"),
  aliassen: z
    .string()
    .trim()
    .default("")
    .transform((v) =>
      v
        .split(/[,;\n]/)
        .map((a) => a.trim())
        .filter(Boolean),
    ),
  kvk: opt.default(null),
});

export async function createKlant(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = NieuweKlantSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  const d = parsed.data;
  const norm = normalizeCompanyName(d.naam);
  const bestaand = await db.query.klanten.findFirst({ where: eq(klanten.naamGenormaliseerd, norm) });
  if (bestaand) return { ok: false, message: `Klant "${bestaand.naam}" bestaat al` };
  const [k] = await db.insert(klanten).values({ naam: d.naam, naamGenormaliseerd: norm, soort: d.soort, aliassen: d.aliassen, kvk: d.kvk }).returning();
  revalidatePath("/klanten");
  redirect(`/klanten/${k.id}`);
}

const ContactSchema = z.object({
  klantId: z.string().uuid(),
  naam: z.string().trim().min(1, "Vul een naam in"),
  email: optEmail,
  telefoon: opt,
  rol: opt,
});

export async function addContactpersoon(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = ContactSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  await db.insert(contactpersonen).values(parsed.data);
  revalidatePath(`/klanten/${parsed.data.klantId}`);
  return { ok: true, message: "Contactpersoon toegevoegd" };
}

const ContactUpdateSchema = z.object({
  id: z.string().uuid(),
  klantId: z.string().uuid(),
  naam: z.string().trim().min(1, "Vul een naam in"),
  email: optEmail,
  telefoon: opt,
  rol: opt,
});

/** Contactpersoon bijwerken (o.a. e-mailadres aanvullen en het jaarlijkse tevredenheidsformulier aan/uit). */
export async function updateContactpersoon(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = ContactUpdateSchema.safeParse(Object.fromEntries(formData.entries()));
  // Ongeldige invoer: een melding in plaats van stil niets doen (B-081).
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  const { id, klantId, ...d } = parsed.data;
  const jaarlijks = formData.get("enqueteJaarlijks") === "on";
  await db.update(contactpersonen).set({ ...d, enqueteJaarlijks: jaarlijks }).where(eq(contactpersonen.id, id));
  revalidatePath(`/klanten/${klantId}`);
  revalidatePath("/tevredenheid");
  return { ok: true, message: "Opgeslagen" };
}

export async function deleteContactpersoon(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  const klantId = String(formData.get("klantId"));
  await db.delete(contactpersonen).where(eq(contactpersonen.id, id));
  revalidatePath(`/klanten/${klantId}`);
}
