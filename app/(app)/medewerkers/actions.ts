"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { inArray } from "drizzle-orm";
import { auditLog, inzetten } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { herstelMedewerkerInDienst, zetMedewerkerUitDienst } from "@/lib/review/approve";
import type { ActionState } from "../inzetten/actions";

const UitDienstSchema = z.object({
  id: z.string().uuid(),
  uitDienstOp: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

type UitDienstState = (NonNullable<ActionState> & { aangepast?: Array<{ id: string; label: string; van: string; naar: string }> }) | null;

const datumNl = (iso: string | null) => (iso ? iso.split("-").reverse().join("-") : "geen einddatum");

/**
 * Markeert een medewerker als uit dienst. Alleen inzetten die na de uitdienstdatum doorlopen worden
 * ingekort; een inzet die nog moet starten gaat niet door (B-083). Geeft terug welke inzetten zijn aangepast.
 */
export async function zetUitDienst(_prev: ActionState, formData: FormData): Promise<UitDienstState> {
  const user = await requireUser();
  const parsed = UitDienstSchema.safeParse({ id: formData.get("id"), uitDienstOp: formData.get("uitDienstOp") });
  if (!parsed.success) return { ok: false, message: "Vul een geldige datum in." };
  const { id, uitDienstOp } = parsed.data;
  const result = await db.transaction(async (tx) => {
    const r = await zetMedewerkerUitDienst(tx, id, uitDienstOp, { userId: user.id });
    await tx.insert(auditLog).values({ userId: user.id, actie: "medewerker.uit_dienst", entiteit: "medewerker", entiteitId: id, details: { uitDienstOp, beeindigd: r.beeindigd } });
    return r;
  });
  const details = result.aangepast.length
    ? await db.query.inzetten.findMany({ where: inArray(inzetten.id, result.aangepast.map((a) => a.id)), with: { klant: true, project: true } })
    : [];
  const aangepast = result.aangepast.map((a) => {
    const i = details.find((x) => x.id === a.id);
    return {
      id: a.id,
      label: `${i?.klant?.naam ?? "?"}${i?.project ? ` · ${i.project.naam}` : ""}`,
      van: a.vorige.einddatum ? `tot ${datumNl(a.vorige.einddatum)}` : "geen einddatum",
      naar: a.nietGestart ? "gaat niet door (startte pas later)" : `tot ${datumNl(a.naar.einddatum)}`,
    };
  });
  revalidatePath("/medewerkers");
  revalidatePath(`/medewerkers/${id}`);
  revalidatePath("/inzetten");
  revalidatePath("/acties");
  revalidatePath("/");
  return {
    ok: true,
    message: `Uit dienst per ${datumNl(uitDienstOp)}; ${aangepast.length === 1 ? "1 inzet" : `${aangepast.length} inzetten`} aangepast${aangepast.length ? `: ${aangepast.map((a) => `${a.label} (${a.naar})`).join("; ")}` : ""}.`,
    aangepast,
  };
}

/** Maakt een uit-dienst-markering ongedaan en herstelt de inzetten die daardoor waren ingekort (B-102). */
export async function herstelInDienst(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!id) return { ok: false, message: "Onbekende medewerker." };
  const { hersteld } = await db.transaction(async (tx) => {
    const r = await herstelMedewerkerInDienst(tx, id);
    await tx.insert(auditLog).values({ userId: user.id, actie: "medewerker.in_dienst", entiteit: "medewerker", entiteitId: id, details: { hersteld: r.hersteld } });
    return r;
  });
  revalidatePath("/medewerkers");
  revalidatePath(`/medewerkers/${id}`);
  revalidatePath("/inzetten");
  return {
    ok: true,
    message: `Medewerker staat weer op actief${hersteld.length ? `; ${hersteld.length === 1 ? "1 inzet" : `${hersteld.length} inzetten`} hersteld naar de stand van vóór het uit dienst melden` : "; er waren geen inzetten te herstellen"}.`,
  };
}
