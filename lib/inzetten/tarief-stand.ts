/**
 * Rekenregels van het tarief via de historie (B1), zonder database: ook bruikbaar in het venster "Tarief wijzigen".
 */

export type TariefRij = { bedrag: string; geldigVanaf: string; reden: string; createdAt: Date };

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

export const centen = (v: string | number) => Number(v).toFixed(2);

/** Wat de kopie op de inzet volgens de historie hoort te zijn: het tarief dat vandaag geldt, of (start in de toekomst) het eerste. */
export function verwachtUitHistorie(rows: TariefRij[], startdatum: string | null, today: string): { bedrag: string; geldigVanaf: string } | null {
  const h = standUitHistorie(rows, startdatum, today);
  const r = h.stand ?? h.eerste;
  return r ? { bedrag: centen(r.bedrag), geldigVanaf: r.geldigVanaf } : null;
}

export type TariefKopie = { tarief: string | null; tariefGeldigVanaf: string | null; startdatum: string | null };

/**
 * Hoe de kopie op de inzet zich verhoudt tot de historie:
 * - `klopt`: hetzelfde bedrag (of nog geen historie, maar die komt er: de beginregel volgt uit de kopie);
 * - `gaat_in`: de kopie klopte op haar eigen ingangsdatum en sindsdien is alleen een gepland tarief ingegaan. Dat is
 *   geen afwijking: de dagelijkse run zet het op die datum op de inzet;
 * - `afwijking`: de kopie wijkt af van de historie (of er is geen historie en ook geen datum om een beginregel aan te
 *   hangen). Wordt door niets automatisch gelijkgetrokken.
 */
export type TariefControle =
  | { soort: "klopt" }
  | { soort: "gaat_in"; verwacht: { bedrag: string; geldigVanaf: string } }
  | { soort: "afwijking"; verwacht: { bedrag: string; geldigVanaf: string } | null };

/**
 * Datum voor de beginregel als het oorspronkelijke tarief van de inzet nog niet in de historie staat (B-100), anders null:
 * - geen historie: "tarief geldig vanaf", anders de startdatum;
 * - wel historie, maar die gaat nog helemaal in de toekomst in (bv. alleen een gepland tarief) en dus ook pas ná
 *   "tarief geldig vanaf": die datum. Geldt er vandaag al een regel uit de historie, dan komt er geen beginregel: een
 *   tarief op de inzet dat ouder is dan die regel is een afwijking die een mens naloopt, en een beginregel zou hem
 *   anders als "gepland tarief dat ingaat" laten doorgaan.
 * Een beginregel neemt het tarief van de inzet over en verandert dus geen tarief.
 */
export function beginregelDatum(inzet: TariefKopie, rows: TariefRij[], today: string): string | null {
  if (inzet.tarief === null) return null;
  if (!rows.length) return inzet.tariefGeldigVanaf ?? inzet.startdatum;
  const d = inzet.tariefGeldigVanaf;
  return d && !standUitHistorie(rows, inzet.startdatum, d > today ? d : today).stand ? d : null;
}

export function controleerKopie(inzet: TariefKopie, rows: TariefRij[], today: string): TariefControle {
  // Een ontbrekende beginregel komt er vanzelf (dagelijkse run, openen van de inzet, volgende wijziging): reken ermee.
  const begin = beginregelDatum(inzet, rows, today);
  if (begin) rows = [...rows, { bedrag: inzet.tarief!, geldigVanaf: begin, reden: "initieel", createdAt: new Date(0) }];
  if (!rows.length) {
    if (inzet.tarief === null) return { soort: "klopt" };
    return { soort: "afwijking", verwacht: null };
  }
  const verwacht = verwachtUitHistorie(rows, inzet.startdatum, today)!;
  if (inzet.tarief !== null && centen(inzet.tarief) === verwacht.bedrag) return { soort: "klopt" };
  const sinds = kopieSinds(inzet, rows);
  if (inzet.tarief !== null && sinds && verwacht.geldigVanaf > sinds) {
    // Klopte de kopie op haar eigen ingangsdatum precies met de historie? Dan is daarna alleen de tijd verstreken.
    const toen = verwachtUitHistorie(rows, inzet.startdatum, sinds);
    if (toen && toen.bedrag === centen(inzet.tarief) && toen.geldigVanaf === sinds) return { soort: "gaat_in", verwacht };
  }
  return { soort: "afwijking", verwacht };
}

/**
 * Sinds wanneer het tarief op de inzet geldt. Staat er geen "tarief geldig vanaf" op de inzet (bv. na een Excel-import),
 * dan geldt het sinds het begin: de datum van de eerste historieregel, mits die hetzelfde bedrag heeft. Zo gaat een
 * gepland tarief ook bij zo'n inzet op zijn datum in.
 */
function kopieSinds(inzet: TariefKopie, rows: TariefRij[]): string | null {
  if (inzet.tariefGeldigVanaf) return inzet.tariefGeldigVanaf;
  if (inzet.tarief === null) return null;
  const eerste = standUitHistorie(rows, inzet.startdatum, "0000-01-01").eerste;
  return eerste && centen(eerste.bedrag) === centen(inzet.tarief) ? eerste.geldigVanaf : null;
}

/**
 * Gaat het tarief omlaag doordat de historie wijzigt (bv. de tarieventabel uit een werkopdracht)? Vergelijkt wat er
 * vóór en na de wijziging geldt op vandaag en op elke latere ingangsdatum, en geeft de eerste verlaging terug.
 * Oudere regels die alleen het verleden aanvullen tellen niet: het gaat om wat nu en straks wordt gerekend.
 */
export function verlagingDoorHistorie(
  kopie: string | null,
  voor: TariefRij[],
  na: TariefRij[],
  startdatum: string | null,
  today: string,
): { van: string; naar: string; per: string } | null {
  const datums = [today, ...new Set(na.map((r) => r.geldigVanaf).filter((d) => d > today))].sort();
  for (const d of datums) {
    const was = verwachtUitHistorie(voor, startdatum, d)?.bedrag ?? (kopie === null ? null : centen(kopie));
    const wordt = verwachtUitHistorie(na, startdatum, d)?.bedrag ?? null;
    if (was !== null && wordt !== null && Number(wordt) < Number(was)) return { van: was, naar: wordt, per: d };
  }
  return null;
}

/** Het tarief dat volgens de historie op `datum` geldt (null als er dan nog geen tarief was). */
export function tariefOpDatum(rows: TariefRij[], startdatum: string | null, datum: string): string | null {
  const s = standUitHistorie(rows, startdatum, datum).stand;
  return s ? centen(s.bedrag) : null;
}

/** De datum waarop "Tarief op de inzet klopt" het tarief van de inzet vastlegt, zodat de historie daarna hetzelfde zegt. */
export function kopieKloptDatum(inzet: TariefKopie, verwacht: { geldigVanaf: string } | null, today: string): string | null {
  if (inzet.tarief === null) return null;
  let d = inzet.tariefGeldigVanaf ?? inzet.startdatum ?? today;
  // Een "geldig vanaf" in de toekomst (het oude formulier liet die meteen gelden): het tarief geldt nu, dus per vandaag.
  if (d > today) d = today;
  // Er geldt volgens de historie al een nieuwere regel: die regel is dan degene die niet klopt.
  if (verwacht && verwacht.geldigVanaf > d && verwacht.geldigVanaf <= today) d = verwacht.geldigVanaf;
  if (inzet.startdatum && d < inzet.startdatum) d = inzet.startdatum;
  return d;
}
