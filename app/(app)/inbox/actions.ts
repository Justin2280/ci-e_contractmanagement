"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailsIn } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { gebruikersFout } from "@/lib/foutmelding";
import { syncInbox } from "@/lib/intake/sync";
import { processEmail } from "@/lib/intake/process";
import { ingestAttachments } from "@/lib/intake/ingest";
import { graphConfigured } from "@/lib/graph/client";
import type { ActionState } from "../inzetten/actions";
import { approveExtraction, type ApprovePayload } from "@/lib/review/approve";
import { applyPlanning, type ApplyPlanningPayload } from "@/lib/review/apply-planning";
import { applyIndexatie, type ApplyIndexatiePayload } from "@/lib/review/apply-indexatie";
import { applyInzetafspraak, type ApplyInzetafspraakPayload } from "@/lib/review/apply-inzetafspraak";
import { terughalenMail } from "@/lib/review/mail-status";

export async function syncNow(): Promise<ActionState> {
  await requireUser();
  try {
    const r = await syncInbox();
    revalidatePath("/inbox");
    return {
      ok: true,
      message: `${r.nieuw} nieuwe mail(s) opgehaald${r.dubbel ? `, ${r.dubbel} dubbele gemarkeerd` : ""}${r.dubbelVerwerkt ? `; let op: ${r.dubbelVerwerkt} mail(s) zijn twee keer goedgekeurd (zie de melding bij de mail)` : ""}`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}

export async function reprocessEmail(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const id = String(formData.get("id"));
  const vorige = await db.query.emailsIn.findFirst({ where: eq(emailsIn.id, id) });
  if (!vorige) return { ok: false, message: "Deze mail bestaat niet (meer)." };
  // Een verwerkte mail niet terugzetten: opnieuw goedkeuren zou alles dubbel aanmaken (B-066).
  if (vorige.verwerkstatus === "verwerkt") {
    return { ok: false, message: "Deze mail is al verwerkt; opnieuw verwerken zou alles dubbel aanmaken. Pas de gegevens aan op het contract of de inzet." };
  }
  try {
    await db.update(emailsIn).set({ verwerkstatus: "nieuw", fout: null }).where(eq(emailsIn.id, id));
    // Bijlagen opnieuw ophalen (bv. ingesloten berichten die een eerdere versie nog niet uitpakte).
    const mail = await db.query.emailsIn.findFirst({ where: eq(emailsIn.id, id), with: { bijlagen: true } });
    if (mail?.graphMessageId && !mail.graphMessageId.startsWith("demo-") && graphConfigured()) {
      // Mislukt het ophalen weer, dan blijft de vorige status staan (zie catch) in plaats van te verwerken zonder bijlage.
      await ingestAttachments(mail.id, mail.graphMessageId, mail.bodyText);
    }
    await processEmail(id);
    revalidatePath(`/inbox/${id}`);
    revalidatePath("/inbox");
    return { ok: true, message: "Opnieuw verwerkt" };
  } catch (err) {
    // Mislukt (bv. geen taalmodel): de vorige status en het vorige voorstel blijven staan.
    const message = gebruikersFout(err, "Opnieuw verwerken mislukt");
    const hadVoorstel = Boolean(vorige.extractieJson) && vorige.verwerkstatus !== "nieuw";
    await db
      .update(emailsIn)
      .set(hadVoorstel ? { verwerkstatus: vorige.verwerkstatus, fout: vorige.fout } : { verwerkstatus: "fout", fout: message })
      .where(eq(emailsIn.id, id));
    revalidatePath(`/inbox/${id}`);
    return { ok: false, message: hadVoorstel ? `Opnieuw verwerken mislukt (${message}); het vorige voorstel is bewaard.` : message };
  }
}

export async function ignoreEmail(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  // Een verwerkte mail blijft verwerkt.
  await db
    .update(emailsIn)
    .set({ verwerkstatus: "genegeerd" })
    .where(and(eq(emailsIn.id, id), ne(emailsIn.verwerkstatus, "verwerkt")));
  revalidatePath(`/inbox/${id}`);
  revalidatePath("/inbox");
}

/** Haalt een genegeerde mail terug naar "te beoordelen" (B-114). */
export async function restoreEmail(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  await terughalenMail(id);
  revalidatePath(`/inbox/${id}`);
  revalidatePath("/inbox");
}

export async function approveExtractionAction(payload: ApprovePayload): Promise<ActionState & { contractId?: string }> {
  const user = await requireUser();
  try {
    const result = await approveExtraction(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/contracten");
    revalidatePath("/acties");
    revalidatePath("/");
    return { ok: true, message: `Goedgekeurd en verwerkt${result.tariefMeldingen.length ? `. ${result.tariefMeldingen.join("; ")}.` : ""}`, contractId: result.contractId };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}

export async function applyPlanningAction(payload: ApplyPlanningPayload): Promise<ActionState> {
  const user = await requireUser();
  try {
    const r = await applyPlanning(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/acties");
    revalidatePath("/");
    const extra = r.contractActies.length ? `; ${r.contractActies.length} actie(s) om een contractverlenging op te vragen` : "";
    return { ok: true, message: `${r.bijgewerkt.length} inzet(ten) bijgewerkt, ${r.overgeslagen.length} overgeslagen${extra}` };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}

export async function applyIndexatieAction(payload: ApplyIndexatiePayload): Promise<ActionState> {
  const user = await requireUser();
  try {
    const r = await applyIndexatie(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/acties");
    revalidatePath("/");
    return {
      ok: true,
      message: `${r.bijgewerkt.length} tarief(ven) bijgewerkt${r.overgeslagen.length ? `, ${r.overgeslagen.length} overgeslagen` : ""}${r.correctieActies.length ? `; correctie-actie voor de facturatie aangemaakt` : ""}`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}

export async function applyInzetafspraakAction(payload: ApplyInzetafspraakPayload): Promise<ActionState> {
  const user = await requireUser();
  try {
    const r = await applyInzetafspraak(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/medewerkers");
    revalidatePath("/acties");
    revalidatePath("/");
    return {
      ok: true,
      message: `${r.inzetIds.length} inzet(ten) vastgelegd met status "contract afwachten"${r.overgeslagen.length ? `, ${r.overgeslagen.length} overgeslagen` : ""}; ${r.actieIds.length} actie(s) om de overeenkomst op te vragen`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}
