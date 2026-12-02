"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { auditLog, inzetten, inzetStatus, einddatumType, projecten, tarieven } from "@/lib/db/schema";
import { and } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/current-user";
import { gebruikersFout } from "@/lib/foutmelding";
import { besluitEindeInzet, EindeBesluitSchema } from "@/lib/inzetten/einde";
import { verwijderInzet } from "@/lib/inzetten/verwijder";

const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable());

const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable();

const optionalUuid = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.string().uuid().nullable());

const InzetUpdateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(inzetStatus.enumValues),
  startdatum: optionalDate,
  einddatum: optionalDate,
  einddatumType: z.enum(einddatumType.enumValues),
  functie: optionalText,
  inzetOmvang: optionalText,
  tarief: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    // Een tarief van 0 of minder is geen tarief (B-100).
    .refine((v) => v === null || (Number.isFinite(v) && v > 0 && v < 10000), "Vul een tarief groter dan 0 in (of laat het leeg)"),
  tariefGeldigVanaf: optionalDate,
  actiehouderUserId: optionalUuid,
  contactpersoonId: optionalUuid,
  enqueteContactpersoonId: optionalUuid.optional(),
  leidinggevende: optionalText,
  contractnummerTekst: optionalText,
  notities: optionalText,
  // Een niet-aangevinkt vakje ontbreekt in de formulierdata: het veld moet dus optioneel zijn.
  startdatumVoorlopig: z.literal("on").optional().transform((v) => v === "on"),
  tariefOpslag: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 10000), "Ongeldige opslag"),
  tariefOpslagToelichting: optionalText,
  klantId: optionalUuid.optional(),
  projectId: optionalUuid.optional(),
  nieuwProject: optionalText.optional(),
});

export type ActionState = { ok: boolean; message?: string } | null;

export async function updateInzet(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const raw = Object.fromEntries(formData.entries());
  const parsed = InzetUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  }
  const data = parsed.data;
  // Einddatum vóór startdatum is geen geldige looptijd (B-081).
  if (data.einddatumType === "vast" && data.einddatum && data.startdatum && data.einddatum < data.startdatum) {
    return { ok: false, message: "De einddatum ligt vóór de startdatum." };
  }
  const current = await db.query.inzetten.findFirst({ where: eq(inzetten.id, data.id) });
  if (!current) return { ok: false, message: "Inzet niet gevonden" };

  const nieuwTarief = data.tarief === null ? null : data.tarief.toFixed(2);
  await db.transaction(async (tx) => {
    const klantId = data.klantId === undefined ? current.klantId : data.klantId;
    let projectId = data.projectId === undefined ? current.projectId : data.projectId;
    if (data.nieuwProject && klantId) {
      const bestaand = (await tx.query.projecten.findMany({ where: eq(projecten.klantId, klantId) })).find((p) => p.naam.toLowerCase() === data.nieuwProject!.toLowerCase());
      projectId = bestaand?.id ?? (await tx.insert(projecten).values({ klantId, naam: data.nieuwProject }).returning())[0].id;
    } else if (projectId && klantId) {
      // Een project van een andere klant hoort niet bij deze inzet.
      const p = await tx.query.projecten.findFirst({ where: and(eq(projecten.id, projectId), eq(projecten.klantId, klantId)) });
      if (!p) projectId = null;
    }
    await tx
      .update(inzetten)
      .set({
        klantId,
        projectId,
        contactpersoonId: klantId === current.klantId ? data.contactpersoonId : null,
        enqueteContactpersoonId: klantId === current.klantId ? (data.enqueteContactpersoonId === undefined ? current.enqueteContactpersoonId : data.enqueteContactpersoonId) : null,
        status: data.status,
        startdatum: data.startdatum,
        startdatumVoorlopig: data.startdatumVoorlopig,
        tariefOpslag: data.tariefOpslag === null ? null : data.tariefOpslag.toFixed(2),
        tariefOpslagToelichting: data.tariefOpslagToelichting,
        einddatum: data.einddatumType === "vast" ? data.einddatum : null,
        einddatumType: data.einddatumType,
        functie: data.functie,
        inzetOmvang: data.inzetOmvang,
        tarief: nieuwTarief,
        tariefGeldigVanaf: data.tariefGeldigVanaf ?? current.tariefGeldigVanaf,
        actiehouderUserId: data.actiehouderUserId,
        leidinggevende: data.leidinggevende,
        contractnummerTekst: data.contractnummerTekst,
        notities: data.notities,
      })
      .where(eq(inzetten.id, data.id));

    if (nieuwTarief && nieuwTarief !== current.tarief) {
      await tx.insert(tarieven).values({
        inzetId: data.id,
        bedrag: nieuwTarief,
        geldigVanaf: data.tariefGeldigVanaf ?? new Date().toISOString().slice(0, 10),
        reden: "handmatig",
        bron: `Gewijzigd door ${user.naam ?? user.email}`,
      });
    }
    await tx.insert(auditLog).values({
      userId: user.id,
      actie: "inzet.update",
      entiteit: "inzet",
      entiteitId: data.id,
      details: { van: current, naar: data },
    });
  });

  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${data.id}`);
  revalidatePath("/medewerkers");
  revalidatePath("/");
  return { ok: true, message: "Opgeslagen" };
}

/** Besluit over het einde van een inzet (beëindigen/verlengen), optioneel gevolgd door een conceptmail. */
export async function besluitEinde(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const raw = {
    inzetId: formData.get("inzetId"),
    besluit: formData.get("besluit"),
    datum: String(formData.get("datum") ?? "").trim() || null,
    einddatumType: String(formData.get("einddatumType") ?? "").trim() || undefined,
    mail: String(formData.get("mail") ?? "geen"),
    actieId: String(formData.get("actieId") ?? "").trim() || null,
  };
  const parsed = EindeBesluitSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join(" ") };
  let result: Awaited<ReturnType<typeof besluitEindeInzet>>;
  try {
    result = await besluitEindeInzet(parsed.data, user.id);
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inzet-actie mislukt") };
  }
  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${result.inzetId}`);
  revalidatePath("/acties");
  revalidatePath("/");
  if (result.mailActieId) redirect(`/acties/${result.mailActieId}/mail?doel=${parsed.data.mail}`);
  return { ok: true, message: "Besluit vastgelegd." };
}

/** Verwijdert een inzet definitief (bv. een per ongeluk dubbel aangemaakte) en gaat terug naar de medewerker. */
export async function deleteInzet(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return { ok: false, message: "Onbekende inzet." };
  let medewerkerId: string;
  try {
    const r = await verwijderInzet(id, user.id, db, { projectOpruimen: formData.get("projectOpruimen") === "on" });
    medewerkerId = r.medewerkerId;
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inzet-actie mislukt") };
  }
  revalidatePath("/inzetten");
  revalidatePath("/medewerkers");
  revalidatePath(`/medewerkers/${medewerkerId}`);
  revalidatePath("/acties");
  revalidatePath("/facturatie");
  revalidatePath("/");
  redirect(`/medewerkers/${medewerkerId}`);
}
