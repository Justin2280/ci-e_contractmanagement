import { eq } from "drizzle-orm";
import { contracten, projecten, type Contract, type EmailIn, type Klant, type Medewerker } from "@/lib/db/schema";
import { db } from "@/lib/db";
import { ContractExtractionSchema, type ContractExtraction } from "@/lib/llm/schemas";
import { findByNumber, findByNumberOrAlias, findChildrenByPrefix, findParentByPrefix } from "@/lib/contracts/numbers";
import { companyTokens, levenshtein, normalizeCompanyName, tokenOverlap } from "@/lib/normalize";
import { matchMedewerker } from "./medewerker";
import { vindProject } from "./koppelen";
import { BESCHERMDE_CONTRACTVELDEN } from "@/lib/contracts/behoud-indexatie";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { fmtDateShort, todayIso } from "@/lib/format";
import { EINDDATUM_TYPE_LABELS } from "@/lib/labels";
import { tariefVoorInzet, voegToeslagregelsSamen } from "@/lib/inzetten/toeslag";

export interface Kandidaat {
  id: string;
  label: string;
  score: number;
}

export interface PersoonVoorstel {
  index: number;
  naam: string;
  functie: string | null;
  tarief: number | null;
  tariefGeldigVanaf: string | null;
  /** Alle tarieven met ingangsdatum uit het document (werkopdracht met mutaties); leeg als er maar één tarief is. */
  tariefHistorie: Array<{ bedrag: number; geldigVanaf: string; toelichting: string | null }>;
  startdatum: string | null;
  einddatum: string | null;
  einddatumType: string;
  inzetOmvang: string | null;
  medewerkerId: string | null;
  medewerkerKandidaten: Kandidaat[];
  /** Beste kandidaat, ook bij een zwakke treffer; `bestaandeInzetten` zijn de inzetten van deze medewerker. */
  voorgesteldeMedewerkerId: string | null;
  /** Geen automatische keuze (alleen de achternaam komt overeen, of meerdere kandidaten): de beoordelaar moet kiezen. */
  medewerkerKeuzeNodig: boolean;
  medewerkerWaarschuwing: string | null;
  /** Voorgeselecteerde lopende inzet om bij te werken (null = nieuwe inzet). */
  bestaandeInzetId: string | null;
  bestaandeInzetLabel: string | null;
  /** Alle lopende inzetten van de gematchte medewerker, ter keuze. */
  bestaandeInzetten: Array<{ id: string; label: string; huidigTarief: number | null }>;
  /** Meerdere lopende inzetten bij dezelfde klant: de keuze verdient een blik. */
  ambigu: boolean;
}

export interface ReviewProposal {
  extractie: ContractExtraction;
  parseFout: string | null;
  klantId: string | null;
  klantKandidaten: Kandidaat[];
  /** Hoe de voorgeselecteerde klant is gevonden; "gelijkenis" verdient een controle door de gebruiker. */
  klantMatch: KlantMatch;
  /** Zwakke klanttreffer (gedeeld woord, afkorting, afwijkende KvK): niet gekozen, wel als suggestie. */
  klantWaarschuwing: string | null;
  /** Bestaand project van de klant met een (bijna) gelijke naam; wordt bij goedkeuren hergebruikt. */
  projectVoorstel: { id: string; naam: string } | null;
  /** Huidige waarden van het voorgestelde bestaande contract (voor "nu → wordt"). */
  bestaandContract: BestaandContract | null;
  bestaandContractId: string | null;
  /** Voorgesteld bovenliggend contract (exact op nummer of via nummer-prefix). */
  parentContractId: string | null;
  parentKandidaten: Kandidaat[];
  /** Geëxtraheerd nummer van het bovenliggende contract (ook als dat nog niet bestaat). */
  parentContractnummer: string | null;
  /** Soort-voorstel; wijkt af van de extractie als het nummer een aanvulling op een bestaand contract blijkt. */
  soortVoorstel: ContractExtraction["soort"];
  personen: PersoonVoorstel[];
  /** Tarievenbrief/verlenging: dit document hoort bij een raamcontract; `raamcontractVoorstel` als dat nog niet bestaat. */
  isTariefdocument: boolean;
  raamcontractVoorstel: { nummer: string; kinderen: Array<{ id: string; nummer: string }> } | null;
  /** Lopende inzetten op het contract en zijn kinderen, met een voorgesteld nieuw tarief uit de tarieventabel. */
  inzetTariefVoorstellen: InzetTariefVoorstel[];
}

