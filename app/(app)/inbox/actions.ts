"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditLog, emailsIn } from "@/lib/db/schema";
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
import { VerlagingNietBevestigd, type VerlagingBij } from "@/lib/review/verlaging";
import { terughalenMail } from "@/lib/review/mail-status";
import { isoDatumsNaarNl } from "@/lib/rules/tekst";

const aantal = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

export async function syncNow(): Promise<ActionState> {
  await requireUser();
  try {
    const r = await syncInbox();
    revalidatePath("/inbox");
    return {
      ok: true,
      message: `${aantal(r.nieuw, "nieuwe mail", "nieuwe mails")} opgehaald${r.dubbel ? `, ${r.dubbel} dubbele gemarkeerd` : ""}${r.dubbelVerwerkt ? `; let op: ${aantal(r.dubbelVerwerkt, "mail is", "mails zijn")} twee keer goedgekeurd (zie de melding bij de mail)` : ""}`,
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
    return { ok: false, message: "Deze mail is al verwerkt; opnieuw laten lezen zou alles dubbel aanmaken. Pas de gegevens aan op het contract of de inzet." };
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
    return { ok: true, message: "Het voorstel is opnieuw gemaakt." };
  } catch (err) {
    // Mislukt (bv. geen taalmodel): de vorige status en het vorige voorstel blijven staan.
    const message = gebruikersFout(err, "Opnieuw laten lezen mislukt");
    const hadVoorstel = Boolean(vorige.extractieJson) && vorige.verwerkstatus !== "nieuw";
    await db
      .update(emailsIn)
      .set(hadVoorstel ? { verwerkstatus: vorige.verwerkstatus, fout: vorige.fout } : { verwerkstatus: "fout", fout: message })
      .where(eq(emailsIn.id, id));
    revalidatePath(`/inbox/${id}`);
    return { ok: false, message: hadVoorstel ? `Opnieuw laten lezen mislukt (${message}); het vorige voorstel is bewaard.` : message };
  }
}

export async function ignoreEmail(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id"));
  // Een verwerkte mail blijft verwerkt.
  const rows = await db
    .update(emailsIn)
    .set({ verwerkstatus: "genegeerd" })
    .where(and(eq(emailsIn.id, id), ne(emailsIn.verwerkstatus, "verwerkt"), ne(emailsIn.verwerkstatus, "genegeerd")))
    .returning({ id: emailsIn.id });
  // Vastleggen wie negeerde, zodat de mail "Genegeerd op … door …" kan tonen (W7).
  if (rows.length) await db.insert(auditLog).values({ userId: user.id, actie: "email.genegeerd", entiteit: "email", entiteitId: id });
  revalidatePath(`/inbox/${id}`);
  revalidatePath("/inbox");
}

/** Haalt een genegeerde mail terug naar "te beoordelen" (B-114). */
export async function restoreEmail(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id"));
  if (await terughalenMail(id)) await db.insert(auditLog).values({ userId: user.id, actie: "email.teruggehaald", entiteit: "email", entiteitId: id });
  revalidatePath(`/inbox/${id}`);
  revalidatePath("/inbox");
}

/** `verlaging`: de server weigerde een tariefverlaging zonder akkoord; het scherm toont bij die regel het vinkje. */
type MetVerlaging = { verlaging?: VerlagingBij };
const verlagingUit = (err: unknown): MetVerlaging => (err instanceof VerlagingNietBevestigd ? { verlaging: err.bij } : {});

export async function approveExtractionAction(payload: ApprovePayload): Promise<ActionState & MetVerlaging & { contractId?: string }> {
  const user = await requireUser();
  try {
    const result = await approveExtraction(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/contracten");
    revalidatePath("/acties");
    revalidatePath("/");
    return { ok: true, message: `Goedgekeurd: contract en ${aantal(result.inzetIds.length, "inzet", "inzetten")} opgeslagen${result.tariefMeldingen.length ? `. ${isoDatumsNaarNl(result.tariefMeldingen.join("; "))}.` : ""}`, contractId: result.contractId };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt"), ...verlagingUit(err) };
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
    const extra = r.contractActies.length ? `; ${aantal(r.contractActies.length, "actie", "acties")} om een contractverlenging op te vragen` : "";
    return { ok: true, message: `Goedgekeurd: ${aantal(r.bijgewerkt.length, "inzet", "inzetten")} bijgewerkt${r.overgeslagen.length ? `, ${r.overgeslagen.length} overgeslagen (${isoDatumsNaarNl(r.overgeslagen.join(", "))})` : ""}${extra}` };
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
      message: `Goedgekeurd: ${aantal(r.bijgewerkt.length, "tarief", "tarieven")} bijgewerkt${r.overgeslagen.length ? `, ${r.overgeslagen.length} overgeslagen (${isoDatumsNaarNl(r.overgeslagen.join("; "))})` : ""}${r.correctieActies.length ? `; correctie-actie voor de facturatie aangemaakt` : ""}${r.meldingen.length ? `. ${isoDatumsNaarNl(r.meldingen.join("; "))}` : ""}`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt") };
  }
}

export async function applyInzetafspraakAction(payload: ApplyInzetafspraakPayload): Promise<ActionState & MetVerlaging> {
  const user = await requireUser();
  try {
    const r = await applyInzetafspraak(payload, user.id);
    revalidatePath(`/inbox/${payload.emailId}`);
    revalidatePath("/inbox");
    revalidatePath("/inzetten");
    revalidatePath("/medewerkers/[id]", "page");
    revalidatePath("/acties");
    revalidatePath("/");
    return {
      ok: true,
      message: `Goedgekeurd: ${aantal(r.inzetIds.length, "inzet", "inzetten")} opgeslagen (het contract volgt nog)${r.overgeslagen.length ? `, ${r.overgeslagen.length} overgeslagen` : ""}; ${aantal(r.actieIds.length, "actie", "acties")} om het contract op te vragen${r.tariefMeldingen.length ? `. ${isoDatumsNaarNl(r.tariefMeldingen.join("; "))}` : ""}`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inbox-actie mislukt"), ...verlagingUit(err) };
  }
}
