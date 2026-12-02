import { fmtDateShort } from "@/lib/format";

/**
 * De status van een inzet zoals de gebruiker hem ziet, uitgerekend uit wat er al staat (vereenvoudiging A2).
 *
 * Van de opgeslagen status (`inzetten.status`) heeft alleen `beeindigd` nog betekenis: er is een besluit
 * vastgelegd (via "Einde of verlenging vastleggen" of uit dienst melden). De oude waarden `verlengen`,
 * `in_contact` en `contract_wachten` blijven geldig in de database maar zeggen niets meer; de fase volgt uit
 * de datums. Geen database-aanroepen hier; de SQL-tegenhanger staat in `fase-sql.ts`.
 */

export const INZET_FASEN = ["loopt", "gepland", "einde_verstreken", "beeindigd"] as const;
export type InzetFase = (typeof INZET_FASEN)[number];

export const FASE_LABELS: Record<InzetFase, string> = {
  gepland: "Gepland",
  loopt: "Loopt",
  einde_verstreken: "Einde verstreken",
  beeindigd: "Beëindigd",
};

export interface FaseGegevens {
  status: string;
  startdatum: string | null;
  startdatumVoorlopig?: boolean | null;
  einddatum: string | null;
  einddatumType: string;
}

/** Is er een besluit over het einde vastgelegd (opgeslagen status `beeindigd`)? */
export function heeftEindbesluit(status: string): boolean {
  return status === "beeindigd";
}

/**
 * - Beëindigd: besluit vastgelegd en de einddatum is leeg of niet in de toekomst; ook een besluit vóór de start
 *   (bv. uit dienst gemeld voordat de inzet begon: die gaat niet door).
 * - Gepland: de startdatum ligt in de toekomst.
 * - Einde verstreken: soort einde "vast", einddatum voorbij en nog geen besluit.
 * - Loopt: al het andere (ook een besluit met een einddatum in de toekomst: loopt tot die datum).
 * Grenzen: start vandaag en einddatum vandaag tellen als lopend.
 */
export function inzetFase(i: FaseGegevens, today: string): InzetFase {
  const besluit = heeftEindbesluit(i.status);
  const nogNietGestart = Boolean(i.startdatum && i.startdatum > today);
  if (besluit && (!i.einddatum || i.einddatum <= today || nogNietGestart)) return "beeindigd";
  if (nogNietGestart) return "gepland";
  if (!besluit && i.einddatumType === "vast" && i.einddatum && i.einddatum < today) return "einde_verstreken";
  return "loopt";
}

/** Alles behalve Beëindigd: gepland, loopt of einde verstreken (het standaardbeeld "Actueel"). */
export function isActueel(i: FaseGegevens, today: string): boolean {
  return inzetFase(i, today) !== "beeindigd";
}

/** Label "Contract ontbreekt": geen contract gekoppeld en de inzet is niet beëindigd. */
export function contractOntbreekt(i: FaseGegevens & { contractId: string | null }, today: string): boolean {
  return !i.contractId && isActueel(i, today);
}

const EINDE_ZONDER_DATUM: Record<string, string> = {
  einde_opdracht: "tot einde opdracht",
  onbepaald: "voor onbepaalde tijd",
  ntb: "einde nog niet bekend",
};

/**
 * Korte toevoeging onder de fase in lijsten ("start 04-01-2027, nog niet definitief", "loopt tot … (einde vastgelegd)");
 * null als er niets te zeggen is. Een verstreken einde staat al rood in de kolom Einde.
 */
export function faseDetail(i: FaseGegevens, today: string): string | null {
  const fase = inzetFase(i, today);
  if (fase === "gepland") return `start ${fmtDateShort(i.startdatum)}${i.startdatumVoorlopig ? ", nog niet definitief" : ""}`;
  if (fase === "loopt" && heeftEindbesluit(i.status)) return `loopt tot ${fmtDateShort(i.einddatum)} (einde vastgelegd)`;
  return null;
}

/** Eén regel uitleg waar de fase uit volgt (bovenaan de inzetpagina). */
export function faseUitleg(i: FaseGegevens, today: string): string {
  const fase = inzetFase(i, today);
  const start = i.startdatum ? fmtDateShort(i.startdatum) : null;
  const eind = i.einddatum ? fmtDateShort(i.einddatum) : null;
  switch (fase) {
    case "gepland":
      return `De startdatum ${start} ligt in de toekomst${i.startdatumVoorlopig ? " (nog niet definitief)" : ""}.`;
    case "einde_verstreken":
      return `De einddatum ${eind} is voorbij en er is nog niet vastgelegd of de inzet stopt of wordt verlengd.`;
    case "beeindigd":
      if (i.startdatum && i.startdatum > today) return `Beëindigd vastgelegd vóór de start (${start}): de inzet gaat niet door.`;
      return eind ? `Het einde is vastgelegd per ${eind}.` : "Het einde is vastgelegd.";
    case "loopt": {
      if (heeftEindbesluit(i.status)) return `Loopt nog tot ${eind}: het einde is al vastgelegd.`;
      const sinds = start ? `Gestart op ${start}` : "Geen startdatum bekend";
      const tot = i.einddatumType === "vast" && eind ? `einddatum ${eind}` : (EINDE_ZONDER_DATUM[i.einddatumType] ?? "einde nog niet bekend");
      return `${sinds}, ${tot}.`;
    }
  }
}

/** Oude statussen die niet meer bestaan en die de gebruiker na moet lopen (zolang ze niet beëindigd zijn). */
export const OUDE_STATUSSEN = ["in_contact", "verlengen"] as const;
const OUDE_STATUS_LABELS: Record<(typeof OUDE_STATUSSEN)[number], string> = { in_contact: "In contact", verlengen: "Verlengen" };

/** Label van de oude status als de inzet daarom moet worden nagelopen, anders null. */
export function oudeStatusNalopen(status: string): string | null {
  return (OUDE_STATUS_LABELS as Record<string, string>)[status] ?? null;
}
