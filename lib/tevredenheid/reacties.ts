import * as XLSX from "xlsx";
import { createHash } from "node:crypto";
import { levenshtein, normalizeText, normalizePersonName, personMatchKey, tokenOverlap } from "@/lib/normalize";
import { scoreKlant } from "@/lib/review/proposal";
import { rolVragen, type FormDefinitie } from "./forms";
import { kaalOnderwerp } from "./mail";

/**
 * Reacties op de tevredenheidsformulieren: inlezen uit de Power Automate-mail of een Excel-export van Forms,
 * omzetten naar één vorm en koppelen aan de juiste uitnodiging (enquête). Puur; opslaan gebeurt in service.ts.
 */

export interface RuweReactie {
  formId: string;
  externId: string;
  ingediendOp: Date | null;
  /** Antwoord per vraag-ID. */
  waarden: Record<string, unknown>;
}

export interface Reactie {
  formId: string;
  externId: string;
  ingediendOp: Date | null;
  naam: string | null;
  functie: string | null;
  organisatie: string | null;
  medewerkerTekst: string | null;
  projectTekst: string | null;
  antwoorden: Array<{ vraag: string; type: string; antwoord: string | number | null }>;
  gemiddelde: number | null;
  nps: number | null;
}

function tekst(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function getal(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

/** Zet ruwe antwoorden om met de formulierdefinitie (vraagtitels, rollen, gemiddelde sterren, NPS). */
export function bouwReactie(def: FormDefinitie, ruw: RuweReactie): Reactie {
  const rollen = rolVragen(def);
  const val = (id: string | undefined) => (id ? tekst(ruw.waarden[id]) : null);
  const antwoorden: Reactie["antwoorden"] = [];
  const sterren: number[] = [];
  let nps: number | null = null;
  for (const v of def.vragen) {
    const raw = ruw.waarden[v.id];
    if (v.type === "Rating" || v.type === "NPS") {
      // Sterren 1–5, aanbeveling 0–10; een waarde daarbuiten (tikfout, andere schaal) telt als leeg.
      const ruwGetal = getal(raw);
      const n = ruwGetal === null ? null : v.type === "Rating" ? (ruwGetal >= 1 && ruwGetal <= 5 ? ruwGetal : null) : ruwGetal >= 0 && ruwGetal <= 10 ? ruwGetal : null;
      antwoorden.push({ vraag: v.titel, type: v.type, antwoord: n });
      if (n !== null && v.type === "Rating") sterren.push(n);
      if (n !== null && v.type === "NPS" && nps === null) nps = Math.round(n);
    } else {
      antwoorden.push({ vraag: v.titel, type: v.type, antwoord: tekst(raw) });
    }
  }
  const gemiddelde = sterren.length ? Math.round((sterren.reduce((a, b) => a + b, 0) / sterren.length) * 100) / 100 : null;
  return {
    formId: ruw.formId,
    externId: ruw.externId,
    ingediendOp: ruw.ingediendOp,
    naam: val(rollen.naam?.id),
    functie: val(rollen.functie?.id),
    organisatie: val(rollen.organisatie?.id),
    medewerkerTekst: val(rollen.medewerker?.id),
    projectTekst: val(rollen.project?.id),
    antwoorden,
    gemiddelde,
    nps,
  };
}

/** Welk formulier hoort bij deze antwoorden (meeste overeenkomende vraag-ID's)? */
export function kiesDefinitie(waarden: Record<string, unknown>, defs: FormDefinitie[]): FormDefinitie | null {
  let best: FormDefinitie | null = null;
  let bestScore = 0;
  for (const d of defs) {
    const ids = new Set(d.vragen.map((v) => v.id));
    // Vragen die alleen in dít formulier voorkomen tellen dubbel (beide formulieren delen "Uw naam" e.d.).
    const uniek = new Set(d.vragen.map((v) => v.id).filter((id) => defs.every((o) => o === d || !o.vragen.some((v) => v.id === id))));
    const score = Object.keys(waarden).reduce((s, k) => s + (uniek.has(k) ? 2 : ids.has(k) ? 1 : 0), 0);
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Power Automate-mail
// ---------------------------------------------------------------------------

/** Onderwerp dat de flow gebruikt; daaraan herkent de intake een formulierreactie. */
export const FLOW_ONDERWERP = "Forms-reactie";

export function isFlowMail(onderwerp: string | null | undefined): boolean {
  return new RegExp(`^${FLOW_ONDERWERP}\\b`, "i").test(kaalOnderwerp(onderwerp));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * Alle mogelijke JSON-objecten in een tekst: vanaf elke "{" tot de bijpassende "}" (accolades binnen strings tellen
 * niet mee). Harde regelafbrekingen binnen een string (door de mailopmaak) worden "\n".
 */
function objectenIn(tekst: string): string[] {
  const uit: string[] = [];
  for (let start = tekst.indexOf("{"); start >= 0 && uit.length < 200; start = tekst.indexOf("{", start + 1)) {
    let diepte = 0;
    let inString = false;
    let escape = false;
    let stuk = "";
    for (let i = start; i < tekst.length; i++) {
      const c = tekst[i];
      if (inString) {
        if (escape) escape = false;
        else if (c === "\\") escape = true;
        else if (c === '"') inString = false;
        if (c === "\r") continue;
        stuk += c === "\n" ? "\\n" : c;
        continue;
      }
      stuk += c;
      if (c === '"') inString = true;
      else if (c === "{") diepte++;
      else if (c === "}" && --diepte === 0) {
        uit.push(stuk);
        break;
      }
    }
  }
  return uit;
}

/**
 * Het JSON-object in de mailtekst (de flow zet de uitvoer van "Reactiedetails ophalen" in de body): het eerste dat
 * parset en, als formulierdefinities zijn meegegeven, vraag-ID's van een bekend formulier bevat. Tekst, handtekening
 * of disclaimer met accolades eromheen stoort niet.
 */
export function jsonUitTekst(body: string, defs?: FormDefinitie[]): Record<string, unknown> | null {
  const ids = defs ? new Set(defs.flatMap((d) => d.vragen.map((v) => v.id))) : null;
  for (const variant of [body, decodeEntities(body)]) {
    for (const kandidaat of objectenIn(variant)) {
      try {
        const v = JSON.parse(kandidaat);
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        if (ids && !Object.keys(v).some((k) => ids.has(k))) continue;
        return v as Record<string, unknown>;
      } catch {
        // volgende kandidaat
      }
    }
  }
  return null;
}

/** Vaste terugval-ID voor een reactie zonder antwoord-ID: formulier + indientijd + antwoorden, sleutels gesorteerd. */
function terugvalId(formId: string, ingediend: string | null, waarden: Record<string, unknown>, def: FormDefinitie): string {
  const ids = new Set(def.vragen.map((v) => v.id));
  const antwoorden = Object.keys(waarden)
    .filter((k) => ids.has(k))
    .sort()
    .map((k) => [k, waarden[k] === null || waarden[k] === undefined ? null : String(waarden[k]).trim()]);
  return `sha-${createHash("sha256").update(JSON.stringify({ formId, ingediend, antwoorden })).digest("hex").slice(0, 24)}`;
}

// ---------------------------------------------------------------------------
// Tijden (Forms en Excel): met zone zoals opgegeven, zonder zone als Nederlandse tijd
// ---------------------------------------------------------------------------

const AMSTERDAM = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Amsterdam",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Verschil (ms) tussen Nederlandse tijd en UTC op dit moment. */
function amsterdamVerschil(utc: number): number {
  const p = Object.fromEntries(AMSTERDAM.formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second)) - Math.floor(utc / 1000) * 1000;
}

/** Een tijd zonder zone ("wandklok" in Nederland) als moment. */
export function nederlandseTijd(jaar: number, maand: number, dag: number, uur = 0, minuut = 0, seconde = 0): Date | null {
  const gok = Date.UTC(jaar, maand - 1, dag, uur, minuut, seconde);
  if (!Number.isFinite(gok) || maand < 1 || maand > 12 || dag < 1 || dag > 31 || uur > 23 || minuut > 59 || seconde > 59) return null;
  let t = gok - amsterdamVerschil(gok);
  t = gok - amsterdamVerschil(t);
  return new Date(t);
}

/**
 * Leest een indientijd uit Forms of Excel: een Date (Excel-cel), een serieel Excel-getal, ISO-tekst, of tekst als
 * "11/20/2026 10:15:00 AM" (Engelse export) of "20-11-2026 10:15" (Nederlandse export). Zonder zone: Nederlandse tijd.
 */
export function leesTijd(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    // SheetJS geeft de wandklok van de cel als lokale tijd van deze server.
    return nederlandseTijd(v.getFullYear(), v.getMonth() + 1, v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds());
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v <= 0) return null;
    const d = XLSX.SSF.parse_date_code(v);
    return d ? nederlandseTijd(d.y, d.m, d.d, d.H, d.M, Math.round(d.S)) : null;
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const d = new Date(s.replace(" ", "T"));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/);
  if (m) return nederlandseTijd(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  // Engels: maand/dag/jaar met AM/PM (of 24-uurs).
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (m) {
    let uur = +(m[4] ?? 0);
    if (m[7]) uur = (uur % 12) + (m[7].toUpperCase() === "PM" ? 12 : 0);
    return nederlandseTijd(+m[3], +m[1], +m[2], uur, +(m[5] ?? 0), +(m[6] ?? 0));
  }
  // Nederlands: dag-maand-jaar (ook met / of .).
  m = s.match(/^(\d{1,2})[-.](\d{1,2})[-.](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) return nederlandseTijd(+m[3], +m[2], +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return null;
}

/**
 * Leest een reactie uit de flow-mail. Onderwerp: "Forms-reactie <reactie-ID>"; tekst: de JSON van
 * "Reactiedetails ophalen" (sleutels = vraag-ID's, plus `responder` en `submitDate`).
 */
export function parseFlowMail(onderwerp: string | null, body: string | null, defs: FormDefinitie[]): { def: FormDefinitie; ruw: RuweReactie } | null {
  const json = jsonUitTekst(body ?? "", defs);
  if (!json) return null;
  const def = kiesDefinitie(json, defs);
  if (!def) return null;
  // Antwoord-ID uit het onderwerp: alleen de cijfers ("Forms-reactie (12)" / "#12" → "12").
  const uitOnderwerp = kaalOnderwerp(onderwerp).match(new RegExp(`^${FLOW_ONDERWERP}\\D*?(\\d+)`, "i"))?.[1] ?? null;
  const datum = tekst(json.submitDate) ?? tekst(json.SubmitDate);
  const externId = tekst(json.responseId) ?? tekst(json.ResponseId) ?? uitOnderwerp ?? terugvalId(def.id, datum, json, def);
  return { def, ruw: { formId: def.id, externId, ingediendOp: leesTijd(datum), waarden: json } };
}

// ---------------------------------------------------------------------------
// Excel-export van Forms
// ---------------------------------------------------------------------------

const vergelijk = (s: unknown) => normalizeText(String(s ?? "")).replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Leest een Excel-export ("Openen in Excel" / "Antwoorden downloaden") van een van de formulieren. Kolommen: ID,
 * begin- en eindtijd, e-mail, naam, daarna één kolom per vraag met de vraagtekst als kop (dubbele koppen zoals
 * "Eventuele toelichting" worden op volgorde gekoppeld).
 */
export function parseFormsExcel(buf: ArrayBuffer | Buffer, defs: FormDefinitie[]): { def: FormDefinitie; reacties: RuweReactie[] } {
  const wb = XLSX.read(buf, { type: Buffer.isBuffer(buf) ? "buffer" : "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error("Leeg Excel-bestand");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  const kop = (rows[0] ?? []).map(vergelijk);
  if (!kop.length) throw new Error("Geen kopregel gevonden");

  // Formulier kiezen: welke definitie heeft de meeste vraagtitels in de kopregel?
  let def: FormDefinitie | null = null;
  let kolommen: Array<number | null> = [];
  let bestScore = 0;
  for (const d of defs) {
    const pos: Array<number | null> = [];
    let vanaf = 0;
    for (const v of d.vragen) {
      const t = vergelijk(v.titel);
      let idx = kop.findIndex((k, i) => i >= vanaf && k === t);
      if (idx < 0) idx = kop.findIndex((k, i) => i >= vanaf && k.length > 10 && (k.startsWith(t.slice(0, 40)) || t.startsWith(k.slice(0, 40))));
      pos.push(idx >= 0 ? idx : null);
      if (idx >= 0) vanaf = idx + 1;
    }
    const score = pos.filter((p) => p !== null).length;
    if (score > bestScore) {
      bestScore = score;
      def = d;
      kolommen = pos;
    }
  }
  if (!def || bestScore < Math.min(5, def.vragen.length)) throw new Error("Dit lijkt geen export van een van de tevredenheidsformulieren (vraagkoppen niet herkend)");

  const idKol = kop.findIndex((k) => k === "id");
  const tijdKol = [kop.findIndex((k) => /voltooi|completion/.test(k)), kop.findIndex((k) => /begintijd|start time/.test(k))].find((i) => i >= 0) ?? -1;
  const reacties: RuweReactie[] = [];
  for (const row of rows.slice(1)) {
    if (!row || row.every((c) => c === null || c === "")) continue;
    const waarden: Record<string, unknown> = {};
    def.vragen.forEach((v, i) => {
      const k = kolommen[i];
      if (k !== null && k !== undefined) waarden[v.id] = row[k];
    });
    const tijd = tijdKol >= 0 ? row[tijdKol] : null;
    const ingediendOp = leesTijd(tijd);
    const id = idKol >= 0 ? tekst(row[idKol]) : null;
    reacties.push({
      formId: def.id,
      externId: id ?? terugvalId(def.id, ingediendOp?.toISOString() ?? null, waarden, def),
      ingediendOp,
      waarden,
    });
  }
  return { def, reacties };
}

// ---------------------------------------------------------------------------
// Koppelen aan een uitnodiging
// ---------------------------------------------------------------------------

export interface KoppelKandidaat {
  id: string;
  soort: "medewerker" | "jaarlijks";
  status: string;
  medewerkerNaam: string | null;
  klant: { naam: string; aliassen: string[] } | null;
  projectNaam: string | null;
  verstuurdOp: Date | null;
  ronde: string;
  /** Inzet van de uitnodiging; uitnodigingen van dezelfde inzet gelden als één kandidaat. */
  inzetId?: string | null;
}

/** Extra context voor het koppelen: alle medewerkers (namen) en alle klanten, niet alleen die met een uitnodiging. */
export interface KoppelContext {
  medewerkers?: string[];
  klanten?: Array<{ naam: string; aliassen: string[] }>;
}

/**
 * Klant-score vanaf waar de organisatie uit een formulier als "deze klant" telt. Eén gedeeld woord ("Gemeente",
 * "Provincie") geeft 2 en is dus niet genoeg; een exacte naam of alias geeft 100.
 */
export const KLANT_DREMPEL = 4;

export function klantPast(organisatie: string | null | undefined, klant: { naam: string; aliassen: string[] } | null | undefined): boolean {
  return Boolean(organisatie && klant && scoreKlant(organisatie, klant) >= KLANT_DREMPEL);
}

const OPEN = ["klaar", "verstuurd", "andere_persoon"];

function naamDelen(s: string): string[] {
  return normalizeText(s)
    .replace(/[-‐‑]/g, " ")
    .replace(/[^a-z. ]/g, "")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Bijna dezelfde naam: zelfde eerste letter van de voornaam en een achternaam (alles na de voornaam, met
 * tussenvoegsels, zonder spaties en koppeltekens) van minstens 5 letters die op hooguit één letter verschilt
 * ("Jan Janssen" ~ "Jan Jansen", "Mohamed El-Amrani" ~ "Mohamed el Amrani").
 */
export function bijnaZelfdePersoon(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const pa = naamDelen(a);
  const pb = naamDelen(b);
  if (pa.length < 2 || pb.length < 2 || pa[0][0] !== pb[0][0]) return false;
  const ra = pa.slice(1).join("").replace(/\./g, "");
  const rb = pb.slice(1).join("").replace(/\./g, "");
  return ra.length >= 5 && rb.length >= 5 && levenshtein(ra, rb) <= 1;
}

/** Komt de ingevulde medewerkernaam overeen met de medewerker van de uitnodiging? */
export function zelfdePersoon(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  if (normalizePersonName(a) === normalizePersonName(b) || personMatchKey(a) === personMatchKey(b)) return true;
  // Alleen voornaam of alleen achternaam ingevuld ("Boris", "Jansen"): één token dat in de volledige naam voorkomt.
  const ta = normalizeText(a).split(/\s+/).filter((t) => t.length >= 3);
  const tb = normalizeText(b).split(/\s+/).filter((t) => t.length >= 3);
  return ta.length === 1 ? tb.includes(ta[0]) : tb.length === 1 ? ta.includes(tb[0]) : false;
}

type Gescoord = { k: KoppelKandidaat; score: number; recent: number; klantOk: boolean; projectOk: boolean; groep: string };

/**
 * Kiest de uitnodiging waar een reactie bij hoort. Bij twijfel geen koppeling: de reactie blijft dan los staan
 * ("zonder uitnodiging") en is op de reactiepagina met één klik te koppelen.
 *
 * Medewerkerformulier: de medewerker moet overeenkomen. Horen de passende uitnodigingen bij meer dan één inzet
 * (zelfde medewerker bij twee klanten, of naamgenoten), dan alleen koppelen als de organisatie bij de klant past
 * (score ≥ 4) of het project overeenkomt, en alleen als dat precies één inzet aanwijst. Een losse voor- of achternaam
 * die op meerdere medewerkers past, koppelt niet. Eén tikfout in de achternaam mag als de klant past. Is het
 * medewerkerveld leeg of onherkenbaar, dan telt een organisatie die bij precies één klant past met precies één
 * verstuurde uitnodiging.
 *
 * Jaarlijks formulier: de organisatie moet bij de klant passen (score ≥ 4).
 *
 * Binnen dezelfde inzet wint een openstaande uitnodiging die vóór het invullen is verstuurd, en daarvan de meest
 * recente. Uitnodigingen die pas ná het invullen zijn verstuurd vallen af.
 */
export function kiesEnquete(
  r: Pick<Reactie, "medewerkerTekst" | "organisatie" | "projectTekst" | "ingediendOp">,
  soort: "medewerker" | "jaarlijks",
  kandidaten: KoppelKandidaat[],
  ctx: KoppelContext = {},
): KoppelKandidaat | null {
  const ingediend = r.ingediendOp?.getTime() ?? Date.now();
  const inVenster = kandidaten
    .filter((k) => k.soort === soort)
    // Een reactie van vóór het versturen (of ruim vóór de ronde) hoort niet bij die uitnodiging.
    .filter((k) => (k.verstuurdOp ? k.verstuurdOp.getTime() <= ingediend + 86_400_000 : Date.parse(k.ronde) <= ingediend + 30 * 86_400_000));

  const scoor = (k: KoppelKandidaat): Gescoord => {
    const klantScore = k.klant && r.organisatie ? scoreKlant(r.organisatie, k.klant) : 0;
    const klantOk = klantScore >= KLANT_DREMPEL;
    const projectScore = r.projectTekst && k.projectNaam ? tokenOverlap(r.projectTekst, k.projectNaam) : 0;
    let score = (klantOk ? 10 : 0) + Math.min(klantScore, 100) / 20 + 3 * projectScore;
    if (OPEN.includes(k.status)) score += 5;
    const verstuurd = k.verstuurdOp?.getTime() ?? null;
    if (verstuurd !== null && verstuurd <= ingediend + 60_000) score += 3;
    const groep = k.inzetId ?? `${normalizeText(k.medewerkerNaam)}|${normalizeText(k.klant?.naam)}|${normalizeText(k.projectNaam)}`;
    return { k, score, recent: verstuurd ?? Date.parse(k.ronde), klantOk, projectOk: projectScore > 0, groep };
  };
  const beste = (lijst: Gescoord[]) => [...lijst].sort((a, b) => b.score - a.score || b.recent - a.recent)[0]?.k ?? null;

  if (soort === "jaarlijks") {
    const passend = inVenster.map(scoor).filter((g) => g.klantOk);
    // Organisatie past bij meer dan één klant: niet gokken.
    if (new Set(passend.map((g) => normalizeText(g.k.klant?.naam))).size > 1) return null;
    return beste(passend);
  }

  const tekst = r.medewerkerTekst?.trim() || null;
  const losseNaam = Boolean(tekst && naamDelen(tekst).length === 1);
  const uniekeNamen = (namen: Array<string | null>) => new Set(namen.filter(Boolean).map((n) => normalizeText(n))).size;

  if (tekst && losseNaam && ctx.medewerkers && uniekeNamen(ctx.medewerkers.filter((m) => zelfdePersoon(tekst, m))) > 1) return null;
  let treffers = tekst ? inVenster.filter((k) => zelfdePersoon(tekst, k.medewerkerNaam)) : [];
  if (losseNaam && uniekeNamen(treffers.map((k) => k.medewerkerNaam)) > 1) return null;
  if (!treffers.length && tekst) {
    // Eén tikfout of koppelteken-variant, alleen als de klant ook past.
    treffers = inVenster.filter((k) => bijnaZelfdePersoon(tekst, k.medewerkerNaam) && klantPast(r.organisatie, k.klant));
    if (uniekeNamen(treffers.map((k) => k.medewerkerNaam)) > 1) return null;
  }

  if (!treffers.length) {
    // Medewerker leeg of onherkenbaar: alleen koppelen via de organisatie (precies één klant, precies één verstuurde uitnodiging).
    const herkend =
      tekst &&
      ([...(ctx.medewerkers ?? []), ...inVenster.map((k) => k.medewerkerNaam)] as Array<string | null>).some((m) => zelfdePersoon(tekst, m) || bijnaZelfdePersoon(tekst, m));
    if (herkend || !r.organisatie) return null;
    const klantenLijst = ctx.klanten ?? [...new Map(inVenster.filter((k) => k.klant).map((k) => [normalizeText(k.klant!.naam), k.klant!])).values()];
    const passendeKlanten = klantenLijst.filter((k) => klantPast(r.organisatie, k));
    if (passendeKlanten.length !== 1) return null;
    const klantNaam = normalizeText(passendeKlanten[0].naam);
    const open = inVenster.filter((k) => k.status === "verstuurd" && normalizeText(k.klant?.naam) === klantNaam);
    return open.length === 1 ? open[0] : null;
  }

  const gescoord = treffers.map(scoor);
  if (new Set(gescoord.map((g) => g.groep)).size === 1) return beste(gescoord);
  // Meer dan één inzet: klant of project moet de doorslag geven.
  const bewijs = (g: Gescoord) => (g.klantOk ? 1 : 0) + (g.projectOk ? 1 : 0);
  const max = Math.max(...gescoord.map(bewijs));
  if (max === 0) return null;
  let top = gescoord.filter((g) => bewijs(g) === max);
  if (new Set(top.map((g) => g.groep)).size > 1) {
    const open = top.filter((g) => OPEN.includes(g.k.status));
    if (new Set(open.map((g) => g.groep)).size !== 1) return null;
    top = open;
  }
  return beste(top);
}
