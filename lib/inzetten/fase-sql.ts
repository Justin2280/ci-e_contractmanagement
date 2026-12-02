import { and, eq, gt, gte, inArray, isNull, lt, lte, ne, or, type SQL } from "drizzle-orm";
import { inzetten } from "@/lib/db/schema";
import { OUDE_STATUSSEN, type InzetFase } from "./fase";

/**
 * Dezelfde fasen als `inzetFase` (lib/inzetten/fase.ts), als SQL-voorwaarde op de tabel `inzetten`, zodat lijsten
 * en tellingen in de database filteren in plaats van alles op te halen. `tests/inzet-fase-sql.test.ts` legt vast
 * dat beide hetzelfde uitrekenen.
 */

/**
 * Nog geen besluit over het einde (opgeslagen status niet `beeindigd`). Dit is precies de oude verzameling
 * "lopende statussen" (actief, verlengen, in contact, contract afwachten): regels, acties, indexatie en voorstellen
 * in de Inbox blijven daarmee voor dezelfde inzetten gelden als vroeger.
 */
export function zonderEindbesluit(): SQL {
  return ne(inzetten.status, "beeindigd");
}

const besluit = () => eq(inzetten.status, "beeindigd");
/** Gestart op `datum` (of geen startdatum bekend). */
const gestartOp = (datum: string) => or(isNull(inzetten.startdatum), lte(inzetten.startdatum, datum))!;

/** De inzet heeft op `datum` de gegeven fase. */
export function faseOp(fase: InzetFase, datum: string): SQL {
  switch (fase) {
    case "beeindigd":
      return and(besluit(), or(isNull(inzetten.einddatum), lte(inzetten.einddatum, datum), gt(inzetten.startdatum, datum)))!;
    case "gepland":
      return and(zonderEindbesluit(), gt(inzetten.startdatum, datum))!;
    case "einde_verstreken":
      return and(zonderEindbesluit(), gestartOp(datum), eq(inzetten.einddatumType, "vast"), lt(inzetten.einddatum, datum))!;
    case "loopt":
      return or(
        and(zonderEindbesluit(), gestartOp(datum), or(ne(inzetten.einddatumType, "vast"), isNull(inzetten.einddatum), gte(inzetten.einddatum, datum))),
        and(besluit(), gestartOp(datum), gt(inzetten.einddatum, datum)),
      )!;
  }
}

/** Loopt op `datum` (gestart, einde niet verstreken, niet beëindigd). */
export function looptOp(datum: string): SQL {
  return faseOp("loopt", datum);
}

/** Niet beëindigd op `datum`: gepland, loopt of einde verstreken ("Actueel"). */
export function nietBeeindigdOp(datum: string): SQL {
  return or(zonderEindbesluit(), and(gestartOp(datum), gt(inzetten.einddatum, datum)))!;
}

/** Geen contract gekoppeld en niet beëindigd op `datum`. */
export function contractOntbreektOp(datum: string): SQL {
  return and(isNull(inzetten.contractId), nietBeeindigdOp(datum))!;
}

/** Inzetten die nog op een oude status ("In contact", "Verlengen") staan en dus nagelopen moeten worden. */
export function oudeStatusNalopenSql(): SQL {
  return inArray(inzetten.status, [...OUDE_STATUSSEN]);
}
