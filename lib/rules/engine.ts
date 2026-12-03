import { addDays, addMonths, differenceInCalendarDays, parseISO } from "date-fns";
import { correctieTekst, periodeVoorDatum } from "@/lib/periods";
import { normaliseerMaandDag, type Settings } from "@/lib/settings-schema";
import { toIsoDate } from "@/lib/format";
import { heeftEindbesluit } from "@/lib/inzetten/fase";
import { bedragNl, datumNl, isoDatumsNaarNl } from "./tekst";

/**
 * Pure rules engine: given the current state it returns the actions that
 * should exist. Persisting/deduplicating happens in run.ts. No I/O here so
 * it is easy to unit-test.
 */

export type ActieSoort =
  | "verlenging_uitvragen"
  | "einddatum_controleren"
  | "indexatie_aanvragen"
  | "contract_opvragen"
  | "einde_beoordelen"
  | "indexatie_voorstellen"
  | "overeenkomst_opvragen";

export interface RegelInzet {
  id: string;
  medewerkerId: string;
  medewerkerNaam: string;
  klantNaam: string | null;
  projectNaam: string | null;
  status: string;
  startdatum: string | null;
  einddatum: string | null;
  einddatumType: string;
  contractId: string | null;
  contractnummerTekst: string | null;
  actiehouderUserId: string | null;
  tarief?: number | null;
  /** Laatste tariefwijziging (uit de tariefhistorie, anders tariefGeldigVanaf of startdatum). */
  laatsteTariefwijziging?: string | null;
  /** Startdatum is nog een principe-afspraak; de bewaking wacht dan tot die datum nadert. */
  startdatumVoorlopig?: boolean;
  contract: {
    id: string;
    nummer: string;
    indexatie: string;
    indexatieMoment: string | null;
    /** vooraf (default) of achteraf_correctie (Mobilis: aanvragen zodra CBS-cijfers bekend zijn, verrekenen via correctie). */
    indexatieWijze?: "vooraf" | "achteraf_correctie" | null;
    indexatieAanvraagMoment?: string | null;
    indexatieToelichting?: string | null;
    /** CBS-kwartaal dat voor dit contract geldt (uit contract/clausule); leeg = 2. */
    indexatieKwartaal?: number | null;
    startdatum?: string | null;
    /** Startdatum van het contract dat de indexatie-afspraak draagt (raamcontract); daarop rust de "eerste jaar"-check. */
    indexatieStartdatum?: string | null;
    /** Contract dat de indexatie-afspraak draagt (het raam-/regiecontract als die geërfd is); daar hoort de aanvraag bij. */
    indexatieContractId?: string | null;
    indexatieContractNummer?: string | null;
    opzegtermijnDagen: number | null;
    reviewStatus: string;
    heeftDocument: boolean;
    /** Einddatum van het (effectieve) contract, om te melden als ook het contract verlopen is. */
    einddatum?: string | null;
  } | null;
}

export interface RegelInput {
  today: string;
  inzetten: RegelInzet[];
  settings: Settings;
  /** Actueel CBS-cijfer (reeks 7112, 2e kwartaal) om in omschrijvingen mee te geven; null als niet beschikbaar. */
  cbs?: { tekst: string; percentage: number } | null;
  /** CBS-cijfers per kwartaal (1–4) van het lopende jaar, voor contracten met een afwijkend kwartaal. */
  cbsPerKwartaal?: Partial<Record<number, { tekst: string; percentage: number } | null>>;
}

export interface ActieVoorstel {
  soort: ActieSoort;
  titel: string;
  omschrijving: string;
  vervaldatum: string;
  dedupeKey: string;
  inzetId?: string;
  contractId?: string;
  medewerkerId?: string;
  toegewezenUserId?: string | null;
  /**
   * Een eerder afgeronde aanvraag met deze sleutel weer openzetten als hij aantoonbaar niet af is: een deel van de
   * inzetten is verwerkt en de rest nog niet, of er kwam na het afronden een te indexeren inzet bij (`inzetIds`).
   */
  heropenen?: { deelsVerwerkt: boolean; inzetIds: string[] };
}

