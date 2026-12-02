import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/lib/db";
import { inzetten, tarieven } from "@/lib/db/schema";
import { nietBeeindigdOp } from "@/lib/inzetten/fase-sql";
import { fmtDateShort, fmtMoney, todayIso } from "@/lib/format";
import { beginregelDatum, centen, controleerKopie, kopieKloptDatum, standUitHistorie, tariefOpDatum, verwachtUitHistorie, type TariefControle } from "./tarief-stand";

export { beginregelDatum, controleerKopie, kopieKloptDatum, standUitHistorie, tariefOpDatum, verlagingDoorHistorie, verwachtUitHistorie, type TariefControle, type TariefKopie } from "./tarief-stand";

/**
 * Tarief via de historie (B1). De tabel `tarieven` is de bron; `inzetten.tarief` en `inzetten.tarief_geldig_vanaf` zijn
 * een kopie van wat volgens de historie nu geldt (lijsten, maandoverzicht en facturatie lezen die kopie).
 *
 * Harde regel: een tarief verandert nooit zonder dat een mens het ziet. Lopen de kopie en de historie uit elkaar (een
 * "afwijking", bv. door het oude formulier), dan zet geen enkele stap de kopie stil op een andere waarde: niet de
 * dagelijkse run, niet het openen van een pagina en niet een andere tariefwijziging. Alleen de knoppen op de lijst
 * afwijkingen ("Tarief op de inzet klopt" / "Historie klopt") trekken ze gelijk.
 */

