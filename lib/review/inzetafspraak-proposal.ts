import { db as defaultDb, type Db } from "@/lib/db";
import { type EmailIn } from "@/lib/db/schema";
import { InzetafspraakExtractionSchema, type InzetafspraakExtraction } from "@/lib/llm/schemas";
import { normalizeCompanyName, tokenOverlap } from "@/lib/normalize";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { klantMatchSterk, scoreKlant, type Kandidaat } from "./proposal";
import { matchMedewerker } from "./medewerker";
import { eindeKort } from "@/lib/labels";
import { fmtDateShort } from "@/lib/format";

export interface InzetafspraakPersoonVoorstel {
  index: number;
  naam: string;
  functie: string | null;
  startdatum: string | null;
  startdatumVoorlopig: boolean;
  einddatum: string | null;
  einddatumType: string;
  inzetOmvang: string | null;
  basisTarief: number | null;
  opslag: number | null;
  opslagToelichting: string | null;
  totaalTarief: number | null;
  medewerkerId: string | null;
  medewerkerKandidaten: Kandidaat[];
  /** Beste kandidaat (ook bij een zwakke treffer); `bestaandeInzetten` zijn de inzetten van deze medewerker. */
  voorgesteldeMedewerkerId: string | null;
  /** Geen automatische keuze: de beoordelaar moet een bestaande of nieuwe medewerker kiezen. */
  medewerkerKeuzeNodig: boolean;
  /** Lopende inzet van deze medewerker bij dezelfde klant; dan gaat het om een wijziging, niet om een nieuwe inzet. */
  bestaandeInzetId: string | null;
  /** `huidigTarief`: het tarief op die inzet nu, om een verlaging te laten bevestigen. */
  bestaandeInzetten: Array<{ id: string; label: string; huidigTarief: number | null }>;
  waarschuwing: string | null;
}

export interface InzetafspraakProposal {
  afspraak: InzetafspraakExtraction;
  parseFout: string | null;
  klantId: string | null;
  klantKandidaten: Kandidaat[];
  afzender: { naam: string | null; email: string | null; alBekend: boolean };
  personen: InzetafspraakPersoonVoorstel[];
}

interface Context {
  klanten: Array<{ id: string; naam: string; aliassen: string[]; kvk?: string | null; contactpersonen?: Array<{ naam: string; email: string | null }> }>;
  medewerkers: Array<{ id: string; naam: string; actief?: boolean }>;
}

function domainOf(email: string | null | undefined): string | null {
  const m = String(email ?? "").toLowerCase().match(/@([^>\s]+)$/);
  return m ? m[1] : null;
}

function scoreKlantOpDomein(domain: string | null, k: Context["klanten"][number]): number {
  if (!domain || domain.endsWith("ci-engineers.com")) return 0;
  if (k.contactpersonen?.some((c) => domainOf(c.email) === domain)) return 80;
  const stem = domain.split(".")[0];
  const namen = [k.naam, ...k.aliassen].map((n) => normalizeCompanyName(n).replace(/\s+/g, ""));
  return namen.some((n) => n.length >= 4 && (n === stem || stem.includes(n) || n.includes(stem))) ? 40 : 0;
}

/**
 * Voorstel voor een inzetafspraak waarvan het contract nog moet volgen: klant op naam of
 * afzenderdomein, per persoon de medewerker (of een nieuwe) en een eventuele lopende inzet bij
 * dezelfde klant, zodat een verlenging/wijziging niet als tweede inzet wordt aangemaakt.
 */
