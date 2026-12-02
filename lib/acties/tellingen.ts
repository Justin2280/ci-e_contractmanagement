import { addDays, parseISO } from "date-fns";
import { and, count, eq, gte, inArray, lt, lte, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { acties, emailsIn, inzetten } from "@/lib/db/schema";
import { faseOp, looptOp, zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { toIsoDate } from "@/lib/format";
import { OPEN_STATUSSEN, TEVREDENHEID_SOORTEN } from "@/lib/acties/groepen";

/** Hoe ver vooruit "loopt binnenkort af" kijkt. */
export const LOOPT_AF_DAGEN = 90;

export interface Tellingen {
  /** Gewone acties die open staan (open of concept klaar), zonder klanttevredenheid. */
  openActies: number;
  /** Daarvan over tijd. */
  overTijd: number;
  /** Verstuurde mails waarop de opvolgdatum is verstreken. */
  zonderReactie: number;
  /** Openstaande klanttevredenheidsacties (eigen blok). */
  tevredenheid: number;
  mailsTeBeoordelen: number;
  /** Inzetten die vandaag echt lopen: gestart, einde niet verstreken, niet beëindigd (A2; geplande tellen niet mee). */
  lopendeInzetten: number;
  /** Inzetten met een verstreken vaste einddatum waarover nog niets is vastgelegd. */
  eindeVerstreken: number;
  /** Inzetten zonder eindbesluit met een vaste einddatum vanaf vandaag tot en met 90 dagen vooruit. */
  looptAf90: number;
}

/**
 * Eén bron voor alle aantallen op het Dashboard en in het menu (B-098). Alles wordt in de database geteld,
 * nooit op een afgekapte lijst.
 */
export async function tellingen(today: string): Promise<Tellingen> {
  const horizon = toIsoDate(addDays(parseISO(today), LOOPT_AF_DAGEN));
  const open = inArray(acties.status, [...OPEN_STATUSSEN]);
  const gewoon = notInArray(acties.soort, [...TEVREDENHEID_SOORTEN]);
  // "Loopt af" blijft voor dezelfde inzetten gelden als vroeger: alles zonder vastgelegd einde.
  const zonderBesluit = zonderEindbesluit();
  const n = async (q: Promise<Array<{ n: number }>>) => (await q)[0]?.n ?? 0;
  const [openActies, overTijd, zonderReactie, tevredenheid, mailsTeBeoordelen, lopendeInzetten, eindeVerstreken, looptAf90] = await Promise.all([
    n(db.select({ n: count() }).from(acties).where(and(open, gewoon))),
    n(db.select({ n: count() }).from(acties).where(and(open, gewoon, lt(acties.vervaldatum, today)))),
    n(db.select({ n: count() }).from(acties).where(and(eq(acties.status, "verstuurd"), lte(acties.opvolgenOp, today)))),
    n(db.select({ n: count() }).from(acties).where(and(open, inArray(acties.soort, [...TEVREDENHEID_SOORTEN])))),
    n(db.select({ n: count() }).from(emailsIn).where(eq(emailsIn.verwerkstatus, "te_beoordelen"))),
    n(db.select({ n: count() }).from(inzetten).where(looptOp(today))),
    n(db.select({ n: count() }).from(inzetten).where(faseOp("einde_verstreken", today))),
    n(
      db
        .select({ n: count() })
        .from(inzetten)
        .where(and(zonderBesluit, eq(inzetten.einddatumType, "vast"), gte(inzetten.einddatum, today), lte(inzetten.einddatum, horizon))),
    ),
  ]);
  return { openActies, overTijd, zonderReactie, tevredenheid, mailsTeBeoordelen, lopendeInzetten, eindeVerstreken, looptAf90 };
}
