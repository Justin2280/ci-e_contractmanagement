"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { facturatiePeriodes, facturatieRegels } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { ensurePeriodesEnRegels, vulRegelsVoorGestartePeriodes } from "@/lib/facturatie/periodes";
import { todayIso } from "@/lib/format";
import type { ActionState } from "../inzetten/actions";

const VinkSchema = z.object({
  id: z.string().uuid(),
  veld: z.enum(["urenbonOntvangen", "gefactureerd"]),
  waarde: z.boolean(),
});

/** Eén vinkje (urenbon ontvangen of gefactureerd) direct opslaan. */
export async function zetVinkje(input: { id: string; veld: "urenbonOntvangen" | "gefactureerd"; waarde: boolean }): Promise<ActionState> {
  await requireUser();
  const parsed = VinkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Ongeldige invoer" };
  const { id, veld, waarde } = parsed.data;
  const [rij] = await db
    .update(facturatieRegels)
    .set({ [veld]: waarde })
    .where(eq(facturatieRegels.id, id))
    .returning({ periodeId: facturatieRegels.periodeId });
  if (!rij) return { ok: false, message: "Regel niet gevonden" };
  revalidatePath(`/facturatie/${rij.periodeId}`);
  revalidatePath("/facturatie");
  return { ok: true };
}

const OpmerkingSchema = z.object({ id: z.string().uuid(), opmerking: z.string().trim().max(500) });

export async function zetOpmerking(input: { id: string; opmerking: string }): Promise<ActionState> {
  await requireUser();
  const parsed = OpmerkingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Opmerking is te lang (max. 500 tekens)" };
  const [rij] = await db
    .update(facturatieRegels)
    .set({ opmerking: parsed.data.opmerking || null })
    .where(eq(facturatieRegels.id, parsed.data.id))
    .returning({ periodeId: facturatieRegels.periodeId });
  if (!rij) return { ok: false, message: "Regel niet gevonden" };
  revalidatePath(`/facturatie/${rij.periodeId}`);
  return { ok: true };
}

/** Alle regels van één periode in één keer op "gefactureerd" zetten (na bevestiging in het scherm). */
export async function allesGefactureerd(input: { periodeId: string }): Promise<ActionState> {
  await requireUser();
  const parsed = z.object({ periodeId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Onbekende periode" };
  const { periodeId } = parsed.data;
  const periode = await db.query.facturatiePeriodes.findFirst({ where: eq(facturatiePeriodes.id, periodeId) });
  if (!periode) return { ok: false, message: "Onbekende periode" };
  const gewijzigd = await db
    .update(facturatieRegels)
    .set({ gefactureerd: true })
    .where(and(eq(facturatieRegels.periodeId, periodeId), eq(facturatieRegels.gefactureerd, false)))
    .returning({ id: facturatieRegels.id });
  revalidatePath(`/facturatie/${periodeId}`);
  revalidatePath("/facturatie");
  const n = gewijzigd.length;
  return { ok: true, message: n === 0 ? "Iedereen stond al op gefactureerd." : `${n} ${n === 1 ? "regel" : "regels"} op gefactureerd gezet.` };
}

export async function togglePeriode(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  const status = String(formData.get("status")) === "afgerond" ? "afgerond" : "open";
  await db.update(facturatiePeriodes).set({ status }).where(eq(facturatiePeriodes.id, id));
  revalidatePath(`/facturatie/${id}`);
  revalidatePath("/facturatie");
}

export async function aanvullenRegels(): Promise<ActionState> {
  await requireUser();
  const today = todayIso();
  await ensurePeriodesEnRegels(today);
  const n = await vulRegelsVoorGestartePeriodes(today);
  revalidatePath("/facturatie");
  return { ok: true, message: `${n} regel(s) toegevoegd` };
}
