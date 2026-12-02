import { kaal } from "@/lib/queries/inzetten";

interface Zoekbaar {
  nummer: string;
  titel: string | null;
  nummerAlternatieven?: string[] | null;
  klant?: { naam: string } | null;
}

/**
 * Contracten die passen bij de zoekterm (nummer, ook een alternatief nummer, titel of klant), ongevoelig voor
 * hoofdletters, spaties, streepjes en accenten: dezelfde normalisatie als het zoeken op /inzetten (B-099).
 */
export function zoekContracten<T extends Zoekbaar>(rows: T[], q: string | null | undefined): T[] {
  const term = kaal(q ?? "");
  if (!term) return rows;
  return rows.filter((c) => [c.nummer, c.titel, ...(c.nummerAlternatieven ?? []), c.klant?.naam].some((v) => v && kaal(v).includes(term)));
}
