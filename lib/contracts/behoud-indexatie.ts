import { kwartaalUitToelichting } from "@/lib/indexatie/kwartaal";

interface HuidigContract {
  indexatie?: string | null;
  indexatieWijze?: string | null;
  indexatieToelichting?: string | null;
}

interface NieuweWaarden {
  indexatieToelichting?: string | null;
  indexatieKwartaal?: number | null;
}

/**
 * Een beoordeling van een mail of contract die op een bestaand contract wordt toegepast, mag de
 * indexatie-afspraken niet terugzetten naar wat het model of het formulier als standaard geeft:
 * - de wijze (vooraf/achteraf) en het aanvraagmoment bepaalt het model niet; "vooraf" is daar de standaardwaarde;
 * - "onbekend" overschrijft geen bekende indexatiesoort;
 * - een toelichting zonder kwartaal vervangt geen toelichting waaruit het CBS-kwartaal volgt.
 * Past `patch` aan en geeft de sleutels terug die zijn behouden.
 */
export function behoudIndexatieInstellingen(patch: Record<string, unknown>, current: HuidigContract | null | undefined, nieuw: NieuweWaarden): string[] {
  const behouden: string[] = [];
  if (!current) return behouden;
  const behoud = (key: string) => {
    if (key in patch) {
      delete patch[key];
      behouden.push(key);
    }
  };
  if (patch.indexatieWijze === "vooraf" && (current.indexatieWijze ?? "vooraf") !== "vooraf") behoud("indexatieWijze");
  if (patch.indexatie === "onbekend" && current.indexatie && current.indexatie !== "onbekend") behoud("indexatie");
  if (current.indexatieToelichting && kwartaalUitToelichting(current.indexatieToelichting) !== null && kwartaalUitToelichting(nieuw.indexatieToelichting) === null && !nieuw.indexatieKwartaal) {
    behoud("indexatieToelichting");
  }
  return behouden;
}

/** Velden van een contract die een beoordeling op een bestaand contract niet stilletjes mag overschrijven (B-068). */
export const BESCHERMDE_CONTRACTVELDEN = [
  "titel",
  "startdatum",
  "einddatum",
  "einddatumType",
  "getekendOp",
  "samenvatting",
  "opzegtermijnDagen",
  "opzegtermijnToelichting",
  "verlengingAfspraak",
  "intermediair",
  "eindklant",
  "indexatie",
  "indexatieMoment",
  "indexatieToelichting",
  "indexatieWijze",
  "indexatieAanvraagMoment",
  "indexatieKwartaal",
  "betalingstermijnDagen",
  "facturatieFrequentie",
  "factuurEisen",
  "projectId",
  "parentContractId",
  "parentContractnummerTekst",
  "pdfBijlageId",
  "bronEmailId",
] as const;

export const CONTRACTVELD_LABELS: Record<string, string> = {
  titel: "Titel",
  startdatum: "Startdatum",
  einddatum: "Einddatum",
  einddatumType: "Soort einddatum",
  getekendOp: "Getekend op",
  samenvatting: "Samenvatting",
  opzegtermijnDagen: "Opzegtermijn (dagen)",
  opzegtermijnToelichting: "Opzegtermijn toelichting",
  verlengingAfspraak: "Verlengingsafspraak",
  intermediair: "Intermediair",
  eindklant: "Eindklant",
  indexatie: "Indexatie",
  indexatieMoment: "Indexatiemoment",
  indexatieToelichting: "Indexatie toelichting",
  indexatieWijze: "Indexatiewijze",
  indexatieAanvraagMoment: "Indexatie aanvraagmoment",
  indexatieKwartaal: "CBS-kwartaal",
  betalingstermijnDagen: "Betalingstermijn (dagen)",
  facturatieFrequentie: "Facturatiefrequentie",
  factuurEisen: "Factuureisen",
  projectId: "Project",
  parentContractId: "Bovenliggend contract",
  parentContractnummerTekst: "Nummer bovenliggend contract",
  pdfBijlageId: "PDF-document",
  bronEmailId: "Bronmail",
};

