/** Hulpfuncties voor het facturatiescherm: welke periode staat open, bladeren, en wat staat er nog open. */

interface PeriodeBasis {
  id: string;
  jaar: number;
  nummer: number;
  startdatum: string;
  einddatum: string;
  status: string;
}

const opDatum = <T extends PeriodeBasis>(a: T, b: T) => a.startdatum.localeCompare(b.startdatum);

/** De periode waarin vandaag valt; anders de laatst begonnen periode; anders de eerste. */
export function kiesHuidigePeriode<T extends PeriodeBasis>(periodes: T[], today: string): T | null {
  if (periodes.length === 0) return null;
  const gesorteerd = [...periodes].sort(opDatum);
  const lopend = gesorteerd.find((p) => p.startdatum <= today && p.einddatum >= today);
  if (lopend) return lopend;
  const begonnen = gesorteerd.filter((p) => p.startdatum <= today);
  return begonnen.at(-1) ?? gesorteerd[0];
}

/** Vorige en volgende periode in de tijd (over de jaargrens heen). */
export function buren<T extends PeriodeBasis>(periodes: T[], id: string): { vorige: T | null; volgende: T | null } {
  const gesorteerd = [...periodes].sort(opDatum);
  const i = gesorteerd.findIndex((p) => p.id === id);
  if (i < 0) return { vorige: null, volgende: null };
  return { vorige: gesorteerd[i - 1] ?? null, volgende: gesorteerd[i + 1] ?? null };
}

/**
 * Eerdere periodes (start vóór `voorStart`) waarin nog iemand niet gefactureerd is, nieuwste eerst.
 * Een afgeronde periode telt niet mee: wie hem afrondt, zegt daarmee dat hij klaar is.
 */
export function openInEerderePeriodes<T extends PeriodeBasis & { regels: Array<{ gefactureerd: boolean }> }>(
  periodes: T[],
  voorStart: string,
): Array<T & { open: number }> {
  return periodes
    .filter((p) => p.startdatum < voorStart && p.status !== "afgerond")
    .map((p) => ({ ...p, open: p.regels.filter((r) => !r.gefactureerd).length }))
    .filter((p) => p.open > 0)
    .sort((a, b) => b.startdatum.localeCompare(a.startdatum));
}
