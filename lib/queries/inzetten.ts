import { and, asc, desc, eq, ilike, inArray, or, sql, type Column, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { contactpersonen, contracten, inzetten, klanten, medewerkers, projecten, tarieven } from "@/lib/db/schema";
import { todayIso } from "@/lib/format";
import { contractOntbreektOp, faseOp, nietBeeindigdOp, oudeStatusNalopenSql } from "@/lib/inzetten/fase-sql";
import { beginregelDatum, controleerKopie, standUitHistorie, tariefAfwijkingen, zorgVoorBeginregel, type TariefAfwijking, type TariefControle } from "@/lib/inzetten/tarieven";

/**
 * Filters van de lijst Inzetten (A2). De status is uitgerekend: "actueel" (standaard) is alles wat niet beëindigd is
 * (gepland, loopt, einde verstreken); "nalopen" toont de inzetten die nog op een oude status staan.
 */
export const INZET_FILTERS = ["actueel", "loopt", "gepland", "einde_verstreken", "contract_ontbreekt", "beeindigd", "alle", "geen_inzet", "nalopen", "tarief"] as const;
export type InzetFilterStatus = (typeof INZET_FILTERS)[number];

export const INZET_FILTER_LABELS: Record<Exclude<InzetFilterStatus, "nalopen" | "tarief">, string> = {
  actueel: "Actueel",
  loopt: "Loopt",
  gepland: "Gepland",
  einde_verstreken: "Einde verstreken",
  contract_ontbreekt: "Contract ontbreekt",
  beeindigd: "Beëindigd",
  alle: "Alle",
  geen_inzet: "Geen inzet (per medewerker)",
};

/** Oude waarden van `?status=` (van voor A2) en waar ze nu heen gaan. */
const OUDE_FILTERS: Record<string, InzetFilterStatus> = {
  lopend: "actueel",
  actief: "loopt",
  verlengen: "nalopen",
  in_contact: "nalopen",
  contract_wachten: "contract_ontbreekt",
};

/** Leest `?status=`; onbekend of leeg wordt "actueel". `doorverwijzen` is gezet als de URL een oude waarde had. */
export function parseInzetFilter(waarde: string | string[] | undefined): { status: InzetFilterStatus; doorverwijzen: boolean } {
  if (typeof waarde !== "string" || !waarde) return { status: "actueel", doorverwijzen: false };
  if ((INZET_FILTERS as readonly string[]).includes(waarde)) return { status: waarde as InzetFilterStatus, doorverwijzen: false };
  if (OUDE_FILTERS[waarde]) return { status: OUDE_FILTERS[waarde], doorverwijzen: true };
  return { status: "actueel", doorverwijzen: true };
}

/**
 * Weergave van de lijst Inzetten (A3): "inzet" (standaard, één regel per inzet) of "medewerker" (per persoon, de
 * vroegere lijst Medewerkers). "Geen inzet" bestaat alleen per medewerker, "nalopen" alleen per inzet.
 */
export type Weergave = "inzet" | "medewerker";

export function parseWeergave(waarde: string | string[] | undefined, status: InzetFilterStatus): Weergave {
  if (status === "geen_inzet") return "medewerker";
  if (status === "nalopen" || status === "tarief") return "inzet";
  return waarde === "medewerker" ? "medewerker" : "inzet";
}

type ZoekParams = Record<string, string | string[] | undefined>;

/**
 * Waar `/inzetten` heen moet als de URL niet klopt: een oude statuswaarde, of een weergave die niet bij het filter
 * past (Geen inzet → per medewerker, nalopen → per inzet). Overige parameters blijven staan. null: niets te doen.
 */
export function inzettenDoorverwijzing(sp: ZoekParams): string | null {
  const { status, doorverwijzen } = parseInzetFilter(sp.status);
  const weergave = parseWeergave(sp.weergave, status);
  const gevraagd: Weergave = sp.weergave === "medewerker" ? "medewerker" : "inzet";
  if (!doorverwijzen && weergave === gevraagd) return null;
  const qs = new URLSearchParams();
  // Lege velden uit het filterformulier (q=&klant=) vallen weg.
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && v && k !== "status" && k !== "weergave") qs.set(k, v);
  if (weergave === "medewerker") qs.set("weergave", "medewerker");
  if (status !== "actueel") qs.set("status", status);
  return qs.size ? `/inzetten?${qs}` : "/inzetten";
}

