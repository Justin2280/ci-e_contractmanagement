/**
 * Toeslag bovenop het uurtarief (in de praktijk: de ICT-toeslag van Van Hattum en Blankevoort), zonder database: ook
 * bruikbaar in het beoordelingsscherm.
 *
 * Uitgangspunt: een inzet heeft één tarief, en dat is het tarief **inclusief** toeslag. Alleen als bij de inzet is
 * vastgelegd dat de toeslag niet geldt (geen apparatuur van CI-Engineers), is het tarief het kale tarief.
 */

/** Een tarief uit een tarieventabel: kaal, en inclusief toeslag als het contract die apart noemt. */
export interface TabelTarief {
  bedrag: number;
  bedragInclToeslag?: number | null;
}

export interface ToeslagVanInzet {
  /** De toeslag geldt niet voor deze inzet. */
  zonderToeslag: boolean;
  /** De opslag die nu op de inzet staat ("Waarvan opslag"), als die bekend is. */
  opslag: number | null;
}

const cent = (n: number) => Math.round(n * 100) / 100;

/** De toeslag die een tabeltarief noemt (inclusief min kaal), of 0. Zonder kaal tarief is er geen toeslag te bepalen. */
export function toeslagUitTabel(t: TabelTarief): number {
  return t.bedrag > 0 && t.bedragInclToeslag != null && t.bedragInclToeslag > t.bedrag ? cent(t.bedragInclToeslag - t.bedrag) : 0;
}

/**
 * Het tarief dat een tabeltarief voor deze inzet betekent:
 * - de toeslag geldt niet voor de inzet: het kale tarief;
 * - de tabel noemt een tarief inclusief toeslag: dat tarief;
 * - de tabel noemt geen toeslag maar op de inzet staat een opslag: kaal tarief + die opslag (de standaard is dat de
 *   toeslag erbij komt, tenzij anders vermeld);
 * - anders het kale tarief.
 */
export function tariefVoorInzet(t: TabelTarief, inzet: ToeslagVanInzet): { bedrag: number; toeslag: number; bron: "tabel" | "inzet" | "geen" } {
  if (inzet.zonderToeslag) return { bedrag: cent(t.bedrag), toeslag: 0, bron: "geen" };
  const uitTabel = toeslagUitTabel(t);
  if (uitTabel > 0) return { bedrag: cent(t.bedrag + uitTabel), toeslag: uitTabel, bron: "tabel" };
  if (inzet.opslag && inzet.opslag > 0) return { bedrag: cent(t.bedrag + inzet.opslag), toeslag: cent(inzet.opslag), bron: "inzet" };
  return { bedrag: cent(t.bedrag), toeslag: 0, bron: "geen" };
}

/** Naam van de toeslag voor in een zin: "ICT-toeslag", of "toeslag" als niet bekend is waarvoor. */
export function toeslagNaam(toelichting: string | null | undefined): string {
  const t = (toelichting ?? "").trim().replace(/[-\s]*(toeslag|opslag)$/i, "");
  return t ? `${t}-toeslag` : "toeslag";
}

/**
 * De toeslag van een inzet, om tussen "met" en "zonder" te wisselen: wat op de inzet staat, anders wat de tarieventabel
 * van het contract noemt (op functie; noemen alle regels dezelfde toeslag, dan die). Null = niet te bepalen.
 */
export function toeslagBedrag(
  inzet: { opslag: number | null; functie: string | null },
  tabel: Array<TabelTarief & { functie: string | null }>,
  zelfdeFunctie: (a: string, b: string) => boolean,
): number | null {
  if (inzet.opslag && inzet.opslag > 0) return cent(inzet.opslag);
  const metToeslag = tabel.filter((t) => toeslagUitTabel(t) > 0);
  if (!metToeslag.length) return null;
  const opFunctie = inzet.functie ? metToeslag.find((t) => t.functie && zelfdeFunctie(t.functie, inzet.functie!)) : undefined;
  if (opFunctie) return toeslagUitTabel(opFunctie);
  const bedragen = [...new Set(metToeslag.map(toeslagUitTabel))];
  return bedragen.length === 1 ? bedragen[0] : null;
}