export interface TariefStand {
  /** Bedrag dat op `today` geldt volgens de tariefhistorie. */
  huidig: number | null;
  /** Ingangsdatum van dat bedrag; de laatste tariefwijziging. */
  sinds: string | null;
  /** Eerstvolgende geplande wijziging (ingangsdatum in de toekomst), als die er is. */
  gepland: { bedrag: number; geldigVanaf: string } | null;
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
 * Dagelijkse run: zet een tarief dat volgens de historie vandaag ingaat op de inzet. Zo werkt een werkopdracht met een
 * toekomstige tariefwijziging (bv. € 88,00 per 08-09-2026) vanzelf door op die datum.
 *
 * Alleen een echt gepland tarief (`gaat_in`): klopte de kopie niet al met de historie, dan is het een afwijking en
 * blijft de inzet zoals hij is (die staat op de lijst om na te lopen).
 *
 * Geldt voor elke inzet die vandaag niet beëindigd is, dus ook voor een inzet waarvan het einde al is besloten maar
 * die nog tot zijn einddatum doorloopt: die wordt tot dan gefactureerd tegen het tarief dat geldt.
 */
export async function activeerGeplandeTarieven(opts: { today?: string } = {}, database: Db = defaultDb): Promise<{ bijgewerkt: string[]; afwijkingen: string[] }> {
  const today = opts.today ?? todayIso();
  const rows = await database.query.inzetten.findMany({ where: nietBeeindigdOp(today), columns: { id: true, tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  const historie = await historiePerInzet(
    database,
    rows.map((r) => r.id),
  );
  const bijgewerkt: string[] = [];
  const afwijkingen: string[] = [];
  for (const inzet of rows) {
    const c = controleerKopie(inzet, historie.get(inzet.id) ?? [], today);
    if (c.soort === "afwijking") afwijkingen.push(inzet.id);
    if (c.soort !== "gaat_in") continue;
    // Alleen als de inzet sinds het lezen niet is gewijzigd (geen race met een gelijktijdige wijziging).
    const r = await database
      .update(inzetten)
      .set({ tarief: c.verwacht.bedrag, tariefGeldigVanaf: c.verwacht.geldigVanaf })
      .where(and(eq(inzetten.id, inzet.id), eq(inzetten.tarief, inzet.tarief!), inzet.tariefGeldigVanaf ? eq(inzetten.tariefGeldigVanaf, inzet.tariefGeldigVanaf) : isNull(inzetten.tariefGeldigVanaf)))
      .returning({ id: inzetten.id });
    if (r.length) bijgewerkt.push(inzet.id);
  }
  return { bijgewerkt, afwijkingen };
}

/**
 * Dagelijkse run: elke inzet met een tarief maar zonder historieregel (of met alleen regels die later ingaan dan het
 * tarief op de inzet) krijgt een beginregel (B-100, zie `beginregelDatum`). Verandert geen tarief. Idempotent, en per inzet afgeschermd: één fout houdt de rest niet tegen. Een inzet zonder datum om de regel
 * aan te hangen (geen "tarief geldig vanaf" en geen startdatum) blijft zonder (die staat op de lijst afwijkingen).
 */
export async function maakOntbrekendeBeginregels(database: Db = defaultDb, today = todayIso()): Promise<{ aangemaakt: string[]; zonderDatum: string[]; fouten: string[] }> {
  const metTarief = await database.query.inzetten.findMany({ where: isNotNull(inzetten.tarief), columns: { id: true, tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  const perInzet = await historiePerInzet(
    database,
    metTarief.map((i) => i.id),
  );
  const aangemaakt: string[] = [];
  const zonderDatum: string[] = [];
  const fouten: string[] = [];
  for (const i of metTarief) {
    const rows = perInzet.get(i.id) ?? [];
    if (!rows.length && !i.tariefGeldigVanaf && !i.startdatum) {
      zonderDatum.push(i.id);
      continue;
    }
    if (!beginregelDatum(i, rows, today)) continue;
    try {
      if (await database.transaction((tx) => zorgVoorBeginregel(tx, i.id, today))) aangemaakt.push(i.id);
    } catch (err) {
      fouten.push(i.id);
      console.error(`Tarieven: beginregel voor inzet ${i.id} overgeslagen`, err);
    }
  }
  return { aangemaakt, zonderDatum, fouten };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type TariefReden = (typeof tarieven.$inferInsert)["reden"];
type Lezer = Pick<Db, "query">;

async function historie(tx: Lezer, inzetId: string) {
  return tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] });
}

async function historiePerInzet(database: Lezer, inzetIds: string[]) {
  const per = new Map<string, Array<typeof tarieven.$inferSelect>>();
  if (!inzetIds.length) return per;
  for (const r of await database.query.tarieven.findMany({ where: inArray(tarieven.inzetId, inzetIds) })) {
    if (r.inzetId) per.set(r.inzetId, [...(per.get(r.inzetId) ?? []), r]);
  }
  return per;
}

/**
 * Het oorspronkelijke tarief van een inzet hoort in de historie (B-100): heeft de inzet een tarief maar nog geen
 * historieregel (of alleen regels die later ingaan dan "tarief geldig vanaf", zie `beginregelDatum`), dan komt er een
 * regel "initieel" met het tarief van de inzet. Verandert het tarief niet. Geeft terug of er een regel is gemaakt.
 */
export async function zorgVoorBeginregel(tx: Tx, inzetId: string, today = todayIso()): Promise<boolean> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true, functie: true } });
  if (!inzet?.tarief) return false;
  const datum = beginregelDatum(inzet, await historie(tx, inzetId), today);
  if (!datum) return false;
  await tx.insert(tarieven).values({ inzetId, functie: inzet.functie, bedrag: inzet.tarief, geldigVanaf: datum, reden: "initieel", bron: "Oorspronkelijk tarief van de inzet" });
  return true;
}

/**
 * De startdatum van een inzet is vervroegd: een beginregel die op de oude startdatum stond schuift mee naar de nieuwe
 * (het bedrag blijft). Anders zou er tussen de nieuwe start en de regel volgens de historie geen tarief gelden, en zou
 * een verlaging in die tijd niet als verlaging worden herkend.
 *
 * Alleen als op de inzet geen "tarief geldig vanaf" staat: dan betekende de regel "sinds het begin". Staat er wel een
 * datum, dan is vastgelegd sinds wanneer dat tarief gold en blijft de regel waar hij is.
 */
export async function beginregelVolgtStart(tx: Tx, inzetId: string, oudeStart: string | null): Promise<boolean> {
  if (!oudeStart) return false;
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { startdatum: true, tariefGeldigVanaf: true } });
  if (!inzet?.startdatum || inzet.startdatum >= oudeStart || inzet.tariefGeldigVanaf) return false;
  const rows = await historie(tx, inzetId);
  const eerste = rows[0];
  if (!eerste || eerste.reden !== "initieel" || eerste.geldigVanaf !== oudeStart) return false;
  if (rows.some((r) => r.id !== eerste.id && r.geldigVanaf <= oudeStart)) return false;
  await tx.update(tarieven).set({ geldigVanaf: inzet.startdatum }).where(eq(tarieven.id, eerste.id));
  return true;
}

/** De controle van één inzet (kopie tegen historie). Leg hem vast vóór een wijziging en geef hem mee aan `herberekenHuidigTarief`. */
export async function controleVan(tx: Lezer, inzetId: string, today: string): Promise<TariefControle> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  if (!inzet) return { soort: "klopt" };
  return controleerKopie(inzet, await historie(tx, inzetId), today);
}