function daysBetween(a: string, b: string): number {
  return differenceInCalendarDays(parseISO(b), parseISO(a));
}

function laterOf(a: string, b: string): string {
  return a > b ? a : b;
}

function quarterOf(iso: string): { jaar: number; q: number; start: string } {
  const d = parseISO(iso);
  const q = Math.floor(d.getMonth() / 3) + 1;
  return { jaar: d.getFullYear(), q, start: toIsoDate(new Date(d.getFullYear(), (q - 1) * 3, 1)) };
}

/** Hele maanden tussen twee ISO-datums. */
function maandenTussen(van: string, tot: string): number {
  const a = parseISO(van);
  const b = parseISO(tot);
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m -= 1;
  return m;
}

/** Eerstvolgende jaarlijkse "verjaardag" van `datum` op of na `today`, minimaal `naMaanden` erna. */
function volgendeVerjaardag(datum: string, today: string, naMaanden: number): string {
  let kandidaat = addMonths(parseISO(datum), naMaanden);
  for (let guard = 0; guard < 50 && toIsoDate(kandidaat) < today; guard++) kandidaat = addMonths(kandidaat, 12);
  return toIsoDate(kandidaat);
}

/** Een opgeslagen "MM-DD" dat niet leeg is maar ook geen bestaande datum (bv. "31-12" in dag-maand-volgorde). */
export function indexatieMomentOngeldig(moment: string | null | undefined): boolean {
  return Boolean(moment && moment.trim()) && normaliseerMaandDag(moment) === null;
}

/** Geldige "MM-DD" (29 februari → 28 februari), anders de terugvalwaarde; de engine gooit nooit op oude data. */
export function geldigeMaandDag(moment: string | null | undefined, terugval: string): string {
  return normaliseerMaandDag(moment) ?? normaliseerMaandDag(terugval) ?? "01-01";
}

/**
 * Voert één stap van de engine uit voor één inzet of contract; een fout (bv. een onleesbare datum uit oude data) wordt
 * gelogd en slaat alleen dat ene item over, zodat de rest van de acties gewoon ontstaat.
 */
function perItem(wat: string, stap: () => void) {
  try {
    stap();
  } catch (err) {
    console.error(`Regels-engine: ${wat} overgeslagen`, err);
  }
}

