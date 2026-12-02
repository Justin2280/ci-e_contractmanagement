import { addDays, parseISO } from "date-fns";
import { toIsoDate } from "@/lib/format";

/** Indeling van open acties naar urgentie. */
export type ActieGroep = "nu" | "binnenkort" | "wacht";

export const GROEP_LABELS: Record<ActieGroep, string> = {
  nu: "Nu doen",
  binnenkort: "Binnenkort",
  wacht: "Wacht op reactie",
};

export const GROEP_TOELICHTING: Record<ActieGroep, string> = {
  nu: "Over tijd of uiterlijk binnen 7 dagen.",
  binnenkort: "Open, later dan 7 dagen.",
  wacht: "Mail verstuurd; herinneren als er geen reactie komt.",
};

/**
 * Soorten die je met de hand kunt aanmaken (W5, D8). Weg uit de keuzelijst: urenbon opvragen (geschrapt),
 * extractie beoordelen en opzegtermijn nadert (worden nooit aangemaakt) en "overeenkomst opvragen" (heet in de UI
 * ook "Contract opvragen"; de databasewaarde blijft bestaan voor acties uit de Inbox).
 */
export const HANDMATIGE_SOORTEN = ["handmatig", "contract_opvragen", "verlenging_uitvragen", "indexatie_aanvragen"] as const;

/** Klanttevredenheid staat in een eigen blok, los van de gewone acties (besluit Justin, 2 december). */
export const TEVREDENHEID_SOORTEN = ["tevredenheid_medewerker", "tevredenheid_jaarlijks"] as const;

export function isTevredenheid(a: { soort: string }): boolean {
  return (TEVREDENHEID_SOORTEN as readonly string[]).includes(a.soort);
}

/** Splitst acties in gewone acties en tevredenheidsacties; de volgorde blijft binnen elk deel gelijk. */
export function splitsActies<T extends { soort: string }>(rows: T[]): { gewoon: T[]; tevredenheid: T[] } {
  const gewoon: T[] = [];
  const tevredenheid: T[] = [];
  for (const a of rows) (isTevredenheid(a) ? tevredenheid : gewoon).push(a);
  return { gewoon, tevredenheid };
}

/** Statussen die meetellen als "open actie" (tegel en menubadge); "verstuurd" wacht op reactie en telt niet. */
export const OPEN_STATUSSEN = ["open", "conceptmail_klaar"] as const;

/** Binnen zoveel dagen vervallen = "nu doen". */
export const NU_DAGEN = 7;

interface GroepActie {
  status: string;
  vervaldatum: string | null;
  opvolgenOp?: string | null;
}

/** Groep van een actie, of null als hij niet (meer) open is. */
export function groepVan(a: GroepActie, today: string): ActieGroep | null {
  if (a.status === "verstuurd") return "wacht";
  if (a.status !== "open" && a.status !== "conceptmail_klaar") return null;
  if (!a.vervaldatum) return "binnenkort";
  return a.vervaldatum <= toIsoDate(addDays(parseISO(today), NU_DAGEN)) ? "nu" : "binnenkort";
}

/** Verdeelt open acties over de groepen; binnen een groep op datum (bij "wacht": op te volgen eerst). */
export function groepeerActies<T extends GroepActie>(rows: T[], today: string): Record<ActieGroep, T[]> {
  const out: Record<ActieGroep, T[]> = { nu: [], binnenkort: [], wacht: [] };
  for (const a of rows) {
    const g = groepVan(a, today);
    if (g) out[g].push(a);
  }
  const op = (a: GroepActie) => a.vervaldatum ?? "9999-12-31";
  out.nu.sort((a, b) => op(a).localeCompare(op(b)));
  out.binnenkort.sort((a, b) => op(a).localeCompare(op(b)));
  const opvolgen = (a: GroepActie) => Boolean(a.opvolgenOp && a.opvolgenOp <= today);
  out.wacht.sort((a, b) => Number(opvolgen(b)) - Number(opvolgen(a)) || (a.opvolgenOp ?? "9999-12-31").localeCompare(b.opvolgenOp ?? "9999-12-31"));
  return out;
}
