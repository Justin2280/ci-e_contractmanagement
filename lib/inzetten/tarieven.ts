import { asc, eq, inArray } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/lib/db";
import { inzetten, tarieven } from "@/lib/db/schema";
import { LOPENDE_STATUSSEN } from "@/lib/queries/inzetten";
import { todayIso } from "@/lib/format";

export interface TariefStand {
  /** Bedrag dat op `today` geldt volgens de tariefhistorie. */
  huidig: number | null;
  /** Ingangsdatum van dat bedrag; de laatste tariefwijziging. */
  sinds: string | null;
  /** Eerstvolgende geplande wijziging (ingangsdatum in de toekomst), als die er is. */
  gepland: { bedrag: number; geldigVanaf: string } | null;
}

type TariefRij = { bedrag: string; geldigVanaf: string; reden: string; createdAt: Date };

/**
 * Historie in volgorde van ingang. Een regel "initieel" bij een inzet zonder startdatum heeft geen
 * betekenisvolle datum (bv. de datum van de Excel-import): die telt als het begin.
 */
function ingang(r: TariefRij, startdatum: string | null): string {
  return r.reden === "initieel" && !startdatum ? "0000-01-01" : r.geldigVanaf;
}

/** Het tarief dat op `today` geldt en het eerstvolgende geplande tarief, uit de historie van één inzet. */
export function standUitHistorie<T extends TariefRij>(rows: T[], startdatum: string | null, today: string): { stand: T | null; gepland: T | null; eerste: T | null } {
  const gesorteerd = [...rows].sort((a, b) => ingang(a, startdatum).localeCompare(ingang(b, startdatum)) || a.createdAt.getTime() - b.createdAt.getTime());
  const geldig = gesorteerd.filter((r) => ingang(r, startdatum) <= today);
  return { stand: geldig[geldig.length - 1] ?? null, gepland: gesorteerd.find((r) => ingang(r, startdatum) > today) ?? null, eerste: gesorteerd[0] ?? null };
}

/** Tariefstand per inzet op basis van de `tarieven`-historie. */
export async function tariefStanden(inzetIds: string[], today = todayIso(), database: Db = defaultDb): Promise<Map<string, TariefStand>> {
  const out = new Map<string, TariefStand>();
  if (!inzetIds.length) return out;
  const rows = await database.query.tarieven.findMany({ where: inArray(tarieven.inzetId, inzetIds) });
  const perInzet = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.inzetId) continue;
    perInzet.set(r.inzetId, [...(perInzet.get(r.inzetId) ?? []), r]);
  }
  const starts = new Map(
    (await database.query.inzetten.findMany({ where: inArray(inzetten.id, [...perInzet.keys()]), columns: { id: true, startdatum: true } })).map((i) => [i.id, i.startdatum]),
  );
  for (const [inzetId, list] of perInzet) {
    const { stand: laatste, gepland: toekomst } = standUitHistorie(list, starts.get(inzetId) ?? null, today);
    out.set(inzetId, {
      huidig: laatste ? Number(laatste.bedrag) : null,
      sinds: laatste?.geldigVanaf ?? null,
      gepland: toekomst ? { bedrag: Number(toekomst.bedrag), geldigVanaf: toekomst.geldigVanaf } : null,
    });
  }
  return out;
}

/**
 * Zet een tarief dat volgens de historie vandaag ingaat op de inzet. Zo werkt een werkopdracht
 * met een toekomstige tariefwijziging (bv. € 88,00 per 08-09-2026) vanzelf door op die datum.
 */
export async function activeerGeplandeTarieven(opts: { today?: string } = {}, database: Db = defaultDb): Promise<{ bijgewerkt: string[] }> {
  const today = opts.today ?? todayIso();
  const rows = await database.query.inzetten.findMany({ where: inArray(inzetten.status, LOPENDE_STATUSSEN), columns: { id: true, tarief: true, tariefGeldigVanaf: true } });
  const standen = await tariefStanden(
    rows.map((r) => r.id),
    today,
    database,
  );
  const bijgewerkt: string[] = [];
  for (const inzet of rows) {
    const stand = standen.get(inzet.id);
    if (!stand || stand.huidig === null || !stand.sinds) continue;
    const bedrag = stand.huidig.toFixed(2);
    const alGoed = inzet.tarief === bedrag && inzet.tariefGeldigVanaf === stand.sinds;
    // Alleen vooruit: een handmatig gezet tarief dat nieuwer is dan de historie blijft staan.
    if (alGoed || (inzet.tariefGeldigVanaf && inzet.tariefGeldigVanaf > stand.sinds)) continue;
    await database.update(inzetten).set({ tarief: bedrag, tariefGeldigVanaf: stand.sinds }).where(eq(inzetten.id, inzet.id));
    bijgewerkt.push(inzet.id);
  }
  return { bijgewerkt };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type TariefReden = (typeof tarieven.$inferInsert)["reden"];

async function historie(tx: Tx, inzetId: string) {
  return tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] });
}

