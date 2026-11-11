import { format, parseISO } from "date-fns";
import { nl } from "date-fns/locale";
import { voornaam } from "./planning";

/**
 * Vaste mailteksten voor het klanttevredenheidsformulier, in Justins stijl (kort, één gedachte per regel, verzoek als
 * vraag, "Bij voorbaat dank!"). Bewust een sjabloon en geen LLM: de link en de vraag "ben jij de juiste persoon?"
 * moeten er altijd letterlijk in staan. De handtekening wordt er bij het opstellen onder gezet.
 */

export type Dagdeel = "ochtend" | "middag" | "avond";

function begroeting(naam: string | null, dagdeel: Dagdeel): string {
  const vn = voornaam(naam);
  if (!vn) return "Beste,";
  return `${dagdeel === "ochtend" ? "Goedemorgen" : dagdeel === "avond" ? "Goedenavond" : "Goedemiddag"} ${vn},`;
}

/** Uitleg bij de formulierlink in gewone taal: vult de link de namen in, of opent hij het formulier leeg? */
export function prefillUitleg(soort: "medewerker" | "jaarlijks", prefillAan: boolean): string {
  const wat = soort === "medewerker" ? "de naam van de medewerker en het project" : "de naam van de organisatie";
  return prefillAan
    ? `De link vult ${soort === "medewerker" ? "de organisatie, de medewerker en het project" : "de organisatie"} alvast in.`
    : `De link opent het formulier leeg: de klant typt zelf ${wat}. Zet in Forms 'vooraf ingevulde antwoorden' aan om dat te voorkomen (zie Klanttevredenheid).`;
}

/**
 * Andere ontvanger gekozen in het concept: past de aanhef aan als de eerste regel nog exact het standaardpatroon met
 * de voornaam van de vorige ontvanger heeft ("Goedemiddag Erik," → "Goedemiddag Sanne,"). Verder blijft alles gelijk.
 */
export function pasAanhefAan(body: string, vorigeNaam: string | null | undefined, nieuweNaam: string | null | undefined): string {
  const [eerste, ...rest] = body.split("\n");
  const m = eerste.replace(/\r$/, "").match(/^(Goedemorgen|Goedemiddag|Goedenavond) (.+),$/);
  const vorige = voornaam(vorigeNaam);
  if (!m || !vorige || m[2] !== vorige) return body;
  const nieuw = voornaam(nieuweNaam);
  const regel = nieuw ? `${m[1]} ${nieuw},` : "Beste,";
  return [regel + (eerste.endsWith("\r") ? "\r" : ""), ...rest].join("\n");
}

export interface EnqueteMailInput {
  soort: "medewerker" | "jaarlijks";
  ontvangerNaam: string | null;
  medewerkerNaam?: string | null;
  klantNaam?: string | null;
  projectNaam?: string | null;
  startdatum?: string | null;
  /** Eerste ronde (een maand na de start) of een jaarlijkse herhaling. */
  eersteRonde?: boolean;
  jaar?: number;
  link: string;
  dagdeel: Dagdeel;
  herinnering?: boolean;
}

export function enqueteOnderwerp(input: Pick<EnqueteMailInput, "soort" | "medewerkerNaam" | "projectNaam" | "klantNaam" | "jaar">): string {
  if (input.soort === "jaarlijks") return `Klanttevredenheid CI-Engineers ${input.jaar ?? ""}`.trim();
  const waar = input.projectNaam ?? input.klantNaam;
  return `Hoe bevalt ${input.medewerkerNaam ?? "onze medewerker"}?${waar ? ` (${waar})` : ""}`;
}

