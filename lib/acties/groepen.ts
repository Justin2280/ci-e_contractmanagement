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

const RANG: Record<ActieGroep, number> = { nu: 0, binnenkort: 1, wacht: 2 };

interface KaartActie extends GroepActie {
  id: string;
  soort: string;
  inzetId: string | null;
  contractId: string | null;
  klantId: string | null;
}

/** Eén kaart op de Acties-pagina: alle open acties over dezelfde inzet (of hetzelfde contract / dezelfde klant). */
export interface ActieKaart<T> {
  sleutel: string;
  groep: ActieGroep;
  acties: T[];
}

/** Waar een actie over gaat: de inzet, anders het contract, anders de klant; anders staat hij alleen. */
export function onderwerpSleutel(a: KaartActie): string {
  if (a.inzetId) return `inzet:${a.inzetId}`;
  if (a.contractId) return `contract:${a.contractId}`;
  if (a.klantId) return `klant:${a.klantId}`;
  return `actie:${a.id}`;
}

/**
 * Groepeert open acties per inzet (3D-M3). Een kaart staat in de urgentiegroep van zijn dringendste actie;
 * binnen de kaart staan de acties op urgentie en datum. De kwartaalcontroles ("Einddatum controleren") komen
 * niet in de kaarten maar in één afvinklijst, die in de groep van zijn dringendste regel hoort.
 */
export function kaartenPerOnderwerp<T extends KaartActie>(
  rows: T[],
  today: string,
): { kaarten: Record<ActieGroep, ActieKaart<T>[]>; kwartaalcontrole: T[]; kwartaalGroep: ActieGroep | null } {
  const op = (a: GroepActie) => a.vervaldatum ?? "9999-12-31";
  const perSleutel = new Map<string, Array<{ a: T; g: ActieGroep }>>();
  const kwartaal: Array<{ a: T; g: ActieGroep }> = [];
  for (const a of rows) {
    const g = groepVan(a, today);
    if (!g) continue;
    if (a.soort === "einddatum_controleren") {
      kwartaal.push({ a, g });
      continue;
    }
    const k = onderwerpSleutel(a);
    const lijst = perSleutel.get(k) ?? [];
    lijst.push({ a, g });
    perSleutel.set(k, lijst);
  }
  const kaarten: Record<ActieGroep, Array<{ kaart: ActieKaart<T>; op: string }>> = { nu: [], binnenkort: [], wacht: [] };
  for (const [sleutel, lijst] of perSleutel) {
    lijst.sort((x, y) => RANG[x.g] - RANG[y.g] || op(x.a).localeCompare(op(y.a)));
    const groep = lijst[0].g;
    kaarten[groep].push({ kaart: { sleutel, groep, acties: lijst.map((x) => x.a) }, op: op(lijst[0].a) });
  }
  const sorteer = (l: Array<{ kaart: ActieKaart<T>; op: string }>) => l.sort((x, y) => x.op.localeCompare(y.op)).map((x) => x.kaart);
  kwartaal.sort((x, y) => op(x.a).localeCompare(op(y.a)));
  const kwartaalGroep = kwartaal.length ? kwartaal.reduce<ActieGroep>((best, x) => (RANG[x.g] < RANG[best] ? x.g : best), "wacht") : null;
  return {
    kaarten: { nu: sorteer(kaarten.nu), binnenkort: sorteer(kaarten.binnenkort), wacht: sorteer(kaarten.wacht) },
    kwartaalcontrole: kwartaal.map((x) => x.a),
    kwartaalGroep,
  };
}
