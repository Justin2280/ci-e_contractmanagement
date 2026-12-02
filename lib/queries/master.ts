import { and, asc, eq, notInArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { contracten, inzetten, klanten, medewerkers, users } from "@/lib/db/schema";
import { isActueel } from "@/lib/inzetten/fase";
import { todayIso } from "@/lib/format";
import { listInzetten, zoekInKolommen, type InzetFilter, type InzetMetRelaties } from "@/lib/queries/inzetten";

export async function listMedewerkers(opts: { inclusiefUitDienst?: boolean; today?: string } = {}) {
  const today = opts.today ?? todayIso();
  const rows = await db.query.medewerkers.findMany({
    orderBy: [asc(medewerkers.naam)],
    with: { inzetten: { with: { klant: true, project: true } } },
  });
  return rows
    .filter((m) => opts.inclusiefUitDienst || m.actief)
    .map((m) => ({
      ...m,
      // A2: actuele inzetten (gepland, loopt of einde verstreken); de fase staat als badge in de lijst.
      lopend: m.inzetten.filter((i) => isActueel(i, today)),
    }));
}

export async function getMedewerker(id: string) {
  return db.query.medewerkers.findFirst({
    where: eq(medewerkers.id, id),
    with: {
      inzetten: {
        with: { klant: true, project: true, contract: true, actiehouder: true, contactpersoon: true },
        orderBy: (i, { desc }) => [desc(i.startdatum)],
      },
    },
  });
}

export async function listProjecten() {
  return db.query.projecten.findMany({ orderBy: (p, { asc }) => [asc(p.naam)] });
}

export async function listKlanten(opts: { today?: string } = {}) {
  const today = opts.today ?? todayIso();
  const rows = await db.query.klanten.findMany({
    orderBy: [asc(klanten.naam)],
    with: { inzetten: { with: { medewerker: true } }, contracten: true, contactpersonen: true },
  });
  return rows.map((k) => ({
    ...k,
    lopend: k.inzetten.filter((i) => isActueel(i, today)),
  }));
}

export async function getKlant(id: string) {
  return db.query.klanten.findFirst({
    where: eq(klanten.id, id),
    with: {
      contactpersonen: true,
      projecten: true,
      contracten: { orderBy: (c, { desc }) => [desc(c.createdAt)] },
      inzetten: {
        with: { medewerker: true, project: true, contract: true },
        orderBy: (i, { desc }) => [desc(i.startdatum)],
      },
    },
  });
}

export async function listContracten() {
  return db.query.contracten.findMany({
    orderBy: [asc(contracten.nummer)],
    with: { klant: true, project: true, inzetten: { with: { medewerker: true } }, pdfBijlage: true },
  });
}

export async function getContract(id: string) {
  return db.query.contracten.findFirst({
    where: eq(contracten.id, id),
    with: {
      klant: { with: { contactpersonen: true } },
      project: true,
      parent: true,
      children: {
        with: { inzetten: { with: { medewerker: true, project: true }, orderBy: (i, { desc }) => [desc(i.startdatum)] } },
        orderBy: (c, { asc }) => [asc(c.nummer)],
      },
      bronEmail: { with: { bijlagen: true } },
      pdfBijlage: true,
      inzetten: { with: { medewerker: true, project: true }, orderBy: (i, { desc }) => [desc(i.startdatum)] },
      tarieven: { orderBy: (t, { desc }) => [desc(t.geldigVanaf)] },
      acties: { orderBy: (a, { desc }) => [desc(a.createdAt)] },
    },
  });
}

export async function listUsers() {
  return db.query.users.findMany({ orderBy: [asc(users.naam)] });
}

export async function countLopendeInzettenPerKlant() {
  return db
    .select({ klantId: inzetten.klantId, n: sql<number>`count(*)::int` })
    .from(inzetten)
    .groupBy(inzetten.klantId);
}

/** Eén regel in Inzetten per medewerker (A3). */
export interface MedewerkerRegel {
  medewerker: { id: string; naam: string; functie: string | null; actief: boolean; uitDienstOp: string | null };
  /** De inzetten die door het filter komen (standaard: de actuele). */
  inzetten: InzetMetRelaties[];
  /** Alleen als er geen inzet door het filter komt: de laatste inzet die hij had (null: nog nooit ingezet). */
  laatste: { inzetId: string; klant: string | null; project: string | null; startdatum: string | null; einddatum: string | null } | null;
}

type MedewerkerMetInzetten = typeof medewerkers.$inferSelect & {
  inzetten: (typeof inzetten.$inferSelect & { klant: { naam: string } | null; project: { naam: string } | null })[];
};

function laatsteInzet(m: MedewerkerMetInzetten): MedewerkerRegel["laatste"] {
  // De inzet die het laatst eindigde (of, zonder einddatum, het laatst begon).
  const sleutel = (i: MedewerkerMetInzetten["inzetten"][number]) => i.einddatum ?? i.startdatum ?? "";
  const i = [...m.inzetten].sort((a, b) => sleutel(b).localeCompare(sleutel(a)))[0];
  return i ? { inzetId: i.id, klant: i.klant?.naam ?? null, project: i.project?.naam ?? null, startdatum: i.startdatum, einddatum: i.einddatum } : null;
}

const regelZonderInzet = (m: MedewerkerMetInzetten): MedewerkerRegel => ({
  medewerker: { id: m.id, naam: m.naam, functie: m.functie, actief: m.actief, uitDienstOp: m.uitDienstOp },
  inzetten: [],
  laatste: laatsteInzet(m),
});

/** Medewerkers (met al hun inzetten, voor "laatste inzet" en "geen actuele inzet") die aan de voorwaarde voldoen. */
function medewerkersMetInzetten(where?: SQL) {
  return db.query.medewerkers.findMany({
    where,
    orderBy: [asc(medewerkers.naam)],
    with: { inzetten: { with: { klant: true, project: true } } },
  });
}

/**
 * Inzetten per medewerker (A3), de weergave die de lijst Medewerkers vervangt.
 * - Statusfilter en klantfilter werken op de inzetten; een medewerker staat erin als er daarna nog een inzet over is.
 * - "geen_inzet": medewerkers in dienst zonder actuele inzet ("op de bank"); de zoekterm zoekt dan op de naam.
 * - Een zoekterm vindt daarnaast iedereen wiens naam erop lijkt, ook zonder (actuele) inzet, tenzij er op klant
 *   gefilterd wordt.
 * Volgorde: op naam; de pagina sorteert met `sorteerPerMedewerker`.
 */
export async function listInzettenPerMedewerker(filter: InzetFilter = {}): Promise<MedewerkerRegel[]> {
  const today = filter.today ?? todayIso();
  if (filter.status === "geen_inzet") {
    const conds = [eq(medewerkers.actief, true)];
    if (filter.q) conds.push(zoekInKolommen(filter.q, [medewerkers.naam]));
    const rows = await medewerkersMetInzetten(and(...conds));
    return rows.filter((m) => !m.inzetten.some((i) => isActueel(i, today))).map(regelZonderInzet);
  }

  const gevonden = await listInzetten({ ...filter, today });
  const perMedewerker = new Map<string, MedewerkerRegel>();
  for (const i of gevonden) {
    const regel = perMedewerker.get(i.medewerkerId);
    if (regel) regel.inzetten.push(i);
    else {
      const m = i.medewerker;
      perMedewerker.set(i.medewerkerId, { medewerker: { id: m.id, naam: m.naam, functie: m.functie, actief: m.actief, uitDienstOp: m.uitDienstOp }, inzetten: [i], laatste: null });
    }
  }

  if (filter.q && !filter.klantId) {
    const conds = [zoekInKolommen(filter.q, [medewerkers.naam])];
    if (perMedewerker.size) conds.push(notInArray(medewerkers.id, [...perMedewerker.keys()]));
    for (const m of await medewerkersMetInzetten(and(...conds))) perMedewerker.set(m.id, regelZonderInzet(m));
  }

  return [...perMedewerker.values()].sort((a, b) => a.medewerker.naam.localeCompare(b.medewerker.naam, "nl"));
}

/** Aantal medewerkers in dienst zonder actuele inzet (de melding bij Inzetten per medewerker). */
export async function aantalZonderInzet(today: string = todayIso()): Promise<number> {
  return (await listInzettenPerMedewerker({ status: "geen_inzet", today })).length;
}