export function enqueteMail(input: EnqueteMailInput): { onderwerp: string; body: string } {
  const onderwerp = enqueteOnderwerp(input);
  const regels: string[] = [begroeting(input.ontvangerNaam, input.dagdeel), ""];
  const wie = input.medewerkerNaam ?? "onze medewerker";
  const waar = input.projectNaam ? ` op ${input.projectNaam}` : "";

  if (input.herinnering) {
    regels.push(
      input.soort === "jaarlijks"
        ? "Een kleine herinnering aan het tevredenheidsformulier over CI-Engineers."
        : `Een kleine herinnering aan het tevredenheidsformulier over ${wie}.`,
      "Zou je die nog willen invullen? Het duurt ongeveer 5 minuten.",
      input.link,
      "",
      "Ben jij niet de juiste persoon? Laat het gerust weten, of stuur de mail door naar de juiste collega.",
    );
  } else if (input.soort === "jaarlijks") {
    regels.push(
      "We horen graag hoe jullie de samenwerking met CI-Engineers het afgelopen jaar hebben ervaren.",
      "Zou je hiervoor dit korte formulier willen invullen? Het duurt ongeveer 5 minuten.",
      input.link,
      "",
      "Ben jij niet de juiste persoon hiervoor? Laat het gerust weten, dan stuur ik hem naar de juiste collega.",
    );
  } else {
    const sinds = input.startdatum ? format(parseISO(input.startdatum), "MMMM yyyy", { locale: nl }) : null;
    regels.push(
      input.eersteRonde === false && sinds
        ? `${wie} werkt sinds ${sinds} bij jullie${waar}. We horen graag hoe dat bevalt.`
        : `${wie} werkt nu ruim een maand bij jullie${waar}. We horen graag hoe dat bevalt.`,
      "Zou je hiervoor dit korte formulier willen invullen? Het duurt ongeveer 5 minuten.",
      input.link,
      "",
      "Ben jij niet de juiste persoon om dit te beoordelen? Zou je de mail dan willen doorsturen naar de projectleider, of laten weten wie dat is?",
    );
  }
  regels.push("", "Bij voorbaat dank!");
  return { onderwerp, body: regels.join("\n") };
}

/** Interne vraag aan de medewerker (vanuit de gedeelde mailbox; antwoord komt daar ook binnen). */
export function projectleiderVraagOnderwerp(klantNaam: string | null, projectNaam: string | null): string {
  return `Wie is je projectleider bij ${projectNaam ?? klantNaam ?? "de klant"}?`;
}

export function projectleiderVraagMail(input: { medewerkerNaam: string; klantNaam: string | null; projectNaam: string | null; ronde: string }): { onderwerp: string; body: string } {
  const vn = voornaam(input.medewerkerNaam);
  const datum = format(parseISO(input.ronde), "d MMMM", { locale: nl });
  return {
    onderwerp: projectleiderVraagOnderwerp(input.klantNaam, input.projectNaam),
    body: [
      vn ? `Hoi ${vn},` : "Hoi,",
      "",
      `Rond ${datum} vragen we ${input.klantNaam ?? "de klant"} hoe de samenwerking${input.projectNaam ? ` op ${input.projectNaam}` : ""} bevalt.`,
      "Wie is daar je projectleider of direct leidinggevende? Zou je zijn of haar naam en e-mailadres willen terugmailen?",
      "",
      "Alvast bedankt!",
      "",
      "CI-Engineers",
    ].join("\n"),
  };
}

/** Tags die mailgateways voor het onderwerp zetten ("[EXTERN]", "[EXTERNAL]"). */
const TAG = /^\s*\[\s*(extern|external|ext)\s*\]\s*/i;
/** Voorvoegsels van automatische antwoorden (afwezigheid). */
const AUTOMATISCH = /^\s*(automatisch antwoord|automatic reply|autoreply|auto-reply|afwezig|out of office)\s*:\s*/i;
const VOORVOEGSEL = /^\s*(re|fw|fwd|aw|wg|antw|antwoord|doorst|tr|sv|vs)\s*(\[\d+\])?\s*:\s*/i;

/**
 * Onderwerp zonder RE:/FW:/Antw:/Doorst:-voorvoegsels, "[EXTERN]"-tags en "Automatisch antwoord:", voor het herkennen
 * van antwoorden.
 */
export function kaalOnderwerp(onderwerp: string | null | undefined): string {
  let s = (onderwerp ?? "").trim();
  for (let i = 0; i < 10; i++) {
    const n = s.replace(TAG, "").replace(AUTOMATISCH, "").replace(VOORVOEGSEL, "");
    if (n === s) break;
    s = n;
  }
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Is dit een automatisch antwoord (afwezigheidsmelding)? */
export function isAutomatischAntwoord(onderwerp: string | null | undefined): boolean {
  let s = (onderwerp ?? "").trim();
  for (let i = 0; i < 10; i++) {
    if (AUTOMATISCH.test(s)) return true;
    const n = s.replace(TAG, "").replace(VOORVOEGSEL, "");
    if (n === s) return false;
    s = n;
  }
  return false;
}
