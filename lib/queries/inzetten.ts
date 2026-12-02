import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { contactpersonen, contracten, inzetten, klanten, medewerkers, projecten, type inzetStatus } from "@/lib/db/schema";

export type InzetStatusValue = (typeof inzetStatus.enumValues)[number];

export interface InzetFilter {
  status?: InzetStatusValue | "alle" | "lopend";
  klantId?: string;
  medewerkerId?: string;
  q?: string;
}

export const LOPENDE_STATUSSEN: InzetStatusValue[] = ["actief", "verlengen", "in_contact", "contract_wachten"];

/** Alleen letters en cijfers, in kleine letters: "Nieuw-Zuid" en "nieuw zuid" worden allebei "nieuwzuid". */
export const kaal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");

/**
 * Zoekterm over medewerker, klant, project, contractnummer (gekoppeld én als tekst) en contactpersoon,
 * ongevoelig voor hoofdletters, spaties en streepjes (B-099).
 */
function zoekConditie(q: string): SQL {
  const kolommen = [medewerkers.naam, klanten.naam, projecten.naam, inzetten.contractnummerTekst, contracten.nummer, contactpersonen.naam];
  const term = kaal(q);
  if (!term) return or(...kolommen.map((k) => ilike(k, `%${q}%`)))!;
  return or(...kolommen.map((k) => sql`regexp_replace(translate(lower(coalesce(${k}, '')), 'áàäâãéèëêíìïîóòöôõúùüûçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '', 'g') like ${`%${term}%`}`))!;
}

export async function listInzetten(filter: InzetFilter = {}) {
  const conds: SQL[] = [];
  const status = filter.status ?? "lopend";
  if (status === "lopend") conds.push(inArray(inzetten.status, LOPENDE_STATUSSEN));
  else if (status !== "alle") conds.push(eq(inzetten.status, status));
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

export async function inzettenPerStatus() {
  const rows = await db
    .select({ status: inzetten.status, n: sql<number>`count(*)::int` })
    .from(inzetten)
    .groupBy(inzetten.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Partial<Record<InzetStatusValue, number>>;
}
