import { inArray } from "drizzle-orm";
import { db as defaultDb, type Db } from "@/lib/db";
import { inzetten, type EmailIn } from "@/lib/db/schema";
import { PlanningExtractionSchema, type PlanningExtraction } from "@/lib/llm/schemas";
import { normalizeCompanyName, tokenOverlap } from "@/lib/normalize";
import { LOPENDE_STATUSSEN } from "@/lib/queries/inzetten";
import { weekLabelToEndDate } from "@/lib/weeks";
import { eindeKort } from "@/lib/labels";
import { effectiveContract } from "@/lib/contracts/effective";
import { klantMatchSterk, scoreKlant, type Kandidaat } from "./proposal";
import { matchMedewerker } from "./medewerker";
import { vindContact } from "./koppelen";

export interface PlanningInzetKeuze {
  id: string;
  label: string;
  klantId: string | null;
  einddatum: string | null;
  einddatumType: string;
  contractEinddatum: string | null;
}

export interface PlanningRegelVoorstel {
  index: number;
  naam: string;
  functie: string | null;
  eindWeek: string | null;
  opmerking: string | null;
  /** Voorgestelde nieuwe einddatum (uit datum of zondag van de week). */
  nieuweEinddatum: string | null;
  /** Verlenging bevestigd zonder concrete datum: inzet gaat op n.t.b. en het verlengingscontract wordt bewaakt. */
  verlengingZonderDatum: boolean;
  eindIndicatie: string | null;
  medewerkerId: string | null;
  medewerkerKandidaten: Kandidaat[];
  /** Beste kandidaat (ook bij een zwakke treffer); `inzetten` zijn de inzetten van deze medewerker. */
  voorgesteldeMedewerkerId: string | null;
  inzetId: string | null;
  inzetten: PlanningInzetKeuze[];
  waarschuwing: string | null;
}

export interface PlanningProposal {
  planning: PlanningExtraction;
  parseFout: string | null;
  klantId: string | null;
  klantKandidaten: Kandidaat[];
  afzender: { naam: string | null; email: string | null; alBekend: boolean };
  regels: PlanningRegelVoorstel[];
  /** In de mail is om een addendum/verlengingscontract gevraagd: dat wordt na toepassen bewaakt. */
  addendumGevraagd: boolean;
}

/** Oudere extracties missen de velden over verlenging/addendum; vul ze aan vóór het parsen. */
function normaliseer(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const o = raw as { regels?: unknown; addendumGevraagd?: unknown };
  return {
    addendumGevraagd: false,
    ...o,
    regels: Array.isArray(o.regels) ? o.regels.map((r) => ({ verlengingAfgesproken: false, eindIndicatie: null, ...(r as object) })) : o.regels,
  };
}

interface Context {
  klanten: Array<{ id: string; naam: string; aliassen: string[]; contactpersonen?: Array<{ email: string | null; naam?: string }> }>;
  medewerkers: Array<{ id: string; naam: string; actief?: boolean }>;
}

function domainOf(email: string | null | undefined): string | null {
  const m = String(email ?? "").toLowerCase().match(/@([^>\s]+)$/);
  return m ? m[1] : null;
}

/** Klant herkennen op afzenderdomein: contactpersonen met hetzelfde domein, of een alias/naam die in het domein zit. */
function scoreKlantOpDomein(domain: string | null, k: Context["klanten"][number]): number {
  if (!domain) return 0;
  if (k.contactpersonen?.some((c) => domainOf(c.email) === domain)) return 80;
  const stem = domain.split(".")[0];
  const namen = [k.naam, ...k.aliassen].map((n) => normalizeCompanyName(n).replace(/\s+/g, ""));
  return namen.some((n) => n.length >= 4 && (n === stem || stem.includes(n) || n.includes(stem))) ? 40 : 0;
}

