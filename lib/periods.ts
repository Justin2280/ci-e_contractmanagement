import { addDays, differenceInCalendarDays, parseISO } from "date-fns";
import { toIsoDate } from "./format";

/**
 * Four-weekly invoicing periods, matching the Excel "Periode" sheets:
 * period 1 of a year starts on 1 January and each period spans 28 days.
 * The last period (13) runs to 31 December (29/30 days).
 */
export interface Periode {
  jaar: number;
  nummer: number;
  startdatum: string; // ISO date
  einddatum: string; // ISO date (inclusive)
  weken: string; // e.g. "1-4"
}

export const PERIODE_LENGTE_DAGEN = 28;
export const PERIODES_PER_JAAR = 13;

export function periodesVoorJaar(jaar: number): Periode[] {
  const result: Periode[] = [];
  // Kalenderdatums in lokale tijd (zoals parseISO en toIsoDate), zodat de uitkomst niet van de tijdzone van de server afhangt (B-052).
  const jaarStart = new Date(jaar, 0, 1);
  const jaarEind = new Date(jaar, 11, 31);
  for (let n = 1; n <= PERIODES_PER_JAAR; n++) {
    const start = addDays(jaarStart, (n - 1) * PERIODE_LENGTE_DAGEN);
    let eind = addDays(start, PERIODE_LENGTE_DAGEN - 1);
    if (n === PERIODES_PER_JAAR || eind > jaarEind) eind = jaarEind;
    result.push({
      jaar,
      nummer: n,
      startdatum: toIsoDate(start),
      einddatum: toIsoDate(eind),
      weken: `${(n - 1) * 4 + 1}-${n * 4}`,
    });
  }
  return result;
}

export function periodeVoorDatum(date: Date | string): Periode {
  const d = typeof date === "string" ? parseISO(date) : date;
  // Het jaar van de kalenderdatum zelf (parseISO geeft lokale middernacht); getUTCFullYear gaf op 1 januari onder
  // Nederlandse tijd nog het vorige jaar (B-052).
  const jaar = typeof date === "string" ? Number(date.slice(0, 4)) : d.getFullYear();
  const dayIndex = differenceInCalendarDays(d, new Date(jaar, 0, 1));
  const nummer = Math.min(PERIODES_PER_JAAR, Math.floor(dayIndex / PERIODE_LENGTE_DAGEN) + 1);
  return periodesVoorJaar(jaar)[nummer - 1];
}

/**
 * De laatst afgesloten 4-wekenperiode vóór `today` (bij een datum in periode 1: periode 13 van
 * het jaar ervoor), met de nominale eindweek (periode n = weken 4n-3 t/m 4n). Indexaties achteraf
 * worden tot en met deze periode gecorrigeerd.
 */
export function laatstAfgeslotenPeriode(today: Date | string): Periode & { eindWeek: number } {
  const lopend = periodeVoorDatum(today);
  const vorige = lopend.nummer > 1 ? periodesVoorJaar(lopend.jaar)[lopend.nummer - 2] : periodesVoorJaar(lopend.jaar - 1)[PERIODES_PER_JAAR - 1];
  return { ...vorige, eindWeek: vorige.nummer * 4 };
}

/** True when the [start, eind] range of an assignment overlaps a period. */
export function inzetActiefInPeriode(
  inzet: { startdatum: string | null; einddatum: string | null },
  periode: Pick<Periode, "startdatum" | "einddatum">,
): boolean {
  const start = inzet.startdatum ?? "0000-01-01";
  const eind = inzet.einddatum ?? "9999-12-31";
  return start <= periode.einddatum && eind >= periode.startdatum;
}

/**
 * Tot en met welke periode een indexatie-correctie loopt als het verzoek nu uitgaat. Loopt de lopende
 * periode binnen `marge` dagen af, dan is die afgesloten tegen de tijd dat de klant de bon opmaakt
 * (Nieuw-Zuid: "correctie t/m week 40", nieuw tarief vanaf week 41); anders de laatst afgesloten periode.
 */
export function correctieEindPeriode(today: Date | string, marge = 7): Periode & { eindWeek: number; lopend: boolean } {
  const lopend = periodeVoorDatum(today);
  const dagenTotEinde = differenceInCalendarDays(parseISO(lopend.einddatum), typeof today === "string" ? parseISO(today) : today);
  if (dagenTotEinde <= marge) return { ...lopend, eindWeek: lopend.nummer * 4, lopend: true };
  return { ...laatstAfgeslotenPeriode(today), lopend: false };
}

/**
 * De correctieperiode in woorden, voor het verzoek aan de klant én de correctie-actie na verwerken (één bron, B-043):
 * `tm` = "week 44 (periode 11, afgesloten 2026-11-04)", `vanaf` = "periode 12 (week 45)", en na periode 13
 * "periode 1 van 2027" in plaats van een niet-bestaande periode 14 (B-053).
 */
export function correctieTekst(today: Date | string): { periode: Periode & { eindWeek: number; lopend: boolean }; tm: string; vanaf: string } {
  const p = correctieEindPeriode(today);
  const tm = `week ${p.eindWeek} (periode ${p.nummer}, ${p.lopend ? "loopt t/m" : "afgesloten"} ${p.einddatum})`;
  const vanaf = p.nummer >= PERIODES_PER_JAAR ? `periode 1 van ${p.jaar + 1}` : `periode ${p.nummer + 1} (week ${p.eindWeek + 1})`;
  return { periode: p, tm, vanaf };
}