/** `/medewerkers` bestaat niet meer als lijst: door naar Inzetten per medewerker, met behoud van de zoekterm. */
export function medewerkersDoorverwijzing(sp: ZoekParams): string {
  const qs = new URLSearchParams({ weergave: "medewerker" });
  if (typeof sp.q === "string" && sp.q) qs.set("q", sp.q);
  // De oude link "Toon ook uit dienst": alle inzetten, dus ook wie uit dienst is.
  if (sp.toon === "uit_dienst") qs.set("status", "alle");
  return `/inzetten?${qs}`;
}

export interface InzetFilter {
  status?: InzetFilterStatus;
  klantId?: string;
  medewerkerId?: string;
  q?: string;
  /** Peildatum voor de fase; standaard vandaag. */
  today?: string;
}

function statusConditie(status: InzetFilterStatus, today: string): SQL | null {
  switch (status) {
    case "alle":
      return null;
    case "actueel":
      return nietBeeindigdOp(today);
    case "contract_ontbreekt":
      return contractOntbreektOp(today);
    case "nalopen":
      return oudeStatusNalopenSql();
    case "tarief":
      // De lijst afwijkingen komt uit `listTariefAfwijkingen` (tarief tegen historie), niet uit een SQL-filter.
      return sql`false`;
    case "geen_inzet":
      // Filter op medewerkers (zie listInzettenPerMedewerker): als lijst van inzetten is die leeg.
      return sql`false`;
    default:
      return faseOp(status, today);
  }
}

/** Alleen letters en cijfers, in kleine letters: "Nieuw-Zuid" en "nieuw zuid" worden allebei "nieuwzuid". */
export const kaal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");

/**
 * Zoekterm over medewerker, klant, project, contractnummer (gekoppeld én als tekst) en contactpersoon,
 * ongevoelig voor hoofdletters, spaties en streepjes (B-099).
 */
function zoekConditie(q: string): SQL {
  return zoekInKolommen(q, [medewerkers.naam, klanten.naam, projecten.naam, inzetten.contractnummerTekst, contracten.nummer, contactpersonen.naam]);
}

/** Dezelfde zoekregel op een eigen set kolommen (bv. alleen de naam van de medewerker). */
export function zoekInKolommen(q: string, kolommen: Column[]): SQL {
  const term = kaal(q);
  if (!term) return or(...kolommen.map((k) => ilike(k, `%${q}%`)))!;
  return or(...kolommen.map((k) => sql`regexp_replace(translate(lower(coalesce(${k}, '')), 'áàäâãéèëêíìïîóòöôõúùüûçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '', 'g') like ${`%${term}%`}`))!;
}

