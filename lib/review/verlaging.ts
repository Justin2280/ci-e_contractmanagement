import { fmtDateShort, fmtMoney } from "@/lib/format";
import { TariefVerlagingFout } from "@/lib/inzetten/tarieven";

/** Bij welke regel van het voorstel de verlaging hoort, zodat het scherm daar het vinkje kan tonen. */
export type VerlagingBij = { soort: "persoon"; index: number } | { soort: "inzetTarief"; inzetId: string };

/**
 * Een tarief zou omlaag gaan zonder het uitdrukkelijke akkoord van de beoordelaar (B-113). De server weigert dat op elke
 * route; het scherm krijgt mee bij welke regel, zodat de beoordelaar het daar kan bevestigen en opnieuw kan goedkeuren.
 */
export class VerlagingNietBevestigd extends Error {
  constructor(
    message: string,
    readonly bij: VerlagingBij,
  ) {
    super(message);
    this.name = "VerlagingNietBevestigd";
  }
}

export function verlagingTekst(naam: string, van: string, naar: string, per?: string | null): string {
  return `Het tarief van ${naam} gaat omlaag van ${fmtMoney(van)} naar ${fmtMoney(naar)}${per ? ` per ${fmtDateShort(per)}` : ""}. Dat gebeurt alleen als je het uitdrukkelijk bevestigt: vink de verlaging aan en keur opnieuw goed.`;
}

/** Voert `fn` uit en zet een weigering van `legTariefVast` om naar een weigering bij deze regel van het voorstel. */
export async function metVerlagingBij<T>(naam: string, bij: VerlagingBij, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof TariefVerlagingFout) throw new VerlagingNietBevestigd(verlagingTekst(naam, err.van, err.naar, err.per), bij);
    throw err;
  }
}
