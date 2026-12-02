import { normaliseerMaandDag } from "@/lib/settings-schema";

/** Standaard CBS-kwartaal als het contract niets zegt (jaarmutatie 2e kwartaal). */
export const STANDAARD_KWARTAAL = 2;

const WOORDEN: Record<string, number> = { eerste: 1, tweede: 2, derde: 3, vierde: 4 };
/** Maandnamen en gangbare afkortingen ("jan.", "mrt", "okt") → maandnummer. */
const MAAND_AFKORTINGEN: Array<[RegExp, number]> = [
  [/^jan/, 1], [/^feb/, 2], [/^(mrt|maa)/, 3], [/^apr/, 4], [/^mei/, 5], [/^jun/, 6],
  [/^jul/, 7], [/^aug/, 8], [/^sep/, 9], [/^okt/, 10], [/^nov/, 11], [/^dec/, 12],
];

/**
 * Leest uit de indexatieclausule welk CBS-kwartaal geldt: "index 1e kwartaal", "eerste kwartaal",
 * "Q1", "K1", "kwartaal 1" of een prijspeil in een maand ("prijspeil januari 2022" = 1e kwartaal).
 * Geeft null als de tekst er niets over zegt.
 */
export function kwartaalUitToelichting(tekst: string | null | undefined): number | null {
  if (!tekst) return null;
  const t = tekst.toLowerCase();
  // "1e kwartaal", "4e kw", "3e kw.", "kwartaal 3", "Q1", "Q 1".
  const m = t.match(/\b([1-4])\s*(?:e|ste|de)\s*(?:kwartaal|kw)\b/) ?? t.match(/\bkwartaal\s*([1-4])\b/) ?? t.match(/\bq\s*([1-4])\b/);
  if (m) return Number(m[1]);
  // "K1" alleen in een index-context: "CAO K1 verhoging" is geen kwartaal.
  const k = t.match(/\bk\s*([1-4])\b/);
  if (k && /index|cbs|prijs/.test(t) && !/\bcao\b/.test(t)) return Number(k[1]);
  const w = t.match(/\b(eerste|tweede|derde|vierde)\s+kwartaal\b/);
  if (w) return WOORDEN[w[1]];
  // "Prijspeil van prijzen in art. 11.1 is januari 2022": het prijspeil ligt in januari, dus de index van het 1e kwartaal.
  const p = t.match(/prijspeil[^\n]{0,80}?\b(jan|feb|mrt|maa|apr|mei|jun|jul|aug|sep|okt|nov|dec)[a-z]*\b/);
  const maand = p ? MAAND_AFKORTINGEN.find(([re]) => re.test(p[1]))?.[1] : undefined;
  return maand ? Math.ceil(maand / 3) : null;
}

/** Het CBS-kwartaal dat voor een contract geldt: expliciet vastgelegd, anders uit de clausule, anders de standaard. */
export function indexatieKwartaalVan(contract: { indexatieKwartaal?: number | null; indexatieToelichting?: string | null } | null | undefined): number {
  if (!contract) return STANDAARD_KWARTAAL;
  if (contract.indexatieKwartaal && contract.indexatieKwartaal >= 1 && contract.indexatieKwartaal <= 4) return contract.indexatieKwartaal;
  return kwartaalUitToelichting(contract.indexatieToelichting) ?? STANDAARD_KWARTAAL;
}

/** Waar het kwartaal van een contract vandaan komt: ingesteld, uit de clausule afgeleid, of de standaard (een gok). */
export function indexatieKwartaalBron(contract: { indexatieKwartaal?: number | null; indexatieToelichting?: string | null } | null | undefined): "ingesteld" | "clausule" | "standaard" {
  if (contract?.indexatieKwartaal && contract.indexatieKwartaal >= 1 && contract.indexatieKwartaal <= 4) return "ingesteld";
  return kwartaalUitToelichting(contract?.indexatieToelichting) !== null ? "clausule" : "standaard";
}

/**
 * CBS-cijfer bij een bestaande indexatie-aanvraag: het jaar staat in de sleutel (`indexatie_aanvragen:<contract>:<jaar>`).
 * Vooraf: het cijfer van het jaar vóór het indexatiemoment, ook als de mail pas na dat moment wordt opgesteld (B-051);
 * achteraf: het jaar van de aanvraag zelf. Zonder jaar in de sleutel: `indexatieReferentie`.
 */
export function indexatieReferentieVoorActie(
  contract: Parameters<typeof indexatieReferentie>[0],
  dedupeKey: string | null | undefined,
  today: string,
): { jaar: number; kwartaal: number } {
  const sleuteljaar = Number(dedupeKey?.match(/:(\d{4})$/)?.[1] ?? NaN);
  if (!Number.isFinite(sleuteljaar)) return indexatieReferentie(contract, today);
  const kwartaal = indexatieKwartaalVan(contract);
  return { jaar: (contract?.indexatieWijze ?? "vooraf") === "achteraf_correctie" ? sleuteljaar : sleuteljaar - 1, kwartaal };
}

/**
 * Welk CBS-cijfer (jaar + kwartaal) bij de indexatie van een contract hoort.
 * - achteraf_correctie: het cijfer van het lopende jaar (indexatie over het jaar dat loopt, bv. 1e kwartaal 2026).
 * - vooraf: het cijfer van het jaar vóór het eerstvolgende indexatiemoment (bv. 2e kwartaal 2026 voor 1 januari 2027,
 *   "twee kwartalen vertraagd").
 */
export function indexatieReferentie(
  contract: { indexatieKwartaal?: number | null; indexatieToelichting?: string | null; indexatieWijze?: string | null; indexatieMoment?: string | null } | null | undefined,
  today: string,
): { jaar: number; kwartaal: number } {
  const kwartaal = indexatieKwartaalVan(contract);
  const jaarNu = Number(today.slice(0, 4));
  if ((contract?.indexatieWijze ?? "vooraf") === "achteraf_correctie") return { jaar: jaarNu, kwartaal };
  const mmdd = normaliseerMaandDag(contract?.indexatieMoment) ?? "01-01";
  const momentJaar = `${jaarNu}-${mmdd}` >= today ? jaarNu : jaarNu + 1;
  return { jaar: momentJaar - 1, kwartaal };
}