/**
 * Het oorspronkelijke tarief van een inzet hoort in de historie (B-100): heeft de inzet een tarief maar
 * nog geen enkele historieregel, dan wordt bij de eerste wijziging alsnog een regel "initieel" gemaakt
 * met de ingangsdatum van dat tarief (of de startdatum).
 */
export async function zorgVoorBeginregel(tx: Tx, inzetId: string): Promise<void> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true, functie: true } });
  if (!inzet?.tarief) return;
  const datum = inzet.tariefGeldigVanaf ?? inzet.startdatum;
  if (!datum) return;
  if ((await historie(tx, inzetId)).length) return;
  await tx.insert(tarieven).values({ inzetId, functie: inzet.functie, bedrag: inzet.tarief, geldigVanaf: datum, reden: "initieel", bron: "Oorspronkelijk tarief van de inzet" });
}

/**
 * Zet het huidige tarief van de inzet op wat volgens de historie vandaag geldt (B-069): de laatste regel
 * met een ingangsdatum op of vóór vandaag. Een regel met een toekomstige ingangsdatum blijft gepland
 * (`activeerGeplandeTarieven` zet hem op die datum actief); een late regel met een oudere ingangsdatum
 * verandert het huidige tarief niet. Heeft de inzet nog geen geldend tarief (start in de toekomst), dan
 * geldt het eerste geplande tarief.
 */
export async function herberekenHuidigTarief(tx: Tx, inzetId: string, today: string): Promise<{ bedrag: string; geldigVanaf: string } | null> {
  const rows = await historie(tx, inzetId);
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  const h = standUitHistorie(rows, inzet?.startdatum ?? null, today);
  const stand = h.stand ?? h.eerste;
  if (!stand) return null;
  const bedrag = Number(stand.bedrag).toFixed(2);
  if (inzet && (inzet.tarief !== bedrag || inzet.tariefGeldigVanaf !== stand.geldigVanaf)) {
    await tx.update(inzetten).set({ tarief: bedrag, tariefGeldigVanaf: stand.geldigVanaf }).where(eq(inzetten.id, inzetId));
  }
  return { bedrag, geldigVanaf: stand.geldigVanaf };
}

export interface TariefVastgelegd {
  /** huidig: geldt nu; gepland: gaat later in; historie: ouder dan een al bestaande latere regel; ongewijzigd: stond er al. */
  resultaat: "huidig" | "gepland" | "historie" | "ongewijzigd";
  geldigVanaf: string;
  /** De ingangsdatum lag vóór de start van de inzet en is begrensd op de startdatum. */
  begrensdOpStart: boolean;
}

/**
 * Legt een nieuw tarief van een inzet vast via de historie (B-069, B-100, B-113):
 * - het oorspronkelijke tarief komt eerst als "initieel" in de historie als die nog leeg is;
 * - een ingangsdatum vóór de startdatum van de inzet wordt begrensd op de startdatum;
 * - een regel met dezelfde ingangsdatum en reden wordt vervangen (geen twee regels);
 * - het huidige tarief van de inzet volgt daarna uit de historie (toekomst = gepland, oud = alleen historie).
 */
export async function legTariefVast(
  tx: Tx,
  input: { inzetId: string; bedrag: number; geldigVanaf: string; reden: TariefReden; bron: string; functie?: string | null; today: string },
): Promise<TariefVastgelegd> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { startdatum: true } });
  await zorgVoorBeginregel(tx, input.inzetId);
  let geldigVanaf = input.geldigVanaf;
  const begrensdOpStart = Boolean(inzet?.startdatum && geldigVanaf < inzet.startdatum);
  if (begrensdOpStart) geldigVanaf = inzet!.startdatum!;
  const bedrag = input.bedrag.toFixed(2);
  const rows = await historie(tx, input.inzetId);
  let resultaat: TariefVastgelegd["resultaat"] | null = null;
  if (rows.some((r) => r.geldigVanaf === geldigVanaf && Number(r.bedrag).toFixed(2) === bedrag)) resultaat = "ongewijzigd";
  else {
    const zelfde = rows.find((r) => r.geldigVanaf === geldigVanaf && r.reden === input.reden);
    if (zelfde) await tx.update(tarieven).set({ bedrag, bron: input.bron, functie: input.functie ?? zelfde.functie }).where(eq(tarieven.id, zelfde.id));
    else await tx.insert(tarieven).values({ inzetId: input.inzetId, functie: input.functie ?? null, bedrag, geldigVanaf, reden: input.reden, bron: input.bron });
  }
  const stand = await herberekenHuidigTarief(tx, input.inzetId, input.today);
  if (!resultaat) resultaat = geldigVanaf > input.today ? "gepland" : stand?.geldigVanaf === geldigVanaf && stand.bedrag === bedrag ? "huidig" : "historie";
  return { resultaat, geldigVanaf, begrensdOpStart };
}