export async function buildPlanningProposal(email: EmailIn, ctx: Context, database: Db = defaultDb): Promise<PlanningProposal> {
  const parsed = PlanningExtractionSchema.safeParse(normaliseer(email.extractieJson));
  const planning: PlanningExtraction = parsed.success
    ? parsed.data
    : {
        type: "planning_update",
        opdrachtgever: null,
        project: null,
        regels: [],
        addendumGevraagd: false,
        samenvatting: "",
        onzekerheden: [],
        ...((normaliseer(email.extractieJson) as Partial<PlanningExtraction>) ?? {}),
      };

  const domain = domainOf(email.vanEmail);
  const klantKandidaten = ctx.klanten
    .map((k) => {
      const domein = scoreKlantOpDomein(domain, k);
      return { id: k.id, label: k.naam, score: scoreKlant(planning.opdrachtgever, k) + domein, sterk: domein >= 40 || klantMatchSterk(planning.opdrachtgever, k) };
    })
    .filter((k) => k.score > 0)
    .sort((a, b) => Number(b.sterk) - Number(a.sterk) || b.score - a.score)
    .slice(0, 5);
  // Eén gedeeld woord of een afkorting is geen automatische keuze (B-079).
  const klantId = klantKandidaten[0]?.sterk ? klantKandidaten[0].id : null;

  const rows = await database.query.inzetten.findMany({
    where: inArray(inzetten.status, LOPENDE_STATUSSEN),
    with: { klant: true, project: true, contract: { with: { parent: true } } },
  });
  const projectNaam = normalizeCompanyName(planning.project ?? "");

  const regels: PlanningRegelVoorstel[] = planning.regels.map((r, index) => {
    // Alleen een sterke treffer wordt gekozen; bij alleen dezelfde achternaam staan de inzetten van de
    // voorgestelde medewerker als keuze klaar, zonder voorselectie (B-065).
    const match = matchMedewerker(r.naam, ctx.medewerkers);
    const kandidaten = match.kandidaten;
    const medewerkerId = match.medewerkerId;
    const mine = match.voorgesteldId ? rows.filter((i) => i.medewerkerId === match.voorgesteldId) : [];
    const keuzes: PlanningInzetKeuze[] = mine.map((i) => {
      const c = i.contract ? effectiveContract(i.contract) : null;
      return {
        id: i.id,
        label: `${i.klant?.naam ?? "?"} · ${i.project?.naam ?? "-"} · ${i.contract?.nummer ?? i.contractnummerTekst ?? "-"} · ${eindeKort(i.einddatumType, i.einddatum)}`,
        klantId: i.klantId,
        einddatum: i.einddatum,
        einddatumType: i.einddatumType,
        contractEinddatum: c && c.einddatumType === "vast" ? c.einddatum : null,
      };
    });
    const bijKlant = klantId ? mine.filter((i) => i.klantId === klantId) : mine;
    const gekozen = !medewerkerId
      ? null
      : (projectNaam ? bijKlant.find((i) => tokenOverlap(normalizeCompanyName(i.project?.naam ?? ""), projectNaam) > 0) : undefined) ??
      (bijKlant.length === 1 ? bijKlant[0] : undefined) ??
      (mine.length === 1 ? mine[0] : undefined) ??
      null;
    const nieuweEinddatum = r.einddatum ?? weekLabelToEndDate(r.eindWeek);
    const verlengingZonderDatum = !nieuweEinddatum && r.verlengingAfgesproken === true;
    const waarschuwing = !medewerkerId
      ? (match.waarschuwing ?? "Medewerker niet herkend; kies er een of sla de regel over.")
      : mine.length === 0
        ? "Geen lopende inzet gevonden voor deze medewerker."
        : !gekozen && mine.length > 1
          ? "Meerdere lopende inzetten; kies de juiste."
          : verlengingZonderDatum
            ? `Verlenging bevestigd zonder concrete datum${r.eindIndicatie ? ` (“${r.eindIndicatie}”)` : ""}: de inzet gaat op n.t.b. en er komt een actie om het verlengingscontract/addendum te bewaken. Vul een datum in als die bekend is.`
            : !nieuweEinddatum
              ? "Geen einde herkend; vul een datum in."
              : null;
    return {
      index,
      naam: r.naam,
      functie: r.functie,
      eindWeek: r.eindWeek,
      opmerking: r.opmerking,
      nieuweEinddatum,
      verlengingZonderDatum,
      eindIndicatie: r.eindIndicatie ?? null,
      medewerkerId,
      medewerkerKandidaten: kandidaten,
      voorgesteldeMedewerkerId: match.voorgesteldId,
      inzetId: gekozen?.id ?? null,
      inzetten: keuzes,
      waarschuwing,
    };
  });

  // Al bekend: zelfde e-mail, of (bij de herkende klant) dezelfde volledige naam (B-119).
  const alBekend = Boolean(
    (email.vanEmail && ctx.klanten.some((k) => k.contactpersonen?.some((c) => c.email?.toLowerCase() === email.vanEmail!.toLowerCase()))) ||
      (klantId && vindContact((ctx.klanten.find((k) => k.id === klantId)?.contactpersonen ?? []).map((c) => ({ naam: c.naam ?? "", email: c.email })), { naam: email.vanNaam })),
  );

  return {
    addendumGevraagd: planning.addendumGevraagd === true,
    planning,
    parseFout: parsed.success ? null : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    klantId,
    klantKandidaten,
    afzender: { naam: email.vanNaam ?? null, email: email.vanEmail ?? null, alBekend },
    regels,
  };
}
