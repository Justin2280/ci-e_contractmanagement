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

/** Een regel uit een tarieventabel zoals het document hem geeft. */
interface Tabelregel {
  functie: string | null;
  bedrag: number;
  bedragInclToeslag?: number | null;
  toeslagToelichting?: string | null;
  geldigVanaf?: string | null;
}

/**
 * "Modelleur incl. hard- en software", "Constructeur (incl. ICT)", "Modelleur excl. ICT-toeslag": de toevoeging over
 * de toeslag. Niet "Specialist met ICT-ervaring": dat is een andere functie.
 */
const TOESLAG_IN_NAAM = /[\s,;:(\-–]*\b(?:incl|inc|inclusief|excl|exclusief|zonder|met)\b\.?\s*(?:ict|hardware|hard-?\s*(?:en|&)\s*software)(?:[\s-]*(?:toeslag|opslag|kosten))?\s*\)?\s*$/i;

/**
 * Een tarieventabel met een kolom "incl. ICT" komt soms terug als twee regels per functie (kaal en inclusief) in plaats
 * van één regel met twee bedragen. Dan is het voorstel per inzet het kale tarief, en staat elke functie dubbel in de
 * contracttarieven. Deze functie maakt er weer één regel per functie van: het laagste bedrag is het kale tarief, het
 * hoogste het tarief inclusief toeslag.
 *
 * Alleen als het zeker een toeslag is: per functie en ingangsdatum precies twee regels met overal precies hetzelfde
 * verschil, en óf bij elk paar een naam die de toeslag noemt ("incl. ICT", "incl. hard- en software"), óf minstens
 * drie paren met een verschil van hoogstens een tiende van het tarief. Twee functies met elk twee niveaus en toevallig
 * hetzelfde verschil zijn dus geen toeslag. Bij twijfel (drie regels, ongelijke verschillen, de tabel noemt de toeslag
 * al) blijft de tabel zoals hij is; de beoordelaar kan het tarief inclusief toeslag dan zelf invullen.
 */
export function voegToeslagregelsSamen<T extends Tabelregel>(rijen: T[]): T[] {
  if (rijen.some((r) => r.bedragInclToeslag != null)) return rijen;
  const basisnaam = (r: T) => (r.functie ?? "").replace(TOESLAG_IN_NAAM, "").trim();
  const sleutel = (r: T) => `${basisnaam(r).toLowerCase().replace(/\s+/g, " ")}|${r.geldigVanaf ?? ""}`;
  const groepen = new Map<string, T[]>();
  for (const r of rijen) groepen.set(sleutel(r), [...(groepen.get(sleutel(r)) ?? []), r]);
  const paren = [...groepen.values()].filter((g) => g.length === 2);
  if (!paren.length || [...groepen.values()].some((g) => g.length > 2)) return rijen;
  const verschil = (g: T[]) => cent(Math.abs(g[0].bedrag - g[1].bedrag));
  const verschillen = new Set(paren.map(verschil));
  const kaalVan = (g: T[]) => (g[0].bedrag <= g[1].bedrag ? g[0] : g[1]);
  // Een toeslag is een klein deel van het tarief; een groter verschil is iets anders (bv. junior en senior).
  const aannemelijk = paren.every((g) => verschil(g) > 0 && verschil(g) < kaalVan(g).bedrag * 0.25);
  const naamNoemtToeslag = paren.every((g) => g.some((r) => TOESLAG_IN_NAAM.test(r.functie ?? "")));
  const klein = paren.every((g) => verschil(g) <= kaalVan(g).bedrag * 0.1);
  if (!aannemelijk || verschillen.size !== 1 || !(naamNoemtToeslag || (paren.length >= 3 && klein))) return rijen;

  const gehad = new Set<string>();
  const uit: T[] = [];
  for (const r of rijen) {
    const g = groepen.get(sleutel(r))!;
    if (g.length !== 2) {
      uit.push(r);
      continue;
    }
    if (gehad.has(sleutel(r))) continue;
    gehad.add(sleutel(r));
    const kaal = kaalVan(g);
    const incl = g[0] === kaal ? g[1] : g[0];
    uit.push({ ...kaal, functie: basisnaam(kaal) || kaal.functie, bedragInclToeslag: incl.bedrag, toeslagToelichting: "ICT" });
  }
  return uit;
}
