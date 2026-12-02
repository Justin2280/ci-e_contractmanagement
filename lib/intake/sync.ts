import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { deltaLinks, emailsIn } from "@/lib/db/schema";
import { inboxDelta } from "@/lib/graph/mail";
import { GraphError } from "@/lib/graph/client";
import { inboxResource } from "@/lib/graph/subscriptions";
import { markDuplicateMails } from "./dedupe";
import { ingestMessage } from "./ingest";
import { markStaleProcessing, processEmail } from "./process";

/**
 * Delta sync of the shared inbox: the source of truth. Webhooks only make
 * this faster. Safe to run repeatedly (idempotent per message).
 */
/** Graph meldt dat de opgeslagen delta-link niet meer geldig is. */
export function isDeltaVerlopen(err: unknown): boolean {
  if (err instanceof GraphError && err.status === 410) return true;
  const tekst = err instanceof Error ? `${err.message} ${(err as { code?: string }).code ?? ""}` : String(err);
  return /\b410\b|SyncStateNotFound|resyncRequired|SyncStateInvalid/i.test(tekst);
}

export async function syncInbox(opts: { process?: boolean } = {}): Promise<{ nieuw: number; totaal: number; dubbel: number; dubbelVerwerkt: number }> {
  // Vastgelopen verwerkingen (functie afgebroken) eerst zichtbaar maken als fout.
  await markStaleProcessing();
  const resource = inboxResource();
  const stored = await db.query.deltaLinks.findFirst({ where: eq(deltaLinks.resource, resource) });
  const since = stored ? undefined : new Date(Date.now() - 14 * 86400 * 1000);
  let delta: Awaited<ReturnType<typeof inboxDelta>>;
  try {
    delta = await inboxDelta({ deltaLink: stored?.deltaLink, since });
  } catch (err) {
    // Ongeldig geworden delta-link (Graph 410 / SyncStateNotFound): wissen en opnieuw beginnen met een volledige
    // ronde vanaf 30 dagen terug (B-075). Dubbele mails vangt de bestaande dedupe op.
    if (!stored || !isDeltaVerlopen(err)) throw err;
    await db.delete(deltaLinks).where(eq(deltaLinks.resource, resource));
    delta = await inboxDelta({ deltaLink: null, since: new Date(Date.now() - 30 * 86400 * 1000) });
  }
  const { created, deltaLink } = delta;

  let nieuw = 0;
  const newIds: string[] = [];
  let onvolledig = false;
  for (const m of created) {
    // Eén mislukte mail breekt de sync niet af (B-067): de rest wordt gewoon ingelezen en verwerkt.
    try {
      const { emailId, isNew, bijlageFout } = await ingestMessage(m.id);
      if (isNew) {
        nieuw++;
        if (!bijlageFout) newIds.push(emailId);
      }
    } catch (err) {
      // Nog geen rij (bericht zelf niet op te halen): de delta-link niet opslaan, zodat de volgende run het opnieuw probeert.
      onvolledig = true;
      console.error("Mail inlezen mislukt", m.id, err);
    }
  }
  if (deltaLink && !onvolledig) {
    await db
      .insert(deltaLinks)
      .values({ resource, deltaLink })
      .onConflictDoUpdate({ target: deltaLinks.resource, set: { deltaLink } });
  }
  if (opts.process !== false) {
    for (const id of newIds) {
      try {
        await processEmail(id);
      } catch (err) {
        await db
          .update(emailsIn)
          .set({ verwerkstatus: "fout", fout: err instanceof Error ? err.message : String(err) })
          .where(eq(emailsIn.id, id));
      }
    }
  }
  // Eerder dubbel binnengehaalde berichten (webhook + delta onder verschillende ids) opruimen.
  const { gemarkeerd: dubbel, dubbelVerwerkt } = await markDuplicateMails();
  return { nieuw, totaal: created.length, dubbel, dubbelVerwerkt };
}