export interface KopieHerberekend {
  bedrag: string;
  geldigVanaf: string;
  /** De kopie op de inzet is niet bijgewerkt omdat die vóór deze wijziging al afweek van de historie. */
  afwijking: boolean;
}

/**
 * Zet de kopie op de inzet op wat volgens de historie vandaag geldt (B-069): de laatste regel met een ingangsdatum op
 * of vóór vandaag. Een regel met een toekomstige ingangsdatum blijft gepland; een late regel met een oudere
 * ingangsdatum verandert het huidige tarief niet. Heeft de inzet nog geen geldend tarief (start in de toekomst), dan
 * geldt het eerste geplande tarief.
 *
 * `voor` is de controle van vóór de wijziging. Week de kopie toen al af van de historie, dan blijft hij staan: een
 * andere tariefwijziging trekt een bestaande afwijking niet stil gelijk. "nagelopen" is alleen voor de knop
 * "Historie klopt" / "Tarief op de inzet klopt": een mens heeft dan gekozen.
 */
export async function herberekenHuidigTarief(tx: Tx, inzetId: string, today: string, voor: TariefControle | "nagelopen"): Promise<KopieHerberekend | null> {
  const rows = await historie(tx, inzetId);
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true } });
  const verwacht = verwachtUitHistorie(rows, inzet?.startdatum ?? null, today);
  if (!verwacht || !inzet) return null;
  if (voor !== "nagelopen" && voor.soort === "afwijking") return { ...verwacht, afwijking: true };
  if (inzet.tarief !== verwacht.bedrag || inzet.tariefGeldigVanaf !== verwacht.geldigVanaf) {
    await tx.update(inzetten).set({ tarief: verwacht.bedrag, tariefGeldigVanaf: verwacht.geldigVanaf }).where(eq(inzetten.id, inzetId));
  }
  return { ...verwacht, afwijking: false };
}

/** Een lager tarief dan het tarief dat op die datum gold, zonder uitdrukkelijk akkoord: wordt geweigerd. */
export class TariefVerlagingFout extends Error {
  constructor(
    readonly van: string,
    readonly naar: string,
    readonly per: string,
  ) {
    super(`Het tarief gaat omlaag: van ${fmtMoney(van)} naar ${fmtMoney(naar)} per ${fmtDateShort(per)}. Vink "Ja, het tarief gaat omlaag" aan als dat klopt.`);
    this.name = "TariefVerlagingFout";
  }
}

export interface TariefVastgelegd {
  /** huidig: geldt nu; gepland: gaat later in; historie: ouder dan een al bestaande latere regel; ongewijzigd: stond er al. */
  resultaat: "huidig" | "gepland" | "historie" | "ongewijzigd";
  geldigVanaf: string;
  /** De ingangsdatum lag vóór de start van de inzet en is begrensd op de startdatum. */
  begrensdOpStart: boolean;
  /** Een bestaande regel met dezelfde ingangsdatum is verbeterd (in plaats van een tweede regel ernaast). */
  verbeterd: boolean;
  /** De kopie op de inzet week al af van de historie en is daarom niet bijgewerkt (zie de lijst afwijkingen). */
  afwijking: boolean;
  /** Bedrag en ingangsdatum van de regel(s) die dit tarief vervangt, voor het audit-log. */
  vervangen: { bedrag: string; reden: string; bron: string | null } | null;
}

/**
 * Legt een nieuw tarief van een inzet vast via de historie (B-069, B-100, B-113). Dit is de enige weg om een tarief te
 * wijzigen:
 * - het oorspronkelijke tarief komt eerst als "initieel" in de historie als die nog leeg is;
 * - een ingangsdatum vóór de startdatum van de inzet wordt begrensd op de startdatum;
 * - lager dan het tarief dat op die datum gold: alleen met `verlagingAkkoord` (anders `TariefVerlagingFout`);
 * - dezelfde ingangsdatum: `zelfdeDatum: "verbeter"` (handmatig) verbetert elke regel op die datum (reden blijft, bron
 *   zegt wie verbeterde); anders vervangt alleen een regel met dezelfde reden;
 * - de kopie op de inzet volgt daarna uit de historie (toekomst = gepland, oud = alleen historie), behalve als die al
 *   afweek: dan blijft hij staan.
 */
