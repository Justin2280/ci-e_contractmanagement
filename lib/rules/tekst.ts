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

/** Zet ISO-datums (jjjj-mm-dd) in een kant-en-klare zin om naar dd-mm-jjjj, voor tekst uit gedeelde hulpfuncties. */
export function isoDatumsNaarNl(tekst: string): string {
  return tekst.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3-$2-$1");
}
