import { and, eq, inArray, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { facturatiePeriodes, facturatieRegels } from "@/lib/db/schema";
import { periodesVoorJaar } from "@/lib/periods";
import { heeftEindbesluit } from "@/lib/inzetten/fase";

/** Makes sure this year's periods exist and every started period has rows for the active assignments. */
export async function ensurePeriodesEnRegels(today: string): Promise<{ periodes: number; regels: number }> {
  const jaar = Number(today.slice(0, 4));
  let nieuwePeriodes = 0;
  for (const p of periodesVoorJaar(jaar)) {
    const inserted = await db
      .insert(facturatiePeriodes)
      .values(p)
      .onConflictDoNothing({ target: [facturatiePeriodes.jaar, facturatiePeriodes.nummer] })
      .returning({ id: facturatiePeriodes.id });
    nieuwePeriodes += inserted.length;
  }
  return { periodes: nieuwePeriodes, regels: await vulRegelsVoorGestartePeriodes(today) };
}

/**
 * Looptijd van een inzet voor de facturatie (B-072, B-073, B-115): van de startdatum (zonder startdatum: de
 * aanmaakdatum) tot de einddatum, ongeacht of de status al vooruit op "beëindigd" is gezet. Een beëindigde
 * inzet zonder einddatum (bv. gaat niet door) krijgt geen nieuwe regels.
 */
export function looptijdVoorFacturatie(i: { startdatum: string | null; einddatum: string | null; einddatumType: string; status: string; createdAt: Date }): { van: string; tot: string } | null {
  const besluit = heeftEindbesluit(i.status);
  const tot = i.einddatumType === "vast" || besluit ? i.einddatum : null;
  if (besluit && !tot) return null;
  return { van: i.startdatum ?? i.createdAt.toISOString().slice(0, 10), tot: tot ?? "9999-12-31" };
}

function nogNietsAfgevinkt(r: { urenbonOntvangen: boolean; urenBon: string | null; gefactureerd: boolean; opmerking: string | null }): boolean {
  return !r.urenbonOntvangen && r.urenBon === null && !r.gefactureerd && !(r.opmerking ?? "").trim();
}

/**
 * Vult de regels van gestarte, open periodes aan voor elke inzet waarvan de looptijd de periode raakt, en
 * ruimt regels op die niet (meer) in de looptijd vallen en waar nog niets op is afgevinkt (geen urenbon,
 * niet gefactureerd, geen opmerking). Regels waar al iets op staat blijven. Geeft het aantal nieuwe regels.
 */
export async function vulRegelsVoorGestartePeriodes(today: string): Promise<number> {
  const gestart = await db.query.facturatiePeriodes.findMany({
    where: and(lte(facturatiePeriodes.startdatum, today), eq(facturatiePeriodes.status, "open")),
  });
  const alle = await db.query.inzetten.findMany({ with: { klant: true } });
  const looptijd = new Map(alle.map((i) => [i.id, looptijdVoorFacturatie(i)]));
  const raakt = (inzetId: string, p: { startdatum: string; einddatum: string }) => {
    const l = looptijd.get(inzetId);
    return Boolean(l && l.van <= p.einddatum && l.tot >= p.startdatum);
  };
  let nieuw = 0;
  for (const p of gestart) {
    for (const i of alle) {
      if (!raakt(i.id, p)) continue;
      const inserted = await db
        .insert(facturatieRegels)
        .values({
          periodeId: p.id,
          inzetId: i.id,
          waar: i.klant?.portal ?? null,
          ontvangstbonNodig: /ontvangstbon|prestatieverklaring/i.test(`${i.klant?.factuurEisen ?? ""} ${i.klant?.portal ?? ""}`),
        })
        .onConflictDoNothing({ target: [facturatieRegels.periodeId, facturatieRegels.inzetId] })
        .returning({ id: facturatieRegels.id });
      nieuw += inserted.length;
    }
  }
  // Opruimen: lege regels buiten de looptijd (gecorrigeerde start- of einddatum, inzet gaat niet door).
  if (gestart.length) {
    const regels = await db.query.facturatieRegels.findMany({ where: inArray(facturatieRegels.periodeId, gestart.map((p) => p.id)) });
    const perId = new Map(gestart.map((p) => [p.id, p]));
    const weg = regels.filter((r) => nogNietsAfgevinkt(r) && !raakt(r.inzetId, perId.get(r.periodeId)!)).map((r) => r.id);
    if (weg.length) await db.delete(facturatieRegels).where(inArray(facturatieRegels.id, weg));
  }
  return nieuw;
}