export async function legTariefVast(
  tx: Tx,
  input: {
    inzetId: string;
    bedrag: number;
    geldigVanaf: string;
    reden: TariefReden;
    bron: string;
    functie?: string | null;
    today: string;
    /** Uitdrukkelijk akkoord dat het tarief omlaag mag. Routes die zelf al op een verlaging controleren geven true. */
    verlagingAkkoord: boolean;
    zelfdeDatum?: "verbeter" | "per_reden";
    /** Wie verbetert (komt in de bron bij `zelfdeDatum: "verbeter"`). */
    door?: string;
    /** Alleen voor "Tarief op de inzet klopt": de kopie daarna gelijkzetten, ook als hij afweek. */
    nagelopen?: boolean;
  },
): Promise<TariefVastgelegd> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { startdatum: true } });
  if (!inzet) throw new Error("Inzet niet gevonden.");
  await zorgVoorBeginregel(tx, input.inzetId, input.today);
  const voor = await controleVan(tx, input.inzetId, input.today);
  let geldigVanaf = input.geldigVanaf;
  const begrensdOpStart = Boolean(inzet.startdatum && geldigVanaf < inzet.startdatum);
  if (begrensdOpStart) geldigVanaf = inzet.startdatum!;
  const bedrag = input.bedrag.toFixed(2);
  const rows = await historie(tx, input.inzetId);
  const vorig = tariefOpDatum(rows, inzet.startdatum, geldigVanaf);
  if (!input.verlagingAkkoord && vorig !== null && Number(bedrag) < Number(vorig)) throw new TariefVerlagingFout(vorig, bedrag, geldigVanaf);

  let resultaat: TariefVastgelegd["resultaat"] | null = null;
  let verbeterd = false;
  let vervangen: TariefVastgelegd["vervangen"] = null;
  const opDatum = rows.filter((r) => r.geldigVanaf === geldigVanaf);
  // Bij meerdere regels op één datum telt de laatst gemaakte (die geldt).
  const teVerbeteren = input.zelfdeDatum === "verbeter" ? opDatum[opDatum.length - 1] : opDatum.filter((r) => r.reden === input.reden).pop();
  if (teVerbeteren && centen(teVerbeteren.bedrag) === bedrag) resultaat = "ongewijzigd";
  else if (!teVerbeteren && opDatum.some((r) => centen(r.bedrag) === bedrag)) resultaat = "ongewijzigd";
  else if (teVerbeteren) {
    vervangen = { bedrag: centen(teVerbeteren.bedrag), reden: teVerbeteren.reden, bron: teVerbeteren.bron };
    let bron = input.bron;
    if (input.zelfdeDatum === "verbeter" && teVerbeteren.reden !== "handmatig") {
      const basis = (teVerbeteren.bron ?? "").replace(/; verbeterd door .*$/, "");
      const door = `verbeterd door ${input.door ?? "onbekend"}`;
      bron = basis ? `${basis}; ${door}` : door;
    }
    await tx.update(tarieven).set({ bedrag, bron, functie: input.functie ?? teVerbeteren.functie }).where(eq(tarieven.id, teVerbeteren.id));
    verbeterd = true;
  } else await tx.insert(tarieven).values({ inzetId: input.inzetId, functie: input.functie ?? null, bedrag, geldigVanaf, reden: input.reden, bron: input.bron });

  const stand = await herberekenHuidigTarief(tx, input.inzetId, input.today, input.nagelopen ? "nagelopen" : voor);
  if (!resultaat) resultaat = geldigVanaf > input.today ? "gepland" : stand?.geldigVanaf === geldigVanaf && stand.bedrag === bedrag ? "huidig" : "historie";
  return { resultaat, geldigVanaf, begrensdOpStart, verbeterd, afwijking: stand?.afwijking ?? false, vervangen };
}

/**
 * Een historieregel verbeteren (typefout in bedrag of datum). Geen twee regels op één datum; een datum vóór de start
 * wordt begrensd; lager dan het oude bedrag alleen met akkoord. De kopie volgt daarna uit de historie (tenzij die al
 * afweek).
 */