export type BestaandContract = Record<(typeof BESCHERMDE_CONTRACTVELDEN)[number], string | number | null> & {
  nummer: string;
  status: string;
  nummerAlternatieven: string[];
};

export interface InzetTariefVoorstel {
  inzetId: string;
  label: string;
  functie: string | null;
  huidigTarief: number | null;
  /** Startdatum van de inzet: een ingangsdatum daarvóór wordt begrensd (B-113). */
  startdatum: string | null;
  /** Index in `extractie.tarieven`, of null als er geen passend tarief is. */
  tariefIndex: number | null;
  /** Het tarief dat voor deze inzet geldt: inclusief toeslag, tenzij de toeslag voor de inzet niet geldt. */
  nieuwTarief: number | null;
  /** Op de inzet is vastgelegd dat de toeslag niet geldt (geen apparatuur). */
  zonderToeslag: boolean;
  /** De opslag die nu op de inzet staat, voor als de tabel zelf geen toeslag noemt. */
  opslag: number | null;
  opslagToelichting: string | null;
}

interface Context {
  klanten: Array<Pick<Klant, "id" | "naam" | "aliassen"> & Partial<Pick<Klant, "kvk">>>;
  medewerkers: Array<Pick<Medewerker, "id" | "naam"> & Partial<Pick<Medewerker, "actief">>>;
  contracten: Array<Pick<Contract, "id" | "nummer" | "klantId"> & Partial<Pick<Contract, "nummerAlternatieven" | "parentContractId">>>;
}

/**
 * Kiest uit de tarieventabel het tarief dat bij een inzet past: op functie, anders het dichtstbijzijnde (hogere) tarief.
 * `bedragVan` geeft het bedrag waarmee het huidige tarief vergeleken wordt: het tarief zoals het voor deze inzet zou
 * gelden (inclusief toeslag), omdat het tarief op de inzet dat ook is.
 */
