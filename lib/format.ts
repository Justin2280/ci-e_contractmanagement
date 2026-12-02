import { format, parseISO, isValid } from "date-fns";
import { nl } from "date-fns/locale";

export function fmtDate(value: string | Date | null | undefined, pattern = "d MMM yyyy"): string {
  if (!value) return "—";
  const d = typeof value === "string" ? parseISO(value) : value;
  if (!isValid(d)) return String(value);
  return format(d, pattern, { locale: nl });
}

export function fmtDateShort(value: string | Date | null | undefined): string {
  return fmtDate(value, "dd-MM-yyyy");
}

const eur = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

export function fmtMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "string" ? Number(value) : value;
  if (Number.isNaN(n)) return String(value);
  return eur.format(n);
}

/**
 * Leest een bedrag zoals een Nederlander het typt: "95,50", "95.50", "€ 95,50", "1.000,50", "95,-".
 * Leeg geeft null, onleesbaar geeft NaN.
 */
export function parseBedrag(invoer: string | null | undefined): number | null {
  let s = String(invoer ?? "")
    .replace(/€|eur(o)?/gi, "")
    .replace(/\s/g, "")
    .replace(/,-$/, "");
  if (s === "") return null;
  const komma = s.lastIndexOf(",");
  const punt = s.lastIndexOf(".");
  if (komma >= 0 && punt >= 0) {
    // Het laatste scheidingsteken is het decimaalteken; het andere is voor duizendtallen.
    s = komma > punt ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (komma >= 0) {
    if ((s.match(/,/g) ?? []).length > 1) return NaN;
    s = s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.000" of "12.500.000": punten als duizendtallen
    s = s.replace(/\./g, "");
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

/** Een bedrag voor in een invoerveld: "95,50" (komma, twee decimalen, geen euroteken); leeg bij geen bedrag. */
export function fmtBedragInvoer(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(2).replace(".", ",");
}

/** Een getal met een vast aantal decimalen en een komma, bv. een gemiddelde "3,7". */
export function fmtGetal(value: number | string | null | undefined, decimalen = 1): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  return n.toFixed(decimalen).replace(".", ",");
}

const aantalNl = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });

/** Een aantal zoals een Nederlander het leest, met hoogstens twee decimalen: 928, 634,25, 1.234,5. */
export function fmtAantal(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  return aantalNl.format(n);
}

const NL_DATUM =new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * De datum van vandaag in Nederland als YYYY-MM-DD, ongeacht de tijdzone van de server (Vercel draait in UTC):
 * tussen 00:00 en 01:00/02:00 Nederlandse tijd is het hier al morgen (B-052). Zelfde aanpak als `dagdeel()`.
 */
export function todayIso(now: Date = new Date()): string {
  return NL_DATUM.format(now);
}

export function toIsoDate(d: Date): string {
  return format(d, "yyyy-MM-dd");
}