export async function verbeterTariefregel(
  tx: Tx,
  input: { regelId: string; inzetId: string; bedrag: number; geldigVanaf: string; today: string; verlagingAkkoord: boolean; door: string },
): Promise<{ van: { bedrag: string; geldigVanaf: string }; naar: { bedrag: string; geldigVanaf: string }; begrensdOpStart: boolean; afwijking: boolean }> {
  const regel = await tx.query.tarieven.findFirst({ where: and(eq(tarieven.id, input.regelId), eq(tarieven.inzetId, input.inzetId)) });
  if (!regel) throw new Error("Deze tariefregel bestaat niet (meer). Ververs de pagina.");
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { startdatum: true } });
  const voor = await controleVan(tx, input.inzetId, input.today);
  let geldigVanaf = input.geldigVanaf;
  const begrensdOpStart = Boolean(inzet?.startdatum && geldigVanaf < inzet.startdatum);
  if (begrensdOpStart) geldigVanaf = inzet!.startdatum!;
  const bedrag = input.bedrag.toFixed(2);
  const van = { bedrag: centen(regel.bedrag), geldigVanaf: regel.geldigVanaf };
  if (bedrag === van.bedrag && geldigVanaf === van.geldigVanaf) return { van, naar: van, begrensdOpStart, afwijking: voor.soort === "afwijking" };
  const anders = (await historie(tx, input.inzetId)).find((r) => r.id !== regel.id && r.geldigVanaf === geldigVanaf);
  if (anders) throw new Error(`Op ${fmtDateShort(geldigVanaf)} staat al een tarief (${fmtMoney(anders.bedrag)}). Verbeter die regel, of kies een andere datum.`);
  if (!input.verlagingAkkoord && Number(bedrag) < Number(van.bedrag)) throw new TariefVerlagingFout(van.bedrag, bedrag, geldigVanaf);
  const basis = (regel.bron ?? "").replace(/; verbeterd door .*$/, "");
  const door = `verbeterd door ${input.door}`;
  await tx.update(tarieven).set({ bedrag, geldigVanaf, bron: basis ? `${basis}; ${door}` : door }).where(eq(tarieven.id, regel.id));
  const stand = await herberekenHuidigTarief(tx, input.inzetId, input.today, voor);
  return { van, naar: { bedrag, geldigVanaf }, begrensdOpStart, afwijking: stand?.afwijking ?? false };
}

/** Een gepland tarief (ingangsdatum na vandaag) intrekken. De enige regel van een inzet blijft staan. */
export async function trekTariefregelIn(tx: Tx, input: { regelId: string; inzetId: string; today: string }): Promise<{ ingetrokken: { bedrag: string; geldigVanaf: string; reden: string; bron: string | null } }> {
  const regel = await tx.query.tarieven.findFirst({ where: and(eq(tarieven.id, input.regelId), eq(tarieven.inzetId, input.inzetId)) });
  if (!regel) throw new Error("Deze tariefregel bestaat niet (meer). Ververs de pagina.");
  if (regel.geldigVanaf <= input.today) throw new Error("Alleen een gepland tarief (dat nog moet ingaan) kan worden ingetrokken. Een tarief dat al geldt verbeter je.");
  const rows = await historie(tx, input.inzetId);
  if (rows.length <= 1) throw new Error("Dit is het enige tarief van de inzet; dat kan niet weg. Verbeter het als het niet klopt.");
  const voor = await controleVan(tx, input.inzetId, input.today);
  await tx.delete(tarieven).where(eq(tarieven.id, regel.id));
  await herberekenHuidigTarief(tx, input.inzetId, input.today, voor);
  return { ingetrokken: { bedrag: centen(regel.bedrag), geldigVanaf: regel.geldigVanaf, reden: regel.reden, bron: regel.bron } };
}

export interface TariefAfwijking {
  inzetId: string;
  /** Tarief op de inzet (de kopie). */
  kopie: { bedrag: string | null; geldigVanaf: string | null };
  /** Wat volgens de historie nu geldt (null: geen historie en geen datum voor een beginregel). */
  verwacht: { bedrag: string; geldigVanaf: string } | null;
  /** Bij "Tarief op de inzet klopt": dit bedrag wordt per deze datum in de historie vastgelegd (null: kan niet, geen tarief op de inzet). */
  kopieKloptPer: string | null;
  regels: Array<{ id: string; bedrag: string; geldigVanaf: string; reden: string; bron: string | null }>;
}