export function kiesTarief<T extends { functie: string | null; bedrag: number }>(
  inzet: { functie: string | null; tarief: number | null },
  tarieven: T[],
  bedragVan: (t: T) => number = (t) => t.bedrag,
): number | null {
  if (!tarieven.length) return null;
  if (inzet.functie) {
    const f = normalizeCompanyName(inzet.functie);
    let best: { idx: number; score: number } | null = null;
    tarieven.forEach((t, idx) => {
      if (!t.functie) return;
      const tf = normalizeCompanyName(t.functie);
      const score = tf === f ? 100 : tokenOverlap(f, tf) + tokenOverlap(tf, f);
      if (score > 0 && (!best || score > best.score)) best = { idx, score };
    });
    if (best) return (best as { idx: number }).idx;
  }
  if (inzet.tarief === null) return null;
  const huidig = inzet.tarief;
  let bestIdx: number | null = null;
  let bestDiff = Infinity;
  tarieven.forEach((t, idx) => {
    const diff = bedragVan(t) - huidig;
    if (diff < 0 || diff > huidig * 0.15) return;
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export type KlantMatch = "kvk" | "exact" | "gelijkenis" | "contract" | null;

const kvkCijfers = (kvk: string | null | undefined) => String(kvk ?? "").replace(/\D/g, "");

/** Beide KvK-nummers bekend (8+ cijfers) en verschillend: een andere onderneming. */
export function kvkWijktAf(kvk: string | null | undefined, k: { kvk?: string | null }): boolean {
  const a = kvkCijfers(kvk);
  const b = kvkCijfers(k.kvk);
  return a.length >= 8 && b.length >= 8 && a !== b;
}

/**
 * Score van een geëxtraheerde opdrachtgever tegen een bekende klant.
 * 100 = KvK of (alias)naam exact; anders 2 per exact overeenkomende distinctieve token plus 1 per
 * fuzzy token, maar alleen als er minstens één exacte distinctieve token is. Generieke woorden
 * ("combinatie", "infra", …) tellen niet mee: "Bouwcombinatie Nieuw-Zuid" lijkt niet op
 * "Combinatie Vught Verdiept". Een afkorting ("VHB" voor "Van Hattum en Blankevoort") telt alleen
 * als die afkorting letterlijk als alias bij de klant staat. Een afwijkende KvK sluit de klant uit;
 * alleen een exacte (alias)naam blijft dan als suggestie staan (score 1, nooit automatisch).
 */
export function scoreKlant(naam: string | null | undefined, k: { naam: string; aliassen: string[]; kvk?: string | null }, kvk?: string | null): number {
  const kvkA = kvkCijfers(kvk);
  if (kvkA.length >= 8 && kvkA === kvkCijfers(k.kvk)) return 100;
  if (!naam) return 0;
  const target = normalizeCompanyName(naam);
  const candidates = [k.naam, ...k.aliassen].map(normalizeCompanyName);
  if (kvkWijktAf(kvk, k)) return candidates.includes(target) ? 1 : 0;
  if (candidates.includes(target)) return 100;
  const qt = companyTokens(naam);
  let best = 0;
  for (const c of candidates) {
    const ct = companyTokens(c);
    const exact = qt.filter((q) => ct.includes(q)).length;
    if (!exact) continue;
    const fuzzy =
      qt.filter((q) => !ct.includes(q) && q.length >= 6 && ct.some((h) => h.includes(q) || q.includes(h) || levenshtein(q, h) <= 1)).length +
      ct.filter((h) => !qt.includes(h) && h.length >= 6 && qt.some((q) => q.includes(h) || h.includes(q))).length;
    best = Math.max(best, 2 * exact + fuzzy);
  }
  // Afkorting ("VHB" voor "Van Hattum en Blankevoort"): alleen als die afkorting als alias bij de klant staat.
  const woorden = target.split(" ").filter(Boolean);
  const abbrevs = [
    woorden.filter((w) => !["en", "de", "der"].includes(w)).map((w) => w[0]).join(""),
    woorden.filter((w) => !["en", "de", "der", "van"].includes(w)).map((w) => w[0]).join(""),
  ].filter((a) => a.length >= 3);
  const abbrevHit = k.aliassen.map(normalizeCompanyName).some((c) => abbrevs.includes(c.replace(/\s+/g, ""))) ? 5 : 0;
  return best + abbrevHit;
}

/**
 * Sterke klanttreffer, goed genoeg om automatisch te kiezen: KvK of (alias)naam exact, of precies
 * dezelfde distinctieve woorden ("GelreGroen Construction V.O.F." = "GelreGroen"). Eén gedeeld woord
 * ("Gemeente Amsterdam" / "Gemeente Rotterdam") of een toevallige afkorting is dat niet.
 */
export function klantMatchSterk(naam: string | null | undefined, k: { naam: string; aliassen: string[]; kvk?: string | null }, kvk?: string | null): boolean {
  const score = scoreKlant(naam, k, kvk);
  if (score >= 100) return true;
  if (score < 2 || !naam) return false;
  const qt = [...new Set(companyTokens(naam))].sort();
  if (!qt.length) return false;
  return [k.naam, ...k.aliassen].some((c) => {
    const ct = [...new Set(companyTokens(c))].sort();
    return ct.length === qt.length && ct.every((t, i) => t === qt[i]);
  });
}

export async function buildReviewProposal(email: EmailIn, ctx: Context): Promise<ReviewProposal> {
  const parsed = ContractExtractionSchema.safeParse(email.extractieJson);
  const extractie: ContractExtraction = parsed.success
    ? parsed.data
    : ({
        ...(email.extractieJson as Partial<ContractExtraction>),
        personen: (email.extractieJson as Partial<ContractExtraction>)?.personen ?? [],
        tarieven: (email.extractieJson as Partial<ContractExtraction>)?.tarieven ?? [],
        contactpersonen: (email.extractieJson as Partial<ContractExtraction>)?.contactpersonen ?? [],
        onzekerheden: (email.extractieJson as Partial<ContractExtraction>)?.onzekerheden ?? [],
        bronverwijzingen: [],
        indexatie: (email.extractieJson as Partial<ContractExtraction>)?.indexatie ?? { soort: "onbekend", moment: null, toelichting: null, kwartaal: null },
        einddatumType: (email.extractieJson as Partial<ContractExtraction>)?.einddatumType ?? "vast",
        soort: (email.extractieJson as Partial<ContractExtraction>)?.soort ?? "overig",
        samenvatting: (email.extractieJson as Partial<ContractExtraction>)?.samenvatting ?? "",
      } as ContractExtraction);

  // Een eerder opgeslagen lezing kan per functie twee regels hebben (kaal en inclusief toeslag): maak er één regel van.
  extractie.tarieven = voegToeslagregelsSamen(extractie.tarieven);

  // Klant
  const klantNaam = extractie.opdrachtgever?.naam ?? extractie.intermediair ?? null;
  const klantKandidaten = ctx.klanten
    .map((k) => ({ id: k.id, label: k.naam, score: scoreKlant(klantNaam, k, extractie.opdrachtgever?.kvk), sterk: klantMatchSterk(klantNaam, k, extractie.opdrachtgever?.kvk) }))
    .filter((k) => k.score > 0)
    .sort((a, b) => Number(b.sterk) - Number(a.sterk) || b.score - a.score)
    .slice(0, 5);
  // Automatisch kiezen alleen bij een sterke, eenduidige treffer; anders een suggestie met waarschuwing.
  const sterkeKlant = klantKandidaten[0]?.sterk && !(klantKandidaten[1]?.sterk && klantKandidaten[1].score >= klantKandidaten[0].score) ? klantKandidaten[0] : null;

  // Contract (ook op alternatieve kenmerken, bv. "InfraNL-RAM-2022-005" naast "VHB-RAM-2022-005")
  const bestaand = findByNumberOrAlias(extractie.contractnummer, extractie.contractnummerAlternatieven, ctx.contracten) ?? undefined;
  const isTariefdocument = extractie.soort === "tarievenbrief" || extractie.soort === "verlenging";

  // Bovenliggend contract: exact op het geëxtraheerde nummer, anders via nummer-prefix
  // ("21116-037Ca" → "21116-037C", "… NOVK-006" → "…").
  const parentExact = findByNumber(extractie.parentContractnummer, ctx.contracten, bestaand?.id);
  const parentPrefix = findParentByPrefix(extractie.contractnummer, ctx.contracten, bestaand?.id);
  const parentKandidaten: Kandidaat[] = [];
  if (parentExact) parentKandidaten.push({ id: parentExact.id, label: parentExact.nummer, score: 100 });
  if (parentPrefix && parentPrefix.id !== parentExact?.id) parentKandidaten.push({ id: parentPrefix.id, label: parentPrefix.nummer, score: 60 });
  const parent = parentExact ?? parentPrefix ?? null;
  // Tarievenbrief zonder bekend raamcontract: dan maken we het raamcontract zelf aan en hangen de NOVK's eronder.
  const raamKinderen = isTariefdocument && !bestaand ? findChildrenByPrefix(extractie.contractnummer, ctx.contracten) : [];
  const raamcontractVoorstel =
    isTariefdocument && !bestaand && extractie.contractnummer ? { nummer: extractie.contractnummer, kinderen: raamKinderen.map((c) => ({ id: c.id, nummer: c.nummer })) } : null;
  // Klant: op naam, anders die van het bestaande contract, anders die van de NOVK's onder het (nog aan te maken) raamcontract.
  const klantId = sterkeKlant ? sterkeKlant.id : (bestaand?.klantId ?? raamKinderen.find((c) => c.klantId)?.klantId ?? null);
  const klantMatch: KlantMatch = !klantId
    ? null
    : sterkeKlant
      ? sterkeKlant.score >= 100
        ? String(extractie.opdrachtgever?.kvk ?? "").replace(/\D/g, "").length >= 8 && ctx.klanten.find((k) => k.id === klantId)?.kvk
          ? "kvk"
          : "exact"
        : "gelijkenis"
      : "contract";
  // Zwakke treffer zonder automatische keuze: als suggestie tonen, met waarschuwing; niet voorselecteren.
  const zwak = klantKandidaten.find((k) => k.id !== klantId && !k.sterk) ?? null;
  const klantWaarschuwing =
    !sterkeKlant && klantKandidaten.length
      ? kvkWijktAf(extractie.opdrachtgever?.kvk, ctx.klanten.find((k) => k.id === klantKandidaten[0].id) ?? {})
        ? `“${klantNaam ?? "?"}” heeft een ander KvK-nummer dan ${klantKandidaten[0].label}; niet automatisch gekozen. Kies zelf de juiste klant of maak een nieuwe aan.`
        : `“${klantNaam ?? "?"}” lijkt maar gedeeltelijk op ${zwak?.label ?? klantKandidaten[0].label} (één gedeeld woord of afkorting); niet automatisch gekozen. Kies zelf de juiste klant of maak een nieuwe aan.`
      : null;
  if (klantId && !klantKandidaten.some((k) => k.id === klantId)) {
    const k = ctx.klanten.find((x) => x.id === klantId);
    if (k) klantKandidaten.unshift({ id: k.id, label: k.naam, score: 1, sterk: false });
  }
  // Huidige waarden van het bestaande contract: het scherm toont per veld "nu → wordt" (B-068).
  const bestaandRij = bestaand ? await db.query.contracten.findFirst({ where: eq(contracten.id, bestaand.id) }) : undefined;
  const bestaandContract: BestaandContract | null = bestaandRij
    ? {
        ...(Object.fromEntries(BESCHERMDE_CONTRACTVELDEN.map((v) => [v, bestaandRij[v] ?? null])) as Record<(typeof BESCHERMDE_CONTRACTVELDEN)[number], string | number | null>),
        nummer: bestaandRij.nummer,
        status: bestaandRij.status,
        nummerAlternatieven: bestaandRij.nummerAlternatieven,
      }
    : null;
  // Project: een bestaand project van de klant met een bijna-gelijke naam wordt hergebruikt (B-077).
  const projectBijKlant = klantId && extractie.project?.naam ? vindProject(await db.query.projecten.findMany({ where: eq(projecten.klantId, klantId) }), extractie.project.naam) : null;
  const projectVoorstel = projectBijKlant ? { id: projectBijKlant.id, naam: projectBijKlant.naam } : null;
  const soortVoorstel: ContractExtraction["soort"] = raamcontractVoorstel
    ? "raamovereenkomst"
    : parent && ["overeenkomst_van_opdracht", "inhuur", "overig"].includes(extractie.soort) && !extractie.parentContractnummer
      ? "nadere_overeenkomst"
      : extractie.soort;

  // Personen: alleen lopende inzetten zijn kandidaat om bij te werken.
  const inzetRows = await db.query.inzetten.findMany({
    where: zonderEindbesluit(),
    with: { medewerker: true, klant: true, project: true, contract: true },
  });
  const inzetLabel = (i: (typeof inzetRows)[number]) =>
    `${i.klant?.naam ?? "?"} · ${i.project?.naam ?? "-"} · ${i.contract?.nummer ?? i.contractnummerTekst ?? "contract volgt nog"} · ${i.startdatum ? fmtDateShort(i.startdatum) : "?"} – ${i.einddatum ? fmtDateShort(i.einddatum) : (EINDDATUM_TYPE_LABELS[i.einddatumType] ?? i.einddatumType).toLowerCase()}`;
  const projectNaam = normalizeCompanyName(extractie.project?.naam ?? "");

  const vandaag = todayIso();
  const personen: PersoonVoorstel[] = extractie.personen.map((p, index) => {
    const match = matchMedewerker(p.naam, ctx.medewerkers);
    const kandidaten = match.kandidaten;
    const medewerkerId = match.medewerkerId;
    let bestaandeInzet = null as (typeof inzetRows)[number] | null;
    // Bij een zwakke treffer staan de inzetten van de voorgestelde medewerker wel als keuze klaar, maar
    // wordt er niets voorgeselecteerd: de inzet van een andere medewerker mag niet stil worden overschreven.
    const mine: typeof inzetRows = match.voorgesteldId ? inzetRows.filter((i) => i.medewerkerId === match.voorgesteldId) : [];
    if (medewerkerId) {
      const bijKlant = klantId ? mine.filter((i) => i.klantId === klantId) : [];
      // Een inzet die per mail is afgesproken en op het contract wacht, is precies waar dit contract voor komt.
      // A2: wacht op een contract = nog geen contract gekoppeld (vroeger de status contract_wachten).
      const wachtend = bijKlant.filter((i) => !i.contractId);
      bestaandeInzet =
        (bestaand ? mine.find((i) => i.contractId === bestaand.id) : undefined) ??
        (wachtend.length === 1 ? wachtend[0] : undefined) ??
        (projectNaam ? bijKlant.find((i) => tokenOverlap(normalizeCompanyName(i.project?.naam ?? ""), projectNaam) > 0) : undefined) ??
        (bijKlant.length === 1 ? bijKlant[0] : undefined) ??
        null;
    }
    const bijKlant = klantId ? mine.filter((i) => i.klantId === klantId) : [];
    const bijKlantCount = bijKlant.length;
    const eenduidigWachtend = bijKlant.filter((i) => !i.contractId).length === 1;
    // Tariefhistorie: het tarief dat vandaag geldt is de laatste regel met een ingangsdatum in het verleden;
    // een regel met een toekomstige ingangsdatum blijft in de historie tot die datum bereikt is.
    const historie = [...p.tariefHistorie].sort((a, b) => a.geldigVanaf.localeCompare(b.geldigVanaf));
    const huidig = [...historie].reverse().find((h) => h.geldigVanaf <= vandaag) ?? null;
    return {
      index,
      naam: p.naam,
      functie: p.functie,
      tarief: huidig?.bedrag ?? p.tarief,
      tariefGeldigVanaf: huidig?.geldigVanaf ?? p.tariefGeldigVanaf,
      tariefHistorie: historie,
      startdatum: p.startdatum ?? extractie.startdatum,
      einddatum: p.einddatum ?? extractie.einddatum,
      einddatumType: p.einddatum || extractie.einddatum ? (p.einddatum ? p.einddatumType : extractie.einddatumType) : p.einddatumType,
      inzetOmvang: p.inzetOmvang,
      medewerkerId,
      medewerkerKandidaten: kandidaten,
      voorgesteldeMedewerkerId: match.voorgesteldId,
      medewerkerKeuzeNodig: match.keuzeNodig,
      medewerkerWaarschuwing: match.waarschuwing,
      bestaandeInzetId: bestaandeInzet?.id ?? null,
      bestaandeInzetLabel: bestaandeInzet ? inzetLabel(bestaandeInzet) : null,
      bestaandeInzetten: mine.map((i) => ({ id: i.id, label: inzetLabel(i), huidigTarief: i.tarief !== null ? Number(i.tarief) : null })),
      ambigu: Boolean(medewerkerId) && bijKlantCount > 1 && !eenduidigWachtend,
    };
  });

  // Tarieven toepassen op lopende inzetten van het contract en zijn kinderen.
  let inzetTariefVoorstellen: InzetTariefVoorstel[] = [];
  if (extractie.tarieven.length && (bestaand || raamcontractVoorstel)) {
    const kindIds = bestaand
      ? ctx.contracten.filter((c) => c.parentContractId === bestaand.id || findParentByPrefix(c.nummer, ctx.contracten, c.id)?.id === bestaand.id).map((c) => c.id)
      : raamKinderen.map((c) => c.id);
    const doelIds = new Set([...(bestaand ? [bestaand.id] : []), ...kindIds]);
    inzetTariefVoorstellen = inzetRows
      .filter((i) => i.contractId && doelIds.has(i.contractId))
      .map((i) => {
        const huidig = i.tarief !== null ? Number(i.tarief) : null;
        // Standaard het tarief inclusief toeslag; alleen een inzet "zonder toeslag" krijgt het kale tarief.
        const toeslag = { zonderToeslag: i.zonderToeslag, opslag: i.tariefOpslag !== null ? Number(i.tariefOpslag) : null };
        const idx = kiesTarief({ functie: i.functie, tarief: huidig }, extractie.tarieven, (t) => tariefVoorInzet(t, toeslag).bedrag);
        return {
          inzetId: i.id,
          label: `${i.medewerker.naam} · ${i.klant?.naam ?? "?"} · ${i.project?.naam ?? "-"} · ${i.contract?.nummer ?? "-"}`,
          functie: i.functie,
          huidigTarief: huidig,
          startdatum: i.startdatum,
          tariefIndex: idx,
          nieuwTarief: idx !== null ? tariefVoorInzet(extractie.tarieven[idx], toeslag).bedrag : null,
          zonderToeslag: toeslag.zonderToeslag,
          opslag: toeslag.opslag,
          opslagToelichting: i.tariefOpslagToelichting,
        };
      });
  }

  return {
    extractie,
    parseFout: parsed.success ? null : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    klantId,
    klantKandidaten: klantKandidaten.map(({ id, label, score }) => ({ id, label, score })),
    klantMatch,
    klantWaarschuwing,
    projectVoorstel,
    bestaandContract,
    bestaandContractId: bestaand?.id ?? null,
    parentContractId: parent?.id ?? null,
    parentKandidaten,
    parentContractnummer: extractie.parentContractnummer ?? (parentPrefix ? parentPrefix.nummer : null),
    soortVoorstel,
    personen,
    isTariefdocument,
    raamcontractVoorstel,
    inzetTariefVoorstellen,
  };
}
