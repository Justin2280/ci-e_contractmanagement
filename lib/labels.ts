import { fmtDateShort } from "@/lib/format";

export const CONTRACT_SOORT_LABELS: Record<string, string> = {
  raamovereenkomst: "Raamovereenkomst",
  nadere_overeenkomst: "Nadere overeenkomst",
  overeenkomst_van_opdracht: "Overeenkomst van opdracht",
  inhuur: "Inhuur / werkopdracht",
  tarievenbrief: "Tarievenbrief",
  verlenging: "Verlenging",
  overig: "Overig",
};

export const INDEXATIE_LABELS: Record<string, string> = {
  onbekend: "Onbekend",
  geen: "Geen",
  vast: "Vaste prijzen",
  jaarlijks_cbs: "Jaarlijks (CBS/index)",
  jaarlijks_overleg: "Jaarlijks in overleg",
};

export const INDEXATIE_WIJZE_LABELS: Record<string, string> = {
  vooraf: "Vooraf (nieuw tarief per indexatiemoment)",
  achteraf_correctie: "Achteraf (aanvragen zodra CBS-cijfers bekend zijn, verrekenen via correctie)",
};

export const EINDDATUM_TYPE_LABELS: Record<string, string> = {
  vast: "Vaste datum",
  ntb: "N.t.b.",
  onbepaald: "Onbepaald",
  einde_opdracht: "Tot einde opdracht",
};

/**
 * Labels van actiesoorten. "Overeenkomst opvragen" heet in de UI ook "Contract opvragen": het is dezelfde vraag
 * (3D-D8); de databasewaarde blijft bestaan. De actie "indexatie_verwerken" heet "Correctiefactuur indexatie", zodat
 * hij niet verward wordt met de knop "Indexatie verwerken" (3D-W2).
 */
export const ACTIE_SOORT_LABELS: Record<string, string> = {
  verlenging_uitvragen: "Verlenging uitvragen",
  einddatum_controleren: "Einddatum controleren",
  indexatie_aanvragen: "Indexatie aanvragen",
  contract_opvragen: "Contract opvragen",
  opzegtermijn_let_op: "Opzegtermijn nadert",
  urenbon_opvragen: "Urenbon opvragen",
  review_extractie: "Extractie beoordelen",
  handmatig: "Handmatig",
  einde_beoordelen: "Einde beoordelen",
  indexatie_verwerken: "Correctiefactuur indexatie",
  indexatie_voorstellen: "Tariefverhoging voorstellen",
  overeenkomst_opvragen: "Contract opvragen",
  tevredenheid_medewerker: "Klanttevredenheid medewerker",
  tevredenheid_jaarlijks: "Klanttevredenheid jaarlijks",
};

export const ENQUETE_STATUS_LABELS: Record<string, string> = {
  klaar: "Klaar om te versturen",
  verstuurd: "Verstuurd",
  ingevuld: "Ingevuld",
  andere_persoon: "Andere persoon genoemd",
  geen_reactie: "Geen reactie",
  overgeslagen: "Overgeslagen",
};

export const ENQUETE_SOORT_LABELS: Record<string, string> = {
  medewerker: "Medewerker",
  jaarlijks: "Jaarlijks",
};

export const KLANT_SOORT_LABELS: Record<string, string> = {
  aannemer: "Aannemer",
  bouwcombinatie: "Bouwcombinatie",
  ingenieursbureau: "Ingenieursbureau",
  detacheerder: "Detacheerder / intermediair",
  overig: "Overig",
};

export const CONTRACT_STATUS_LABELS: Record<string, string> = {
  concept: "Concept",
  actief: "Actief",
  verlopen: "Verlopen",
  beeindigd: "Beëindigd",
};

export const TARIEF_REDEN_LABELS: Record<string, string> = {
  initieel: "Begintarief",
  indexatie: "Indexatie",
  verlenging: "Verlenging",
  handmatig: "Handmatig gewijzigd",
};

/** Label uit een lijst, met een nette terugval als de waarde onbekend is (nooit de ruwe code met underscores). */
export function label(lijst: Record<string, string>, waarde: string | null | undefined, leeg = "—"): string {
  if (!waarde) return leeg;
  const l = lijst[waarde];
  if (l) return l;
  const tekst = waarde.replace(/_/g, " ");
  return tekst[0].toUpperCase() + tekst.slice(1);
}

/** Einde van een inzet of contract in woorden: de datum bij een vaste einddatum, anders "Tot einde opdracht", "N.t.b." enz. */
export function eindeTekst(einddatumType: string | null | undefined, einddatum: string | null | undefined, fmt: (d: string) => string): string {
  if (einddatumType === "vast" || (!einddatumType && einddatum)) return einddatum ? fmt(einddatum) : "—";
  return label(EINDDATUM_TYPE_LABELS, einddatumType);
}

const MAANDEN_NL = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/** Een jaarlijkse datum "MM-DD" in woorden: "07-01" → "1 juli". Onleesbaar blijft zoals het is. */
export function maandDagTekst(waarde: string | null | undefined): string {
  const m = String(waarde ?? "").match(/^(\d{2})-(\d{2})$/);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return waarde ? String(waarde) : "—";
  return `${Number(m[2])} ${MAANDEN_NL[Number(m[1]) - 1]}`;
}

/** Enkelvoud of meervoud: aantal(1, "inzet", "inzetten") = "1 inzet", aantal(3, …) = "3 inzetten". */
export function aantal(n: number, enkel: string, meer: string): string {
  return `${n} ${n === 1 ? enkel : meer}`;
}

/**
 * Het einde kort, voor achter een inzet in een keuzelijst of melding: "tot 16-01-2027", "tot einde opdracht",
 * "einde n.t.b.", "onbepaald". Nooit de ruwe waarde ("einde_opdracht") of een ISO-datum.
 */
export function eindeKort(einddatumType: string | null | undefined, einddatum: string | null | undefined): string {
  if (einddatum && (einddatumType === "vast" || !einddatumType)) return `tot ${fmtDateShort(einddatum)}`;
  if (einddatumType === "einde_opdracht") return "tot einde opdracht";
  if (einddatumType === "ntb") return "einde n.t.b.";
  if (einddatumType === "vast" || !einddatumType) return "einddatum onbekend";
  return label(EINDDATUM_TYPE_LABELS, einddatumType).toLowerCase();
}