/** Inzetten waar het tarief op de inzet niet klopt met de historie (alle inzetten, ook beëindigde). */
export async function tariefAfwijkingen(today = todayIso(), database: Lezer = defaultDb, opts: { inzetIds?: string[] } = {}): Promise<TariefAfwijking[]> {
  const rows = await database.query.inzetten.findMany({
    where: opts.inzetIds ? inArray(inzetten.id, opts.inzetIds) : undefined,
    columns: { id: true, tarief: true, tariefGeldigVanaf: true, startdatum: true },
  });
  if (opts.inzetIds && !opts.inzetIds.length) return [];
  const per = await historiePerInzet(
    database,
    rows.map((r) => r.id),
  );
  const uit: TariefAfwijking[] = [];
  for (const i of rows) {
    const h = per.get(i.id) ?? [];
    const c = controleerKopie(i, h, today);
    if (c.soort !== "afwijking") continue;
    uit.push({
      inzetId: i.id,
      kopie: { bedrag: i.tarief === null ? null : centen(i.tarief), geldigVanaf: i.tariefGeldigVanaf },
      verwacht: c.verwacht,
      kopieKloptPer: kopieKloptDatum(i, c.verwacht, today),
      regels: [...h]
        .sort((a, b) => a.geldigVanaf.localeCompare(b.geldigVanaf) || a.createdAt.getTime() - b.createdAt.getTime())
        .map((r) => ({ id: r.id, bedrag: centen(r.bedrag), geldigVanaf: r.geldigVanaf, reden: r.reden, bron: r.bron })),
    });
  }
  return uit;
}

/**
 * Nalopen: "Tarief op de inzet klopt" (`kopie`) legt het bedrag van de inzet vast in de historie per de datum die erbij
 * hoort, of "Historie klopt" (`historie`) zet de kopie gelijk aan de historie. Alleen als de inzet nog afwijkt en het
 * tarief op de inzet nog is wat de gebruiker zag (`gezienTarief`).
 */
export async function loopTariefNa(
  tx: Tx,
  input: { inzetId: string; keuze: "kopie" | "historie"; gezienTarief: string | null; today: string; door: string },
): Promise<{ van: { bedrag: string | null; geldigVanaf: string | null }; naar: { bedrag: string; geldigVanaf: string }; vastgelegdPer?: string }> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { tarief: true, tariefGeldigVanaf: true, startdatum: true, functie: true } });
  if (!inzet) throw new Error("Inzet niet gevonden.");
  const rows = await historie(tx, input.inzetId);
  const c = controleerKopie(inzet, rows, input.today);
  if (c.soort !== "afwijking") throw new Error("Het tarief van deze inzet klopt al met de historie; er is niets gewijzigd.");
  if ((inzet.tarief === null ? null : centen(inzet.tarief)) !== (input.gezienTarief === null ? null : centen(input.gezienTarief))) {
    throw new Error("Het tarief van deze inzet is intussen gewijzigd. Ververs de pagina en kijk opnieuw.");
  }
  const van = { bedrag: inzet.tarief === null ? null : centen(inzet.tarief), geldigVanaf: inzet.tariefGeldigVanaf };
  if (input.keuze === "historie") {
    if (!c.verwacht) throw new Error("Er is geen historie om over te nemen. Kies ‘Tarief op de inzet klopt’.");
    const naar = await herberekenHuidigTarief(tx, input.inzetId, input.today, "nagelopen");
    return { van, naar: { bedrag: naar!.bedrag, geldigVanaf: naar!.geldigVanaf } };
  }
  const per = kopieKloptDatum(inzet, c.verwacht, input.today);
  if (!per || inzet.tarief === null) throw new Error("Er staat geen tarief op de inzet. Kies ‘Historie klopt’.");
  await legTariefVast(tx, {
    inzetId: input.inzetId,
    bedrag: Number(inzet.tarief),
    geldigVanaf: per,
    reden: rows.length ? "handmatig" : "initieel",
    bron: `Nagelopen: tarief op de inzet klopt (${input.door})`,
    functie: inzet.functie,
    today: input.today,
    verlagingAkkoord: true,
    zelfdeDatum: "verbeter",
    door: input.door,
    nagelopen: true,
  });
  const na = await controleVan(tx, input.inzetId, input.today);
  const inzetNa = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { tarief: true, tariefGeldigVanaf: true } });
  // "Tarief op de inzet klopt" mag het bedrag op de inzet nooit veranderen: lukt gelijktrekken niet zonder dat te doen, dan niets.
  if (na.soort === "afwijking" || !inzetNa?.tarief || centen(inzetNa.tarief) !== centen(inzet.tarief)) {
    throw new Error("Het tarief kon niet in de historie worden vastgelegd zodat ze gelijk zijn. Er is niets gewijzigd.");
  }
  return { van, naar: { bedrag: inzetNa.tarief, geldigVanaf: inzetNa.tariefGeldigVanaf! }, vastgelegdPer: per };
}