/** Next indexation moment (MM-DD) on or after today. */
export function volgendIndexatieMoment(today: string, moment: string | null): string {
  const mmdd = geldigeMaandDag(moment, "01-01");
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-${mmdd}`;
  return thisYear >= today ? thisYear : `${year + 1}-${mmdd}`;
}

export function evalueerRegels(input: RegelInput): ActieVoorstel[] {
  const { today, settings } = input;
  const out: ActieVoorstel[] = [];
  // Alles zonder vastgelegd einde (A2: de oude statussen verlengen/in contact/contract afwachten tellen als actief).
  const lopend = input.inzetten.filter((i) => !heeftEindbesluit(i.status));
  // Nog niet begonnen inzetten met een voorlopige startdatum: geen verlengings-/indexatievragen.
  const nogNietGestart = (i: RegelInzet) => Boolean(i.startdatumVoorlopig && i.startdatum && i.startdatum > today);

  // 1. Verlenging uitvragen (vaste einddatum nadert; een verstreken einddatum valt onder regel 6)
  for (const i of lopend) perItem(`verlenging ${i.id}`, () => {
    if (i.einddatumType !== "vast" || !i.einddatum || nogNietGestart(i)) return;
    const dagenTotEinde = daysBetween(today, i.einddatum);
    const opzeg = i.contract?.opzegtermijnDagen ?? 0;
    // Een lange opzegtermijn haalt de vraag naar voren: altijd minstens twee weken vóór de opzegdatum.
    const voorloop = Math.max(settings.verlengingDagenVooraf, opzeg + 14);
    if (dagenTotEinde > voorloop || dagenTotEinde < 0) return;
    const uiterlijk = toIsoDate(addDays(parseISO(i.einddatum), -Math.max(opzeg, 14)));
    const wie = `${i.medewerkerNaam} bij ${i.klantNaam ?? "?"}${i.projectNaam ? ` (${i.projectNaam})` : ""}`;
    const opzegZin = !opzeg
      ? ""
      : uiterlijk >= today
        ? ` Opzegtermijn ${opzeg} dagen: uiterlijk ${datumNl(uiterlijk)} duidelijkheid.`
        : ` Opzegtermijn ${opzeg} dagen: de opzegdatum is al verstreken; zo snel mogelijk duidelijkheid.`;
    out.push({
      soort: "verlenging_uitvragen",
      titel: `Verlenging uitvragen: ${wie}`,
      // Geen "over N dagen" in de opgeslagen tekst: dat klopt alleen op de dag zelf. Het scherm rekent het uit (`toelichtingVoorWeergave`).
      omschrijving: `Inzet eindigt op ${datumNl(i.einddatum)}.${opzegZin}`,
      vervaldatum: laterOf(today, uiterlijk),
      dedupeKey: `verlenging_uitvragen:${i.id}:${i.einddatum}`,
      inzetId: i.id,
      contractId: i.contractId ?? undefined,
      medewerkerId: i.medewerkerId,
      toegewezenUserId: i.actiehouderUserId,
    });
  });

  // 6. Einde beoordelen: de vaste einddatum is verstreken maar de inzet staat nog op lopend.
  // Er wordt nooit automatisch beëindigd; iemand beslist (beëindigen per einddatum / andere datum / verlengen).
  // Loopt er nog een verlengingsverzoek (regel 1) voor dezelfde einddatum, dan neemt de run dat als de plek
  // om te beslissen en wordt deze actie niet apart aangemaakt.
  for (const i of lopend) perItem(`einde ${i.id}`, () => {
    if (i.einddatumType !== "vast" || !i.einddatum || nogNietGestart(i)) return;
    if (daysBetween(today, i.einddatum) >= 0) return;
    const wie = `${i.medewerkerNaam} bij ${i.klantNaam ?? "?"}${i.projectNaam ? ` (${i.projectNaam})` : ""}`;
    const contractVerlopen = i.contract?.einddatum && i.contract.einddatum < today ? ` Ook het contract ${i.contract.nummer} liep af op ${datumNl(i.contract.einddatum)}.` : "";
    out.push({
      soort: "einde_beoordelen",
      titel: `Einde beoordelen: ${wie}`,
      omschrijving: `De inzet liep tot ${datumNl(i.einddatum)} en staat nog op lopend. Beëindigen per die datum, per een andere datum, of verlengen?${contractVerlopen}`,
      vervaldatum: laterOf(today, toIsoDate(addDays(parseISO(i.einddatum), settings.eindeBeoordelenDagenNa))),
      dedupeKey: `einde_beoordelen:${i.id}:${i.einddatum}`,
      inzetId: i.id,
      contractId: i.contractId ?? undefined,
      medewerkerId: i.medewerkerId,
      toegewezenUserId: i.actiehouderUserId,
    });
  });

  // 2. Einddatum controleren (onbepaald / n.t.b. / einde opdracht): elk kwartaal
  if (settings.einddatumControleKwartaal) {
    const { jaar, q, start } = quarterOf(today);
    for (const i of lopend) perItem(`kwartaalcheck ${i.id}`, () => {
      // Een inzet die pas in dit kwartaal is begonnen (of nog moet beginnen) hoeft nog niet nagelopen te worden;
      // anders staat er meteen een controle "over tijd" met een datum van vóór de start.
      if (i.einddatumType === "vast" || nogNietGestart(i) || (i.startdatum && i.startdatum > start)) return;
      out.push({
        soort: "einddatum_controleren",
        titel: `Einddatum controleren: ${i.medewerkerNaam} bij ${i.klantNaam ?? "?"}`,
        omschrijving: `Inzet zonder vaste einddatum (${i.einddatumType}). Kwartaalcheck: loopt dit nog en is er zicht op een einde of verlenging?`,
        vervaldatum: toIsoDate(addDays(parseISO(start), 14)),
        dedupeKey: `einddatum_controleren:${i.id}:${jaar}Q${q}`,
        inzetId: i.id,
        contractId: i.contractId ?? undefined,
        medewerkerId: i.medewerkerId,
        toegewezenUserId: i.actiehouderUserId,
      });
    });
  }

  // 3. Indexatie aanvragen (per contract met jaarlijkse indexatie)
  const perContract = new Map<string, RegelInzet[]>();
  for (const i of lopend) {
    if (!i.contract) continue;
    if (!["jaarlijks_cbs", "jaarlijks_overleg"].includes(i.contract.indexatie)) continue;
    const key = i.contract.indexatieContractId ?? i.contract.id;
    perContract.set(key, [...(perContract.get(key) ?? []), i]);
  }
  for (const [contractId, lopendeList] of perContract) perItem(`indexatie ${contractId}`, () => {
    const list = lopendeList;
    const c = { ...list[0].contract!, nummer: list[0].contract!.indexatieContractNummer ?? list[0].contract!.nummer };
    const namen = Array.from(new Set(list.map((i) => i.medewerkerNaam))).join(", ");
    const formule = c.indexatie === "jaarlijks_cbs" ? "indexformule" : "in overleg";
    if ((c.indexatieWijze ?? "vooraf") === "achteraf_correctie") {
      // Achteraf: het indexatiejaar is het lopende jaar; aanvragen zodra de CBS-cijfers bekend zijn
      // (aanvraagmoment), met terugwerkende kracht vanaf het indexatiemoment (meestal 1 januari).
      const jaar = Number(today.slice(0, 4));
      const bronStart = c.indexatieStartdatum ?? c.startdatum;
      const startJaar = bronStart ? Number(bronStart.slice(0, 4)) : null;
      if (startJaar !== null && jaar <= startJaar) return; // eerste jaar: tarief staat vast
      const mmdd = geldigeMaandDag(c.indexatieAanvraagMoment, geldigeMaandDag(settings.indexatieAchterafAanvraagMoment, "09-15"));
      const aanvraagdatum = `${jaar}-${mmdd}`;
      // Bij een CBS-reeks bepaalt de publicatie van het cijfer het moment (zie hieronder); alleen bij "in overleg"
      // (geen reeks om op te wachten) geldt de vaste aanvraagdatum.
      if (c.indexatie !== "jaarlijks_cbs" && daysBetween(today, aanvraagdatum) > 7) return;
      const momentMmdd = geldigeMaandDag(c.indexatieMoment, "01-01");
      // Te indexeren: tarief op prijspeil van vóór het indexatiemoment (laatste tariefwijziging ervoor) én
      // gestart vóór dat moment. Wie in het jaar zelf startte heeft al het actuele prijspeil (Mobilis 2023:
      // Broek en Schenk niet geïndexeerd); wie al is geïndexeerd valt weg zodra het tarief is verwerkt.
      const indexatiemoment = `${jaar}-${momentMmdd.slice(0, 2)}-${momentMmdd.slice(3)}`;
      // Ook wie onder een nadere overeenkomst valt die pas dit jaar startte: alleen díe inzet valt af (B-041).
      const ditJaarGestart = list.filter((i) => (i.startdatum && i.startdatum >= indexatiemoment) || (i.contract?.startdatum && i.contract.startdatum >= indexatiemoment));
      const alGeindexeerd = list.filter((i) => !ditJaarGestart.includes(i) && i.laatsteTariefwijziging && i.laatsteTariefwijziging >= indexatiemoment);
      const teIndexeren = list.filter((i) => !ditJaarGestart.includes(i) && !alGeindexeerd.includes(i));
      if (teIndexeren.length === 0) return;
      const anker = teIndexeren[0];
      const c0 = correctieTekst(today);
      const correctie = { tm: isoDatumsNaarNl(c0.tm), vanaf: isoDatumsNaarNl(c0.vanaf) };
      const peilOud = `${momentMmdd.slice(3)}-${momentMmdd.slice(0, 2)}-${jaar - 1}`;
      const peilNieuw = `${momentMmdd.slice(3)}-${momentMmdd.slice(0, 2)}-${jaar}`;
      const kwartaal = c.indexatieKwartaal && c.indexatieKwartaal >= 1 && c.indexatieKwartaal <= 4 ? c.indexatieKwartaal : 2;
      const cbs = input.cbsPerKwartaal?.[kwartaal] ?? (kwartaal === 2 ? (input.cbs ?? null) : null);
      // CBS-reeks: zonder gepubliceerd cijfer is er niets uit te vragen; de bewaking toont "wacht op CBS".
      if (c.indexatie === "jaarlijks_cbs" && !cbs) return;
      const eindeLopendePeriode = periodeVoorDatum(today).einddatum;
      const naamMetTarief = (i: RegelInzet) =>
        `${i.medewerkerNaam}${i.tarief !== null && i.tarief !== undefined ? ` (${bedragNl(i.tarief)})` : ""}`;
      const uniek = (arr: string[]) => arr.filter((v, idx) => arr.indexOf(v) === idx).join(", ");
      const tarieven = uniek(teIndexeren.map(naamMetTarief));
      const uitgesloten =
        (ditJaarGestart.length
          ? ` Niet indexeren (gestart in ${jaar}, prijspeil ${jaar}): ${uniek(ditJaarGestart.map((i) => `${i.medewerkerNaam} (start ${datumNl(i.startdatum && i.startdatum >= indexatiemoment ? i.startdatum : i.contract?.startdatum)})`))}.`
          : "") +
        (alGeindexeerd.length ? ` Al op prijspeil ${jaar}: ${uniek(alGeindexeerd.map((i) => i.medewerkerNaam))}.` : "");
      const cbsZin = cbs
        ? `Percentage volgens ${c.indexatieToelichting ?? formule}: ${cbs.tekst}.`
        : `Het CBS-cijfer voor ${jaar} (reeks 7112, ${kwartaal}e kwartaal) is nog niet gepubliceerd of niet bereikbaar; het verzoek kan pas als het cijfer beschikbaar is. Afspraak: ${c.indexatieToelichting ?? formule}.`;
      out.push({
        soort: "indexatie_aanvragen",
        titel: `Indexatie ${jaar} aanvragen: ${c.nummer} (${list[0].klantNaam ?? "?"}) — achteraf, correctie vanaf ${momentMmdd.slice(3)}-${momentMmdd.slice(0, 2)}`,
        omschrijving: `Tarieven staan op prijspeil ${peilOud}; indexeren naar ${peilNieuw}. ${cbsZin} Mail de financiële contactpersoon van de klant met het percentage en de betrokken medewerkers en vraag akkoord en een indexatiebon; daarna één correctiefactuur voor week 1 t/m ${correctie.tm} en vanaf ${correctie.vanaf} het nieuwe tarief. Stuur het verzoek voor ${datumNl(eindeLopendePeriode)} (einde lopende periode); daarna schuift de correctie één periode op. Betreft: ${tarieven}.${uitgesloten}`,
        vervaldatum: c.indexatie === "jaarlijks_cbs" ? eindeLopendePeriode : laterOf(today, aanvraagdatum),
        dedupeKey: `indexatie_aanvragen:${contractId}:${jaar}`,
        inzetId: anker.id,
        contractId,
        medewerkerId: anker.medewerkerId,
        toegewezenUserId: anker.actiehouderUserId,
        // Deels verwerkt: de rest blijft aangeboden. Bewust afgerond zonder verwerking blijft dicht, tenzij er daarna
        // een te indexeren inzet bijkomt (B-054).
        heropenen: { deelsVerwerkt: alGeindexeerd.length > 0, inzetIds: teIndexeren.map((i) => i.id) },
      });
      return;
    }
    const moment = volgendIndexatieMoment(today, c.indexatieMoment);
    const dagenTotMoment = daysBetween(today, moment);
    if (dagenTotMoment > settings.indexatieWekenVooraf * 7) return;
    out.push({
      soort: "indexatie_aanvragen",
      titel: `Indexatie aanvragen: ${c.nummer} (${list[0].klantNaam ?? "?"})`,
      omschrijving: `Tarieven worden per ${datumNl(moment)} geïndexeerd (${formule}). Betreft: ${namen}.`,
      vervaldatum: laterOf(today, toIsoDate(addDays(parseISO(moment), -14))),
      dedupeKey: `indexatie_aanvragen:${contractId}:${moment.slice(0, 4)}`,
      inzetId: list[0].id,
      contractId,
      medewerkerId: list[0].medewerkerId,
      toegewezenUserId: list[0].actiehouderUserId,
    });
  });

  // 3b. Tariefverhoging voorstellen bij inzetten zonder indexatieclausule.
  // Het logische moment is de verjaardag van de laatste tariefwijziging, of eerder als er al een
  // verlenging/einde-beoordeling loopt: dan gaat de tariefvraag mee met die verlenging.
  const verlengingsInzetten = new Set(out.filter((a) => a.soort === "verlenging_uitvragen" || a.soort === "einde_beoordelen").map((a) => a.inzetId));
  for (const i of lopend) perItem(`tariefvoorstel ${i.id}`, () => {
    if (nogNietGestart(i)) return;
    const indexatie = i.contract?.indexatie ?? "onbekend";
    if (!["onbekend", "geen"].includes(indexatie)) return;
    const laatste = i.laatsteTariefwijziging ?? i.startdatum;
    if (!laatste) return;
    const maanden = maandenTussen(laatste, today);
    const verjaardag = volgendeVerjaardag(laatste, today, settings.indexatieVoorstelNaMaanden);
    // Zes weken vóór de verjaardag van de laatste wijziging, of meteen als er al een verlenging loopt.
    const bijVerlenging = verlengingsInzetten.has(i.id) && maanden >= settings.indexatieVoorstelNaMaanden;
    if (!bijVerlenging && daysBetween(today, verjaardag) > 42) return;
    const jaar = (bijVerlenging ? today : verjaardag).slice(0, 4);
    const voorstel = input.cbs && i.tarief ? Math.round(i.tarief * (1 + input.cbs.percentage / 100) * 100) / 100 : null;
    const details = [
      `Laatste tariefwijziging ${datumNl(laatste)} (${maanden} maanden geleden)`,
      i.tarief ? `huidig tarief ${bedragNl(i.tarief)}` : null,
      input.cbs ? input.cbs.tekst : null,
      voorstel ? `voorstel ${bedragNl(voorstel)}` : null,
    ].filter(Boolean);
    out.push({
      soort: "indexatie_voorstellen",
      titel: `Tariefverhoging voorstellen: ${i.medewerkerNaam} bij ${i.klantNaam ?? "?"}`,
      omschrijving: `${details.join("; ")}. In dit contract is geen indexatie vastgelegd${bijVerlenging ? "; combineer de tariefvraag met de lopende verlenging" : ""}.`,
      vervaldatum: bijVerlenging ? today : laterOf(today, verjaardag),
      dedupeKey: `indexatie_voorstellen:${i.id}:${jaar}`,
      inzetId: i.id,
      contractId: i.contractId ?? undefined,
      medewerkerId: i.medewerkerId,
      toegewezenUserId: i.actiehouderUserId,
    });
  });

  // 4. Contract opvragen: gestart, de ingestelde termijn verstreken en geen contract gekoppeld of contractnummer bekend.
  // (A2: vroeger kwam de actie voor een inzet op "contract afwachten" al op de startdatum; die status zegt niets meer.
  // Een afgesproken inzet heeft tot dan zijn eigen actie "overeenkomst opvragen".)
  for (const i of lopend) perItem(`contract opvragen ${i.id}`, () => {
    const gestart = i.startdatum ? daysBetween(i.startdatum, today) >= settings.contractOpvragenDagenNaStart : false;
    const geenContract = !i.contractId && !i.contractnummerTekst;
    if (!gestart || !geenContract) return;
    out.push({
      soort: "contract_opvragen",
      titel: `Contract opvragen: ${i.medewerkerNaam} bij ${i.klantNaam ?? "?"}`,
      omschrijving: `Inzet is gestart op ${datumNl(i.startdatum)} maar er is geen contract(nummer) bekend.`,
      vervaldatum: today,
      dedupeKey: `contract_opvragen:${i.id}:${today.slice(0, 4)}`,
      inzetId: i.id,
      medewerkerId: i.medewerkerId,
      toegewezenUserId: i.actiehouderUserId,
    });
  });

  // De automatische actie "Urenbon opvragen" is vervallen: urenbon en facturatie worden op de facturatiepagina afgevinkt.

  return out;
}
