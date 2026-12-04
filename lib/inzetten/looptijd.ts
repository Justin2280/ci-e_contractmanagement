import { addDays, parseISO } from "date-fns";
import { asc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { contracten, inzetPeriodes, inzetten } from "@/lib/db/schema";
import { fmtDateShort, toIsoDate } from "@/lib/format";
import { heeftEindbesluit, inzetFase } from "@/lib/inzetten/fase";

/**
 * Looptijd van een inzet door de tijd: de tijdlijn "eerste periode, verlenging 1, verlenging 2" op de inzetpagina.
 *
 * `inzetten.einddatum` zegt alleen wat er nu geldt; een verlenging overschrijft de vorige einddatum. Daarom komt er bij
 * elke wijziging van de looptijd een regel in `inzet_periodes` (`legLooptijdVast`), en maakt `tijdlijnVan` daar de
 * zichtbare tijdlijn van.
 *
 * Bijgehouden vanaf de invoering (december 2026). Een inzet die er toen al was begint met één regel `stand`: de looptijd
 * zoals hij op dat moment was. Wat daarvóór is verlengd staat er niet in en wordt ook niet gereconstrueerd.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type EinddatumType = (typeof inzetten.$inferSelect)["einddatumType"];

/** Wat de looptijd van een inzet bepaalt. */
export interface LooptijdStand {
  einddatum: string | null;
  einddatumType: EinddatumType;
  status: string;
  contractId?: string | null;
  contractnummerTekst?: string | null;
}

/** De einddatum telt alleen bij "vaste datum"; bij de andere soorten is er geen datum. */
function genormaliseerd(s: { einddatum: string | null; einddatumType: string }): { einddatum: string | null; einddatumType: string } {
  return { einddatumType: s.einddatumType, einddatum: s.einddatumType === "vast" ? (s.einddatum ?? null) : null };
}

function gelijk(a: { einddatum: string | null; einddatumType: string; beeindigd: boolean }, b: { einddatum: string | null; einddatumType: string; beeindigd: boolean }): boolean {
  const x = genormaliseerd(a);
  const y = genormaliseerd(b);
  return x.einddatum === y.einddatum && x.einddatumType === y.einddatumType && a.beeindigd === b.beeindigd;
}

async function contractnummerVan(tx: Tx, s: { contractId?: string | null; contractnummerTekst?: string | null }): Promise<string | null> {
  if (s.contractId) {
    const c = await tx.query.contracten.findFirst({ where: eq(contracten.id, s.contractId), columns: { nummer: true } });
    if (c?.nummer) return c.nummer;
  }
  return s.contractnummerTekst ?? null;
}

/**
 * Legt de looptijd van een inzet vast in de tijdlijn. Aanroepen ná elke wijziging van een inzet die de einddatum, de
 * soort einde of het einde-besluit kan raken, met de stand van vóór de wijziging (`voor = null` bij een nieuwe inzet).
 *
 * - Nieuwe inzet: één regel `start`.
 * - Bestaande inzet zonder regels: eerst een regel `stand` met de looptijd van vóór de wijziging (het beginpunt van de
 *   tijdlijn), daarna zo nodig de wijziging.
 * - Is de looptijd niet veranderd, dan komt er geen regel bij.
 *
 * Geeft terug of er een regel voor een wijziging is bijgekomen.
 */
export async function legLooptijdVast(
  tx: Tx,
  inzetId: string,
  voor: LooptijdStand | null,
  opts: { bron: string; userId?: string | null; emailId?: string | null },
): Promise<boolean> {
  const nu = await tx.query.inzetten.findFirst({
    where: eq(inzetten.id, inzetId),
    columns: { einddatum: true, einddatumType: true, status: true, contractId: true, contractnummerTekst: true },
  });
  if (!nu) return false;
  const regels = await tx.query.inzetPeriodes.findMany({ where: eq(inzetPeriodes.inzetId, inzetId), orderBy: [asc(inzetPeriodes.volgnr)] });
  const standNu = { ...genormaliseerd(nu), beeindigd: heeftEindbesluit(nu.status) };
  const basis = { inzetId, bron: opts.bron, userId: opts.userId ?? null, emailId: opts.emailId ?? null };

  if (!regels.length && !voor) {
    await tx.insert(inzetPeriodes).values({ ...basis, volgnr: 1, soort: "start", ...standNu, einddatumType: nu.einddatumType, contractnummer: await contractnummerVan(tx, nu) });
    return false;
  }

  let laatste: { einddatum: string | null; einddatumType: string; beeindigd: boolean };
  let volgnr: number;
  if (!regels.length) {
    // De inzet bestond al: de looptijd van vóór deze wijziging is het beginpunt van de tijdlijn.
    const standVoor = { ...genormaliseerd(voor!), beeindigd: heeftEindbesluit(voor!.status) };
    await tx.insert(inzetPeriodes).values({
      inzetId,
      volgnr: 1,
      soort: "stand",
      ...standVoor,
      einddatumType: voor!.einddatumType,
      contractnummer: await contractnummerVan(tx, voor!),
      bron: "Looptijd zoals die was toen het bijhouden begon",
    });
    laatste = standVoor;
    volgnr = 1;
  } else {
    const l = regels[regels.length - 1];
    laatste = { einddatum: l.einddatum, einddatumType: l.einddatumType, beeindigd: l.beeindigd };
    volgnr = l.volgnr;
  }
  if (gelijk(laatste, standNu)) return false;
  await tx.insert(inzetPeriodes).values({ ...basis, volgnr: volgnr + 1, soort: "wijziging", ...standNu, einddatumType: nu.einddatumType, contractnummer: await contractnummerVan(tx, nu) });
  return true;
}

/** Een regel uit `inzet_periodes`, zoals de tijdlijn hem nodig heeft. */
export interface PeriodeRegel {
  volgnr: number;
  soort: string;
  einddatum: string | null;
  einddatumType: string;
  beeindigd: boolean;
  contractnummer: string | null;
  bron: string | null;
  emailId: string | null;
  createdAt: Date;
  /** Naam van wie het vastlegde, als dat bekend is. */
  door?: string | null;
}

export interface TijdlijnItem {
  sleutel: string;
  /** "Eerste periode", "Verlenging 1", "Ingekort", "Beëindigd", … */
  titel: string;
  /** "29-09-2025 t/m 31-12-2026", "vanaf 01-01-2027, tot einde opdracht", "per 31-12-2026", … */
  periode: string;
  contractnummer: string | null;
  /** Wanneer en waardoor vastgelegd; null bij een regel die uit de huidige stand is afgeleid. */
  vastgelegd: { op: Date; door: string | null; bron: string | null; emailId: string | null } | null;
  /** De periode waarin de inzet vandaag loopt. */
  looptNu: boolean;
}

const OPEN_EINDE: Record<string, string> = {
  einde_opdracht: "tot einde opdracht",
  ntb: "einddatum nog niet bekend",
  onbepaald: "voor onbepaalde tijd",
};

const dagNa = (iso: string) => toIsoDate(addDays(parseISO(iso), 1));

/**
 * Maakt van de regels de zichtbare tijdlijn, oudste eerst. Zonder regels (een inzet die er al was en sindsdien niet is
 * gewijzigd) is de tijdlijn de huidige looptijd, als "Looptijd tot nu toe".
 */
export function tijdlijnVan(
  regels: PeriodeRegel[],
  inzet: { startdatum: string | null; einddatum: string | null; einddatumType: string; status: string },
  today: string,
  fmt: (iso: string) => string = fmtDateShort,
): TijdlijnItem[] {
  const rows = [...regels].sort((a, b) => a.volgnr - b.volgnr);
  const afgeleid = !rows.length;
  if (afgeleid) {
    rows.push({ volgnr: 0, soort: "stand", ...genormaliseerd(inzet), beeindigd: heeftEindbesluit(inzet.status), contractnummer: null, bron: null, emailId: null, createdAt: new Date(0) });
  }
  const vastVan = (r: { einddatum: string | null; einddatumType: string }) => genormaliseerd(r).einddatum;
  const openTekst = (r: { einddatumType: string }) => OPEN_EINDE[r.einddatumType] ?? "zonder vaste einddatum";
  const totTekst = (r: PeriodeRegel) => (vastVan(r) ? `t/m ${fmt(vastVan(r)!)}` : openTekst(r));
  const vastgelegd = (r: PeriodeRegel): TijdlijnItem["vastgelegd"] => (afgeleid || r.soort === "stand" ? null : { op: r.createdAt, door: r.door ?? null, bron: r.bron, emailId: r.emailId });

  // Een periode (eerste periode, verlenging) heeft ook een bereik in datums (van, tot; null = open), om te bepalen in
  // welke periode vandaag valt. `einde` = geen periode maar een gebeurtenis (ingekort, beëindigd, …).
  const items: Array<TijdlijnItem & { einde: boolean; van: string | null; tot: string | null }> = [];
  const voegToe = (r: PeriodeRegel, titel: string, periode: string, bereik: { van: string | null; tot: string | null } | null) =>
    items.push({
      sleutel: `${r.volgnr}-${items.length}`,
      titel,
      periode,
      contractnummer: r.contractnummer,
      vastgelegd: vastgelegd(r),
      looptNu: false,
      einde: bereik === null,
      van: bereik?.van ?? null,
      tot: bereik?.tot ?? null,
    });
  const beeindigdTekst = (r: PeriodeRegel, was: string | null) => {
    const per = vastVan(r);
    if (!per) return "zonder einddatum";
    return `per ${fmt(per)}${was && was !== per ? ` (liep tot ${fmt(was)})` : ""}`;
  };

  let verlenging = 0;
  // Begin van de periode die op dat moment loopt: de start van de inzet, of de dag na het einde vóór een verlenging.
  let periodeVan: string | null = inzet.startdatum;
  // De regel van die periode. Inkorten, een einddatum vastleggen, beëindigen en weer voortzetten zijn geen nieuwe
  // periode: ze verleggen het einde van de periode die loopt.
  let periode: (typeof items)[number] | null = null;
  const verlegEinde = (tot: string | null) => {
    if (periode) periode.tot = tot;
  };
  rows.forEach((r, idx) => {
    const rVast = vastVan(r);
    if (idx === 0) {
      // De looptijd van een inzet die er al was: "tot nu toe" zolang er niets is gewijzigd; daarna heet hij naar wat hij
      // is (zie onder: "Huidige periode" als hij vandaag nog loopt, anders "Eerdere periode").
      const titel = r.soort === "start" ? "Eerste periode" : "Looptijd tot nu toe";
      const van = inzet.startdatum ? fmt(inzet.startdatum) : null;
      const tekst = rVast ? `${van ? `${van} ` : ""}t/m ${fmt(rVast)}` : `${van ? `vanaf ${van}, ` : ""}${openTekst(r)}`;
      voegToe(r, titel, tekst, { van: periodeVan, tot: rVast });
      periode = items[items.length - 1];
      if (r.beeindigd) voegToe(r, "Beëindigd", beeindigdTekst(r, null), null);
      return;
    }
    const p = rows[idx - 1];
    const pVast = vastVan(p);
    if (r.beeindigd && !p.beeindigd) {
      voegToe(r, "Beëindigd", beeindigdTekst(r, pVast), null);
      if (rVast) verlegEinde(rVast);
    } else if (p.beeindigd && !r.beeindigd) {
      // Het einde-besluit is teruggedraaid (bv. weer in dienst): de inzet loopt door.
      voegToe(r, "Weer voortgezet", totTekst(r), null);
      verlegEinde(rVast);
    } else if (pVast && (!rVast || rVast > pVast)) {
      periodeVan = dagNa(pVast);
      voegToe(r, `Verlenging ${++verlenging}`, rVast ? `${fmt(periodeVan)} t/m ${fmt(rVast)}` : `vanaf ${fmt(periodeVan)}, ${openTekst(r)}`, { van: periodeVan, tot: rVast });
      periode = items[items.length - 1];
    } else if (pVast && rVast) {
      voegToe(r, "Ingekort", `tot ${fmt(rVast)} (was ${fmt(pVast)})`, null);
      verlegEinde(rVast);
    } else if (rVast) {
      voegToe(r, "Einddatum vastgelegd", `t/m ${fmt(rVast)}`, null);
      verlegEinde(rVast);
    } else {
      voegToe(r, "Looptijd gewijzigd", openTekst(r), null);
      verlegEinde(null);
    }
  });

  // "Loopt nu": de periode waar vandaag in valt, zolang de inzet loopt. Een verlenging die al is vastgelegd maar nog
  // moet ingaan krijgt het teken pas vanaf haar eerste dag.
  if (inzetFase({ ...inzet, status: inzet.status as Parameters<typeof inzetFase>[0]["status"] }, today) === "loopt") {
    const lopend = [...items].reverse().find((i) => !i.einde && (!i.van || i.van <= today) && (!i.tot || i.tot >= today));
    if (lopend) lopend.looptNu = true;
  }
  if (rows[0].soort !== "start" && rows.length > 1) items[0].titel = items[0].looptNu ? "Huidige periode" : "Eerdere periode";
  return items.map((item) => ({ sleutel: item.sleutel, titel: item.titel, periode: item.periode, contractnummer: item.contractnummer, vastgelegd: item.vastgelegd, looptNu: item.looptNu }));
}
