import { fmtDateShort, todayIso } from "@/lib/format";

/**
 * De status van een contract zoals de app hem toont, uitgerekend uit wat er al is opgeslagen (geen database nodig).
 *
 * Een mens zet alleen "concept" of "beëindigd" (bv. opgezegd); "verlopen" rekent de app zelf uit uit de einddatum.
 * De opgeslagen waarde `verlopen` (vroeger met de hand gezet) blijft gelden als er geen verstreken vaste einddatum is.
 * Een einddatum die vandaag is, loopt nog. Bij een einde "onbepaald", "n.t.b." of "tot einde opdracht" telt een
 * (oude) datum in het veld niet.
 */
export type ContractStatusSoort = "loopt" | "verlopen" | "concept" | "beeindigd";

export interface BerekendeContractStatus {
  soort: ContractStatusSoort;
  /** Wat er in beeld staat: "Loopt", "Verlopen op 22-11-2026", "Verlopen", "Concept", "Beëindigd". */
  tekst: string;
  /** De vaste einddatum (YYYY-MM-DD) bij "Loopt" en "Verlopen op …"; anders null. */
  einddatum: string | null;
}

export interface ContractStatusInvoer {
  status: string;
  einddatum: string | null | undefined;
  einddatumType: string | null | undefined;
}

/** De vaste einddatum, als die er is. Zonder soort einde telt een ingevulde datum (zoals `eindeTekst`). */
function vasteEinddatum(c: ContractStatusInvoer): string | null {
  if (!c.einddatum) return null;
  return c.einddatumType === "vast" || !c.einddatumType ? c.einddatum : null;
}

export function berekenContractStatus(c: ContractStatusInvoer, vandaag: string = todayIso()): BerekendeContractStatus {
  if (c.status === "concept") return { soort: "concept", tekst: "Concept", einddatum: null };
  if (c.status === "beeindigd") return { soort: "beeindigd", tekst: "Beëindigd", einddatum: null };
  const eind = vasteEinddatum(c);
  if (eind && eind < vandaag) return { soort: "verlopen", tekst: `Verlopen op ${fmtDateShort(eind)}`, einddatum: eind };
  if (c.status === "verlopen") return { soort: "verlopen", tekst: "Verlopen", einddatum: null };
  return { soort: "loopt", tekst: "Loopt", einddatum: eind };
}

/**
 * De keuzes in het contractformulier: alleen wat een mens zet. De gewone keuze (opgeslagen als `actief`) heet
 * "Loopt (verlopen na de einddatum)", zodat het veld niet "Loopt" zegt terwijl de pagina "Verlopen op …" toont.
 */
export const CONTRACT_STATUS_KEUZES: Array<[string, string]> = [
  ["actief", "Loopt (verlopen na de einddatum)"],
  ["concept", "Concept"],
  ["beeindigd", "Beëindigd"],
];

/** Keuzes voor een contract met deze opgeslagen status; een oude, met de hand gezette `verlopen` blijft kiesbaar. */
export function contractStatusKeuzes(opgeslagen: string | null | undefined): Array<[string, string]> {
  return opgeslagen === "verlopen" ? [...CONTRACT_STATUS_KEUZES, ["verlopen", "Verlopen (met de hand gezet)"]] : CONTRACT_STATUS_KEUZES;
}
