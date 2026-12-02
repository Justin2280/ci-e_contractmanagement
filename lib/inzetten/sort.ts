import { normalizePersonName } from "@/lib/normalize";
import { todayIso } from "@/lib/format";
import { inzetFase, type InzetFase } from "./fase";

/** Kolommen van het inzettenoverzicht waarop gesorteerd kan worden. */
export const SORT_KOLOMMEN = ["medewerker", "klant", "project", "contract", "tarief", "start", "einde", "status", "contactpersoon", "actiehouder"] as const;
export type SortKolom = (typeof SORT_KOLOMMEN)[number];
export type SortRichting = "asc" | "desc";

/** Zonder keuze: op startdatum, oudste eerst (zoals het overzicht altijd was). */
export const STANDAARD_SORT: { kolom: SortKolom; dir: SortRichting } = { kolom: "start", dir: "asc" };

/** Per medewerker (A3) is de standaard: op achternaam. */
export const STANDAARD_SORT_PER_MEDEWERKER: { kolom: SortKolom; dir: SortRichting } = { kolom: "medewerker", dir: "asc" };

/** Leest `?sort=…&dir=…` uit de URL; onbekende waarden vallen terug op de standaard. */
export function parseSort(
  sp: { sort?: string | string[]; dir?: string | string[] },
  standaard: { kolom: SortKolom; dir: SortRichting } = STANDAARD_SORT,
): { kolom: SortKolom; dir: SortRichting } {
  const gekozen = typeof sp.sort === "string" && (SORT_KOLOMMEN as readonly string[]).includes(sp.sort);
  const kolom = gekozen ? (sp.sort as SortKolom) : standaard.kolom;
  const dir: SortRichting = sp.dir === "desc" ? "desc" : sp.dir === "asc" ? "asc" : gekozen ? "asc" : standaard.dir;
  return { kolom, dir };
}

export interface SorteerbareInzet {
  id: string;
  medewerker: { naam: string };
  klant: { naam: string } | null;
  project: { naam: string } | null;
  contract: { nummer: string } | null;
  contractnummerTekst: string | null;
  tarief: string | number | null;
  startdatum: string | null;
  einddatum: string | null;
  einddatumType: string;
  status: string;
  contactpersoon: { naam: string } | null;
  actiehouder: { naam: string | null } | null;
}

/** Sorteren op status = op de uitgerekende fase (A2); wat aandacht vraagt bovenaan. */
const FASE_VOLGORDE: InzetFase[] = ["einde_verstreken", "loopt", "gepland", "beeindigd"];
const collator = new Intl.Collator("nl", { numeric: true, sensitivity: "base" });

/** Achternaam als sleutel ("Paul van Apeldoorn" en "Epker, A. (Andre)" sorteren op Apeldoorn en Epker). */
export function achternaamSleutel(naam: string): string {
  return normalizePersonName(naam) || naam.toLowerCase();
}

type Waarde = string | number | null;

function waarde(i: SorteerbareInzet, kolom: SortKolom, today: string): Waarde {
  switch (kolom) {
    case "medewerker":
      return achternaamSleutel(i.medewerker.naam);
    case "klant":
      return i.klant?.naam ?? null;
    case "project":
      return i.project?.naam ?? null;
    case "contract":
      return i.contract?.nummer ?? i.contractnummerTekst ?? null;
    case "tarief": {
      if (i.tarief === null || i.tarief === undefined || i.tarief === "") return null;
      const n = Number(i.tarief);
      return Number.isFinite(n) ? n : null;
    }
    case "start":
      return i.startdatum;
    case "einde":
      // Een vaste einddatum sorteert op datum; "n.t.b.", "onbepaald" en "tot einde opdracht" liggen na elke datum.
      return i.einddatumType === "vast" ? i.einddatum : "9999-12-31";
    case "status":
      return FASE_VOLGORDE.indexOf(inzetFase(i, today));
    case "contactpersoon":
      return i.contactpersoon?.naam ?? null;
    case "actiehouder":
      return i.actiehouder?.naam ?? null;
  }
}

function vergelijk(a: Waarde, b: Waarde): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * Sorteert inzetten op een kolom. Lege waarden staan altijd onderaan, ook bij aflopend; bij gelijke waarden
 * bepalen achternaam en startdatum de volgorde, zodat de lijst stabiel blijft.
 */
export function sorteerInzetten<T extends SorteerbareInzet>(rows: T[], kolom: SortKolom, dir: SortRichting, today: string = todayIso()): T[] {
  const factor = dir === "desc" ? -1 : 1;
  return [...rows].sort((x, y) => {
    const a = waarde(x, kolom, today);
    const b = waarde(y, kolom, today);
    if (a === null && b !== null) return 1;
    if (b === null && a !== null) return -1;
    if (a !== null && b !== null) {
      const c = vergelijk(a, b);
      if (c !== 0) return c * factor;
    }
    return (
      collator.compare(achternaamSleutel(x.medewerker.naam), achternaamSleutel(y.medewerker.naam)) ||
      collator.compare(x.startdatum ?? "9999", y.startdatum ?? "9999") ||
      x.id.localeCompare(y.id)
    );
  });
}

/** Een medewerker met zijn inzetten, zoals in Inzetten per medewerker. */
export interface SorteerbareMedewerkerRegel<T extends SorteerbareInzet> {
  medewerker: { naam: string };
  inzetten: T[];
}

/**
 * Sorteert Inzetten per medewerker (A3). Op "medewerker": op achternaam (ook wie geen inzet heeft). Op een andere
 * kolom: de inzetten van elke medewerker op die kolom en de medewerkers in de volgorde van hun eerste inzet;
 * medewerkers zonder inzet staan dan onderaan, op achternaam.
 */
export function sorteerPerMedewerker<T extends SorteerbareInzet, R extends SorteerbareMedewerkerRegel<T>>(regels: R[], kolom: SortKolom, dir: SortRichting, today: string = todayIso()): R[] {
  const opNaam = (a: R, b: R) => collator.compare(achternaamSleutel(a.medewerker.naam), achternaamSleutel(b.medewerker.naam)) || collator.compare(a.medewerker.naam, b.medewerker.naam);
  const binnen = regels.map((r) => ({ ...r, inzetten: sorteerInzetten(r.inzetten, kolom === "medewerker" ? STANDAARD_SORT.kolom : kolom, kolom === "medewerker" ? STANDAARD_SORT.dir : dir, today) }));
  if (kolom === "medewerker") return binnen.sort((a, b) => opNaam(a, b) * (dir === "desc" ? -1 : 1));
  const met = binnen.filter((r) => r.inzetten.length);
  const zonder = binnen.filter((r) => !r.inzetten.length).sort(opNaam);
  // Volgorde van de eerste inzet: sorteer alle eerste inzetten met dezelfde regel als de lijst per inzet.
  const eerste = sorteerInzetten(met.map((r) => r.inzetten[0]), kolom, dir, today);
  const plek = new Map(eerste.map((i, n) => [i.id, n]));
  return [...met.sort((a, b) => plek.get(a.inzetten[0].id)! - plek.get(b.inzetten[0].id)!), ...zonder];
}