/** Velden die een tarievenbrief/verlenging wél bijwerkt: wat erin staat. */
const TARIEFDOCUMENT_VELDEN = new Set<string>(["einddatum", "einddatumType"]);

function isLeeg(veld: string, waarde: unknown, current: Record<string, unknown>): boolean {
  if (waarde === null || waarde === undefined || waarde === "") return true;
  if (veld === "indexatie") return waarde === "onbekend";
  if (veld === "indexatieWijze") return waarde === "vooraf";
  // "vast" zonder einddatum is de standaardwaarde: nog niets bekend.
  if (veld === "einddatumType") return waarde === "vast" && !current.einddatum;
  return false;
}

function gelijk(a: unknown, b: unknown): boolean {
  const leeg = (x: unknown) => x === null || x === undefined || x === "";
  if (leeg(a) && leeg(b)) return true;
  return String(a) === String(b);
}

export interface ContractWijziging {
  veld: string;
  nu: unknown;
  wordt: unknown;
}

/**
 * Bescherming van een bestaand contract bij goedkeuren (B-068). Uit `patch` (de waarden uit het
 * beoordeelscherm) blijft alleen over:
 * - een veld dat nu leeg is (aanvullen), behalve bij een tarievenbrief/verlenging;
 * - bij een tarievenbrief/verlenging: einddatum en soort einddatum (wat erin staat);
 * - een veld dat de beoordelaar expliciet heeft aangepast (`overschrijven`).
 * Nummer en status gaan er altijd uit: het nummer van het bestaande contract blijft (de aanroeper
 * voegt een ander nummer als alternatief toe) en een beëindigd/verlopen contract wordt niet vanzelf
 * actief (alleen "concept" wordt "actief"). Daarna geldt `behoudIndexatieInstellingen` voor de niet
 * expliciet aangepaste velden. Past `patch` aan en geeft de wijzigingen ("nu → wordt") en de niet
 * overgenomen waarden uit het document terug.
 */
export function beschermBestaandContract(
  patch: Record<string, unknown>,
  current: Record<string, unknown>,
  opts: { isTariefdocument: boolean; overschrijven?: string[]; indexatieToelichting?: string | null; indexatieKwartaal?: number | null },
): { wijzigingen: ContractWijziging[]; nietOvergenomen: ContractWijziging[] } {
  const overschrijven = new Set(opts.overschrijven ?? []);
  const nietOvergenomen: ContractWijziging[] = [];
  delete patch.nummer;
  if (current.status !== "concept") delete patch.status;
  for (const veld of BESCHERMDE_CONTRACTVELDEN) {
    if (!(veld in patch) || overschrijven.has(veld)) continue;
    if (opts.isTariefdocument ? TARIEFDOCUMENT_VELDEN.has(veld) : isLeeg(veld, current[veld], current)) continue;
    if (!isLeeg(veld, patch[veld], current) && !gelijk(patch[veld], current[veld])) nietOvergenomen.push({ veld, nu: current[veld], wordt: patch[veld] });
    delete patch[veld];
  }
  const vrij: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) if (!overschrijven.has(k)) vrij[k] = patch[k];
  behoudIndexatieInstellingen(vrij, current as HuidigContract, { indexatieToelichting: opts.indexatieToelichting, indexatieKwartaal: opts.indexatieKwartaal });
  for (const k of Object.keys(patch)) if (!overschrijven.has(k) && !(k in vrij)) delete patch[k];
  const wijzigingen = BESCHERMDE_CONTRACTVELDEN.filter((v) => v in patch && !gelijk(patch[v], current[v])).map((veld) => ({ veld, nu: current[veld], wordt: patch[veld] }));
  return { wijzigingen, nietOvergenomen };
}