export async function buildInzetafspraakProposal(email: EmailIn, ctx: Context, database: Db = defaultDb): Promise<InzetafspraakProposal> {
  const parsed = InzetafspraakExtractionSchema.safeParse(email.extractieJson);
  const raw = (email.extractieJson as Partial<InzetafspraakExtraction>) ?? {};
  const afspraak: InzetafspraakExtraction = parsed.success
    ? parsed.data
    : ({
        type: "inzetafspraak",
        opdrachtgever: null,
        intermediair: null,
        project: { naam: null, code: null, locatie: null },
        contractVolgtTekst: null,
        verwachtContractSoort: "overig",
        samenvatting: "",
        ...raw,
        personen: Array.isArray(raw.personen) ? raw.personen : [],
        openpunten: Array.isArray(raw.openpunten) ? raw.openpunten : [],
        afspraken: Array.isArray(raw.afspraken) ? raw.afspraken : [],
        contactpersonen: Array.isArray(raw.contactpersonen) ? raw.contactpersonen : [],
        onzekerheden: Array.isArray(raw.onzekerheden) ? raw.onzekerheden : [],
      } as InzetafspraakExtraction);

  const domain = domainOf(email.vanEmail);
  const klantKandidaten = ctx.klanten
    .map((k) => {
      const domein = scoreKlantOpDomein(domain, k);
      const naam = afspraak.opdrachtgever ?? afspraak.intermediair;
      return { id: k.id, label: k.naam, score: scoreKlant(naam, k) + domein, sterk: domein >= 40 || klantMatchSterk(naam, k) };
    })
    .filter((k) => k.score > 0)
    .sort((a, b) => Number(b.sterk) - Number(a.sterk) || b.score - a.score)
    .slice(0, 5);
  // Eén gedeeld woord of een afkorting is geen automatische keuze (B-079).
  const klantId = klantKandidaten[0]?.sterk ? klantKandidaten[0].id : null;

  const alBekend = Boolean(
    email.vanEmail && ctx.klanten.some((k) => k.contactpersonen?.some((c) => (c.email ?? "").toLowerCase() === email.vanEmail!.toLowerCase())),
  );

  const rows = await database.query.inzetten.findMany({
    where: zonderEindbesluit(),
    with: { klant: true, project: true, contract: true },
  });

  const personen: InzetafspraakPersoonVoorstel[] = afspraak.personen.map((p, index) => {
    // Alleen een sterke treffer wordt gekozen (B-065); bij alleen dezelfde achternaam kiest de beoordelaar.
    const match = matchMedewerker(p.naam, ctx.medewerkers);
    const kandidaten = match.kandidaten;
    const medewerkerId = match.medewerkerId;
    const mine = match.voorgesteldId ? rows.filter((i) => i.medewerkerId === match.voorgesteldId) : [];
    const keuzes = mine.map((i) => ({
      id: i.id,
      huidigTarief: i.tarief !== null ? Number(i.tarief) : null,
      label: `${i.klant?.naam ?? "?"} · ${i.project?.naam ?? "-"} · ${i.contract?.nummer ?? i.contractnummerTekst ?? "geen contract"} · ${eindeKort(i.einddatumType, i.einddatum)}`,
    }));
    // Alleen voorselecteren bij dezelfde klant én als het dezelfde opdracht kan zijn: een lopende inzet die
    // al vóór de nieuwe startdatum afloopt, of op een ander project, is een andere opdracht → nieuwe inzet.
    const projectNaam = normalizeCompanyName(afspraak.project.naam ?? "");
    const anderOpdracht = (i: (typeof rows)[number]) =>
      Boolean(i.einddatumType === "vast" && i.einddatum && p.startdatum && i.einddatum < p.startdatum) ||
      (Boolean(projectNaam) && Boolean(i.project?.naam) && tokenOverlap(normalizeCompanyName(i.project!.naam), projectNaam) === 0);
    const alleBijKlant = klantId ? mine.filter((i) => i.klantId === klantId) : [];
    const bijKlant = alleBijKlant.filter((i) => !anderOpdracht(i));
    const uitgesloten = alleBijKlant.filter((i) => anderOpdracht(i));
    const bestaandeInzetId = medewerkerId && bijKlant.length === 1 ? bijKlant[0].id : null;
    const waarschuwing = !medewerkerId
      ? (match.waarschuwing ?? `Medewerker "${p.naam}" is nog niet bekend; er wordt een nieuwe medewerker aangemaakt.`)
      : bijKlant.length > 1
        ? "Meerdere lopende inzetten bij deze klant; kies of dit een nieuwe inzet is of een wijziging."
        : bijKlant.length === 0 && uitgesloten.length > 0
          ? `De lopende inzet bij deze klant (${uitgesloten[0].project?.naam ?? "ander project"}${uitgesloten[0].einddatum ? `, tot ${fmtDateShort(uitgesloten[0].einddatum)}` : ""}) is een andere opdracht; dit wordt een nieuwe inzet.`
        : p.totaalTarief === null && p.basisTarief === null
          ? "Geen tarief herkend; vul het in."
          : !p.startdatum
            ? "Geen startdatum herkend; vul die in."
            : null;
    return {
      index,
      naam: p.naam,
      functie: p.functie,
      startdatum: p.startdatum,
      startdatumVoorlopig: p.startdatumVoorlopig,
      einddatum: p.einddatum,
      einddatumType: p.einddatum ? p.einddatumType : "ntb",
      inzetOmvang: p.inzetOmvang,
      basisTarief: p.basisTarief,
      opslag: p.opslag,
      opslagToelichting: p.opslagToelichting,
      totaalTarief: p.totaalTarief ?? (p.basisTarief !== null ? p.basisTarief + (p.opslag ?? 0) : null),
      medewerkerId,
      medewerkerKandidaten: kandidaten,
      voorgesteldeMedewerkerId: match.voorgesteldId,
      medewerkerKeuzeNodig: match.keuzeNodig,
      bestaandeInzetId,
      bestaandeInzetten: keuzes,
      waarschuwing,
    };
  });

  return {
    afspraak,
    parseFout: parsed.success ? null : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    klantId,
    klantKandidaten,
    afzender: { naam: email.vanNaam, email: email.vanEmail, alBekend },
    personen,
  };
}
