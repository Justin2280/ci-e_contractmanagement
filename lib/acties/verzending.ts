import { addDays, parseISO } from "date-fns";
import { and, eq } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/lib/db";
import { acties, emailsUit } from "@/lib/db/schema";
import { toIsoDate, todayIso } from "@/lib/format";
import { enqueteNaVersturen } from "@/lib/tevredenheid/service";

const TEVREDENHEID = ["tevredenheid_medewerker", "tevredenheid_jaarlijks"];

/**
 * Legt vast dat de mail van een actie verstuurd is: direct vanuit de app, of door de gebruiker vanuit Outlook (na
 * "Als concept in mijn Outlook"). Het concept gaat op verstuurd, de actie op verstuurd met een opvolgdatum (zonder
 * reactie binnen N dagen komt hij terug), en een tweede verstuurde mail telt als herinnering. Voor een
 * tevredenheidsactie worden ook onderwerp en ontvanger op de uitnodiging vastgelegd.
 */
export async function verzendingVastleggen(
  input: {
    actieId: string;
    mailId: string;
    aan: string[];
    onderwerp: string;
    opvolgenNaDagen: number;
    mailbox?: string | null;
    body?: string | null;
    internDomein?: string | null;
    today?: string;
  },
  database: Db = defaultDb,
): Promise<void> {
  const today = input.today ?? todayIso();
  await database
    .update(emailsUit)
    .set({
      status: "verstuurd",
      verstuurdOp: new Date(),
      ...(input.mailbox ? { outlookMailbox: input.mailbox } : {}),
      ...(input.body ? { definitieveBody: input.body } : {}),
    })
    .where(eq(emailsUit.id, input.mailId));
  const huidig = await database.query.acties.findFirst({ where: eq(acties.id, input.actieId) });
  if (!huidig) return;
  const verstuurd = await database.query.emailsUit.findMany({ where: and(eq(emailsUit.actieId, input.actieId), eq(emailsUit.status, "verstuurd")), columns: { id: true } });
  const isHerinnering = verstuurd.length > 1;
  await database
    .update(acties)
    .set({
      status: "verstuurd",
      afgerondOp: null,
      opvolgenOp: toIsoDate(addDays(parseISO(today), input.opvolgenNaDagen)),
      herinneringen: isHerinnering ? huidig.herinneringen + 1 : huidig.herinneringen,
    })
    .where(eq(acties.id, input.actieId));
  if (TEVREDENHEID.includes(huidig.soort)) {
    await enqueteNaVersturen(input.actieId, { aan: input.aan, onderwerp: input.onderwerp, verstuurd: true, internDomein: input.internDomein ?? null }, database);
  }
}
