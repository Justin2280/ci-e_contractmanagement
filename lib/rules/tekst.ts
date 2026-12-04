import { differenceInCalendarDays, parseISO } from "date-fns";
import { fmtDateShort } from "@/lib/format";

/**
 * Notatie voor de toelichting bij een actie (B-097, B-110): datums als dd-mm-jjjj en bedragen als "€ 118,00".
 * Alleen voor de tekst die mensen lezen; sleutels en opgeslagen waarden blijven ISO en getallen.
 */

/** Datum als dd-mm-jjjj; een lege waarde wordt "?". */
export function datumNl(iso: string | null | undefined): string {
  return iso ? fmtDateShort(iso) : "?";
}

const BEDRAG = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Bedrag als "€ 1.234,50". Met een gewone spatie na het euroteken (niet de vaste spatie van `fmtMoney`), zodat de tekst
 * in conceptmails en zoekopdrachten hetzelfde blijft als wat iemand zelf zou typen.
 */
export function bedragNl(n: number): string {
  return `€ ${BEDRAG.format(n)}`;
}

/**
 * Afzendernaam zoals Outlook hem soms geeft ("Weert, Justin de") als "Justin de Weert", zodat de Inbox namen op één
 * manier toont (3C-F26). Alleen bij precies één komma en een gewone persoonsnaam erachter; anders ongewijzigd.
 */
export function naamVoorAchter(naam: string | null | undefined): string | null {
  if (!naam) return null;
  const m = naam.trim().match(/^([^,]+),\s*([^,]+)$/u);
  if (!m) return naam;
  const [, achter, voor] = m;
  if (!/^[\p{L}][\p{L}.'\- ]*$/u.test(voor) || !/^[\p{L}][\p{L}'\- ]*$/u.test(achter)) return naam;
  if (/\b(b\.?v\.?|n\.?v\.?|v\.?o\.?f\.?)$/iu.test(voor.trim())) return naam;
  return `${voor.trim()} ${achter.trim()}`;
}

/** Zet ISO-datums (jjjj-mm-dd) in een kant-en-klare zin om naar dd-mm-jjjj, voor tekst uit gedeelde hulpfuncties. */
export function isoDatumsNaarNl(tekst: string): string {
  return tekst.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3-$2-$1");
}

/** "over 28 dagen", "morgen", "vandaag", "gisteren" of "3 dagen geleden": de afstand van `today` tot `datum` (beide jjjj-mm-dd). */
export function dagenTot(datum: string, today: string): string {
  const n = differenceInCalendarDays(parseISO(datum), parseISO(today));
  if (n === 0) return "vandaag";
  if (n === 1) return "morgen";
  if (n === -1) return "gisteren";
  return n > 0 ? `over ${n} dagen` : `${-n} dagen geleden`;
}

/** Een datum die echt bestaat (30 februari niet), als jjjj-mm-dd. */
function bestaat(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/**
 * De toelichting van een actie zoals hij getoond wordt. De tekst is opgeslagen op de dag dat de actie werd aangemaakt;
 * wat van vandaag afhangt wordt hier uitgerekend:
 * - datums in jjjj-mm-dd (oude teksten) als dd-mm-jjjj;
 * - achter "Inzet eindigt op <datum>" komt het aantal dagen van vandaag; een oud, opgeslagen "(over N dagen)" op die
 *   plek wordt daardoor vervangen.
 * Andere tekst (ook een handmatig getypte toelichting) blijft zoals hij is; staat er geen bestaande datum, dan ook.
 */
export function toelichtingVoorWeergave(tekst: string | null | undefined, today: string): string | null {
  if (!tekst) return null;
  return isoDatumsNaarNl(tekst).replace(/\bInzet eindigt op (\d{2})-(\d{2})-(\d{4})( \(over -?\d+ dagen\))?/g, (heel, d: string, m: string, j: string) => {
    const iso = `${j}-${m}-${d}`;
    return bestaat(iso) ? `Inzet eindigt op ${d}-${m}-${j} (${dagenTot(iso, today)})` : heel;
  });
}
