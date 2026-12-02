import { and, asc, desc, eq, ilike, inArray, or, sql, type Column, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { contactpersonen, contracten, inzetten, klanten, medewerkers, projecten } from "@/lib/db/schema";
import { todayIso } from "@/lib/format";
import { contractOntbreektOp, faseOp, nietBeeindigdOp, oudeStatusNalopenSql } from "@/lib/inzetten/fase-sql";

/**
 * Filters van de lijst Inzetten (A2). De status is uitgerekend: "actueel" (standaard) is alles wat niet beëindigd is
 * (gepland, loopt, einde verstreken); "nalopen" toont de inzetten die nog op een oude status staan.
 */
export const INZET_FILTERS = ["actueel", "loopt", "gepland", "einde_verstreken", "contract_ontbreekt", "beeindigd", "alle", "geen_inzet", "nalopen"] as const;
export type InzetFilterStatus = (typeof INZET_FILTERS)[number];

export const INZET_FILTER_LABELS: Record<Exclude<InzetFilterStatus, "nalopen">, string> = {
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
  if (status === "nalopen") return "inzet";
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
      acties: { orderBy: (a, { desc }) => [desc(a.createdAt)] },
    },
  });
}

/** Aantal inzetten dat nog op een oude status ("In contact", "Verlengen") staat en moet worden nagelopen. */
export async function aantalNaTeLopen(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(inzetten).where(oudeStatusNalopenSql());
  return r?.n ?? 0;
}