export async function listInzetten(filter: InzetFilter = {}) {
  const conds: SQL[] = [];
  const statusCond = statusConditie(filter.status ?? "actueel", filter.today ?? todayIso());
  if (statusCond) conds.push(statusCond);
  if (filter.klantId) conds.push(eq(inzetten.klantId, filter.klantId));
  if (filter.medewerkerId) conds.push(eq(inzetten.medewerkerId, filter.medewerkerId));
  if (filter.q) conds.push(zoekConditie(filter.q));

  const rows = await db
    .select({ id: inzetten.id })
    .from(inzetten)
    .leftJoin(medewerkers, eq(inzetten.medewerkerId, medewerkers.id))
    .leftJoin(klanten, eq(inzetten.klantId, klanten.id))
    .leftJoin(projecten, eq(inzetten.projectId, projecten.id))
    .leftJoin(contracten, eq(inzetten.contractId, contracten.id))
    .leftJoin(contactpersonen, eq(inzetten.contactpersoonId, contactpersonen.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(medewerkers.naam), desc(inzetten.startdatum));

  if (rows.length === 0) return [];
  return db.query.inzetten.findMany({
    where: inArray(
      inzetten.id,
      rows.map((r) => r.id),
    ),
    with: { medewerker: true, klant: true, project: true, contract: true, actiehouder: true, contactpersoon: true },
    orderBy: [asc(inzetten.startdatum)],
  });
}

export type InzetMetRelaties = Awaited<ReturnType<typeof listInzetten>>[number];

export async function getInzet(id: string) {
  return db.query.inzetten.findFirst({
    where: eq(inzetten.id, id),
    with: {
      medewerker: true,
      klant: { with: { contactpersonen: true } },
      project: true,
      contract: { with: { parent: true } },
      actiehouder: true,
      contactpersoon: true,
      tarieven: { orderBy: (t, { desc }) => [desc(t.geldigVanaf)] },
      periodes: { orderBy: (r, { asc }) => [asc(r.volgnr)], with: { user: { columns: { naam: true, email: true } } } },
      acties: { orderBy: (a, { desc }) => [desc(a.createdAt)] },
    },
  });
}

/** Aantal inzetten dat nog op een oude status ("In contact", "Verlengen") staat en moet worden nagelopen. */
export async function aantalNaTeLopen(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(inzetten).where(oudeStatusNalopenSql());
  return r?.n ?? 0;
}

export interface TariefRegel {
  id: string;
  bedrag: string;
  geldigVanaf: string;
  reden: string;
  bron: string | null;
  /** geldt: het tarief van nu (of het begintarief van een inzet die nog moet starten); gepland: gaat later in; eerder: oudere regel. */
  stand: "geldt" | "gepland" | "eerder";
}

/**
 * Het tarief van één inzet voor de inzetpagina (B1): de historie met de regel die nu geldt en de geplande regels, en
 * of het tarief op de inzet klopt met de historie. Een inzet met een tarief maar nog zonder historie krijgt hier zijn
 * beginregel (B-100); dat verandert het tarief niet. Een afwijking blijft staan (en wordt getoond).
 */
export async function tariefOverzicht(inzetId: string, today = todayIso()) {
  let inzet = await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { id: true, tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  if (!inzet) return null;
  let rows = await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId) });
  if (beginregelDatum(inzet, rows, today)) {
    if (await db.transaction((tx) => zorgVoorBeginregel(tx, inzetId, today))) {
      rows = await db.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId) });
      inzet = (await db.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { id: true, tarief: true, tariefGeldigVanaf: true, startdatum: true } }))!;
    }
  }
  const controle: TariefControle = controleerKopie(inzet, rows, today);
  // Start de inzet nog (geen tarief dat vandaag geldt), dan is het eerste tarief het begintarief, niet een wijziging.
  const h = standUitHistorie(rows, inzet.startdatum, today);
  const stand = h.stand ?? h.eerste;
  const regels: TariefRegel[] = [...rows]
    .sort((a, b) => a.geldigVanaf.localeCompare(b.geldigVanaf) || a.createdAt.getTime() - b.createdAt.getTime())
    .map((r) => ({
      id: r.id,
      bedrag: Number(r.bedrag).toFixed(2),
      geldigVanaf: r.geldigVanaf,
      reden: r.reden,
      bron: r.bron,
      stand: r.id === stand?.id ? "geldt" : r.geldigVanaf > today && !(r.reden === "initieel" && !inzet.startdatum) ? "gepland" : "eerder",
    }));
  const afwijking = controle.soort === "afwijking" ? ((await tariefAfwijkingen(today, db, { inzetIds: [inzetId] }))[0] ?? null) : null;
  return {
    kopie: { bedrag: inzet.tarief === null ? null : Number(inzet.tarief).toFixed(2), geldigVanaf: inzet.tariefGeldigVanaf },
    startdatum: inzet.startdatum,
    regels,
    controle,
    afwijking,
  };
}

export type TariefOverzicht = NonNullable<Awaited<ReturnType<typeof tariefOverzicht>>>;

/** De lijst afwijkingen (tarief op de inzet klopt niet met de historie), met naam van medewerker en klant. */
export async function listTariefAfwijkingen(today = todayIso()): Promise<Array<TariefAfwijking & { medewerker: string; klant: string | null; beeindigd: boolean }>> {
  const lijst = await tariefAfwijkingen(today, db);
  if (!lijst.length) return [];
  const namen = await db.query.inzetten.findMany({
    where: inArray(
      inzetten.id,
      lijst.map((a) => a.inzetId),
    ),
    columns: { id: true, status: true },
    with: { medewerker: { columns: { naam: true } }, klant: { columns: { naam: true } } },
  });
  const per = new Map(namen.map((n) => [n.id, n]));
  return lijst
    .map((a) => ({ ...a, medewerker: per.get(a.inzetId)?.medewerker.naam ?? "?", klant: per.get(a.inzetId)?.klant?.naam ?? null, beeindigd: per.get(a.inzetId)?.status === "beeindigd" }))
    .sort((a, b) => Number(a.beeindigd) - Number(b.beeindigd) || a.medewerker.localeCompare(b.medewerker));
}

/** Aantal inzetten waarvan het tarief niet klopt met de historie (melding op de pagina Inzetten). */
export async function aantalTariefAfwijkingen(today = todayIso()): Promise<number> {
  return (await tariefAfwijkingen(today, db)).length;
}
