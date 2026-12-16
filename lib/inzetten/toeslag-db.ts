import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { inzetten, tarieven } from "@/lib/db/schema";
import { normalizeCompanyName } from "@/lib/normalize";
import { legTariefVast, verbeterTariefregel } from "@/lib/inzetten/tarieven";
import { tariefOpDatum } from "@/lib/inzetten/tarief-stand";
import { toeslagBedrag, toeslagNaam } from "@/lib/inzetten/toeslag";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Lezer = Pick<Db, "query">;

/** Dezelfde functie, los van hoofdletters en leestekens ("BIM Coördinator" / "bim-coördinator"). */
const zelfdeFunctie = (a: string, b: string) => normalizeCompanyName(a) === normalizeCompanyName(b);

export interface ToeslagStand {
  /** Op de inzet is vastgelegd dat de toeslag niet geldt (geen apparatuur). */
  zonder: boolean;
  /** De toeslag per uur, of null als die niet te bepalen is (geen opslag op de inzet en geen tarief incl. toeslag in het contract). */
  bedrag: number | null;
  /** "ICT-toeslag", of "toeslag" als niet bekend is waarvoor. */
  naam: string;
  /** Waarvoor de toeslag is, zoals op te slaan bij de inzet ("ICT"). */
  toelichting: string | null;
}

/**
 * De toeslag van een inzet: of hij geldt en hoe hoog hij is. Het bedrag komt van de inzet ("Waarvan opslag"), anders
 * uit de tarieventabel van het contract of het bovenliggende raamcontract (de nieuwste regel per functie).
 */
export async function toeslagVanInzet(database: Lezer, inzetId: string): Promise<ToeslagStand | null> {
  const inzet = await database.query.inzetten.findFirst({
    where: eq(inzetten.id, inzetId),
    columns: { zonderToeslag: true, tariefOpslag: true, tariefOpslagToelichting: true, functie: true, contractId: true },
    with: { contract: { columns: { id: true, parentContractId: true } } },
  });
  if (!inzet) return null;
  const contractIds = [inzet.contract?.id, inzet.contract?.parentContractId].filter((x): x is string => Boolean(x));
  const rijen = contractIds.length
    ? await database.query.tarieven.findMany({
        where: and(inArray(tarieven.contractId, contractIds), isNotNull(tarieven.bedragInclToeslag)),
        orderBy: (t, { desc }) => [desc(t.geldigVanaf), desc(t.createdAt)],
      })
    : [];
  // Per functie alleen de nieuwste regel.
  const gezien = new Set<string>();
  const tabel = rijen
    .filter((r) => {
      const sleutel = normalizeCompanyName(r.functie ?? "");
      if (gezien.has(sleutel)) return false;
      gezien.add(sleutel);
      return true;
    })
    .map((r) => ({ functie: r.functie, bedrag: Number(r.bedrag), bedragInclToeslag: r.bedragInclToeslag === null ? null : Number(r.bedragInclToeslag), toelichting: r.toeslagToelichting }));
  const opslag = inzet.tariefOpslag === null ? null : Number(inzet.tariefOpslag);
  const toelichting = (opslag ? inzet.tariefOpslagToelichting : null) ?? tabel.find((t) => t.toelichting)?.toelichting ?? null;
  return {
    zonder: inzet.zonderToeslag,
    bedrag: toeslagBedrag({ opslag, functie: inzet.functie }, tabel, zelfdeFunctie),
    naam: toeslagNaam(toelichting ?? (tabel.length ? "ICT" : null)),
    toelichting,
  };
}

/**
 * Zet bij een inzet "zonder toeslag" aan of uit. Het tarief gaat per `per` met de toeslag omlaag (zonder) of omhoog
 * (met), via de tariefhistorie; tarieven die daarna al gepland staan gaan mee, zodat de keuze niet bij de volgende
 * tariefwijziging ongedaan wordt gemaakt. Een uitdrukkelijke keuze van de gebruiker, dus de verlaging is akkoord.
 */
export async function zetZonderToeslag(
  tx: Tx,
  input: { inzetId: string; zonder: boolean; per: string; today: string; door: string },
): Promise<{ gewijzigd: boolean; van: string | null; naar: string | null; per: string; toeslag: number; naam: string; gepland: Array<{ geldigVanaf: string; naar: string }>; afwijking: boolean }> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, input.inzetId), columns: { tarief: true, startdatum: true, zonderToeslag: true, functie: true } });
  if (!inzet) throw new Error("Deze inzet bestaat niet (meer).");
  const stand = await toeslagVanInzet(tx, input.inzetId);
  const naam = stand?.naam ?? "toeslag";
  if (inzet.zonderToeslag === input.zonder) return { gewijzigd: false, van: inzet.tarief, naar: inzet.tarief, per: input.per, toeslag: stand?.bedrag ?? 0, naam, gepland: [], afwijking: false };
  if (!stand?.bedrag) {
    throw new Error("De toeslag van deze inzet is niet bekend: er staat geen opslag op de inzet en het contract noemt geen tarief inclusief toeslag. Wijzig het tarief met ‘Tarief wijzigen’.");
  }
  const toeslag = stand.bedrag;
  const delta = input.zonder ? -toeslag : toeslag;
  const vlag = { zonderToeslag: input.zonder, tariefOpslag: input.zonder ? null : toeslag.toFixed(2), tariefOpslagToelichting: input.zonder ? null : (stand.toelichting ?? "ICT") };
  if (inzet.tarief === null) {
    await tx.update(inzetten).set(vlag).where(eq(inzetten.id, input.inzetId));
    return { gewijzigd: true, van: null, naar: null, per: input.per, toeslag, naam, gepland: [], afwijking: false };
  }
  const historie = await tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, input.inzetId), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] });
  const per = inzet.startdatum && input.per < inzet.startdatum ? inzet.startdatum : input.per;
  const van = tariefOpDatum(historie, inzet.startdatum, per) ?? Number(inzet.tarief).toFixed(2);
  const naar = Number(van) + delta;
  if (naar <= 0) throw new Error("Het tarief zou nul of lager worden. Wijzig het tarief met ‘Tarief wijzigen’.");
  const bron = `${input.zonder ? "Zonder" : "Met"} ${naam} (${input.door})`;
  const r = await legTariefVast(tx, { inzetId: input.inzetId, bedrag: naar, geldigVanaf: per, reden: "handmatig", bron, functie: inzet.functie, today: input.today, verlagingAkkoord: true, zelfdeDatum: "verbeter", door: input.door });
  // Tarieven die na deze datum al vaststaan (bv. het tarief van volgend jaar) gaan mee.
  const gepland: Array<{ geldigVanaf: string; naar: string }> = [];
  for (const regel of historie.filter((h) => h.geldigVanaf > r.geldigVanaf)) {
    const nieuw = Number(regel.bedrag) + delta;
    if (nieuw <= 0) continue;
    await verbeterTariefregel(tx, { regelId: regel.id, inzetId: input.inzetId, bedrag: nieuw, geldigVanaf: regel.geldigVanaf, today: input.today, verlagingAkkoord: true, door: `${input.door}, ${input.zonder ? "zonder" : "met"} ${naam}` });
    gepland.push({ geldigVanaf: regel.geldigVanaf, naar: nieuw.toFixed(2) });
  }
  await tx.update(inzetten).set(vlag).where(eq(inzetten.id, input.inzetId));
  return { gewijzigd: true, van, naar: naar.toFixed(2), per: r.geldigVanaf, toeslag, naam, gepland, afwijking: r.afwijking };
}
