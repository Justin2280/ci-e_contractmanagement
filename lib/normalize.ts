/**
 * Name/text normalisation helpers used for matching Excel rows, LLM output
 * and existing database records.
 */

const TITLES = /^(dhr\.?|mevr\.?|mw\.?|mr\.?|de heer|mevrouw|ing\.?|ir\.?|drs\.?)\s+/i;

export function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Lowercase, no diacritics, single spaces. */
export function normalizeText(s: string | null | undefined): string {
  return stripDiacritics(String(s ?? ""))
    .toLowerCase()
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TUSSENVOEGSEL = /^(van|de|der|den|het|ter|ten|te|von|le|la|du|des|in|op|'t|t)$/;

export interface PersoonsnaamDelen {
  /** Achternaam zonder tussenvoegsels ("vries"). */
  achternaam: string;
  /** Tussenvoegsels in volgorde ("van der"). */
  tussenvoegsels: string;
  /** Voornamen en voorletters zoals opgegeven; opeenvolgende voorletters samengevoegd ("jan", "ws", "jan p"). */
  voornamen: string;
  /** Alle voorletters ("ws" voor "W.S.", "w" voor "Walter", "jp" voor "Jan Peter"). */
  voorletters: string;
}

/**
 * Splitst een persoonsnaam in voornamen/voorletters, tussenvoegsels en achternaam, zonder
 * titels. Tussenvoegsels worden herkend vóór de voorletters ("Jan de Vries": "de" is geen
 * voorletter). "Epker, A. (Andre)" en "Weert, Justin de" (achternaam eerst) worden omgedraaid.
 */
export function persoonsnaamDelen(raw: string | null | undefined): PersoonsnaamDelen {
  let s = normalizeText(raw);
  for (let i = 0; i < 3 && TITLES.test(s); i++) s = s.replace(TITLES, "").trim();
  if (!s) return { achternaam: "", tussenvoegsels: "", voornamen: "", voorletters: "" };
  // "Epker, A. (Andre)" -> "a. epker"; "Weert, Justin de" -> "justin de weert"
  const comma = s.match(/^([^,]+),\s*(.+)$/);
  if (comma) {
    const restDelen = comma[2].replace(/\(.*?\)/g, " ").trim().split(/\s+/);
    // Tussenvoegsels achter de voornaam ("Justin de") horen vóór de achternaam.
    const tv: string[] = [];
    while (restDelen.length > 1 && TUSSENVOEGSEL.test(restDelen[restDelen.length - 1])) tv.unshift(restDelen.pop()!);
    s = `${restDelen.join(" ")} ${tv.join(" ")} ${comma[1]}`;
  }
  s = s.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  const parts = s.split(" ").filter(Boolean);
  if (parts.length === 1) return { achternaam: parts[0].replace(/\./g, ""), tussenvoegsels: "", voornamen: "", voorletters: "" };
  // Het eerste tussenvoegsel (niet het laatste woord, geen voorletter met punt) begint de achternaam;
  // zonder tussenvoegsel is het laatste woord de achternaam.
  let tvStart = parts.findIndex((p, i) => i < parts.length - 1 && !p.includes(".") && TUSSENVOEGSEL.test(p));
  if (tvStart < 0) tvStart = parts.length - 1;
  const achter = parts.slice(tvStart).map((p) => p.replace(/\./g, ""));
  const tussen: string[] = [];
  while (achter.length > 1 && TUSSENVOEGSEL.test(achter[0])) tussen.push(achter.shift()!);
  // Voornamen: "W.S." en losse letters zijn voorletters; opeenvolgende voorletters worden één blok ("w. s." -> "ws").
  const blokken: string[] = [];
  let letters = "";
  let voorletters = "";
  for (const p of parts.slice(0, tvStart)) {
    const bare = p.replace(/[^a-z-]/g, "");
    if (!bare) continue;
    if (p.includes(".") || bare.length === 1) {
      letters += bare.replace(/-/g, "");
      voorletters += bare.replace(/-/g, "");
    } else {
      if (letters) blokken.push(letters);
      letters = "";
      blokken.push(bare);
      voorletters += bare[0];
    }
  }
  if (letters) blokken.push(letters);
  return { achternaam: achter.join(" "), tussenvoegsels: tussen.join(" "), voornamen: blokken.join(" "), voorletters };
}

/**
 * Volledige genormaliseerde naam: "<achternaam> <tussenvoegsels> <voornamen/voorletters>", zonder
 * titels. "Dhr. W.S. Terpstra" en "Dhr W.S. Terpstra " geven allebei "terpstra ws"; "Jan de Vries"
 * ("vries de jan") en "Johan de Vries" ("vries de johan") verschillen. Dit is de identiteit van een
 * medewerker: alleen echt gelijke namen vallen samen. Kandidaten zoeken gaat met `personMatchKey`.
 */
export function normalizePersonName(raw: string | null | undefined): string {
  const d = persoonsnaamDelen(raw);
  return [d.achternaam, d.tussenvoegsels, d.voornamen].filter(Boolean).join(" ");
}

/**
 * Sleutel om KANDIDATEN te vinden (geen identiteit): achternaam zonder tussenvoegsels + eerste
 * voorletter, bv. "terpstra w" voor zowel "Walter Terpstra" als "W.S. Terpstra".
 */
export function personMatchKey(raw: string | null | undefined): string {
  const d = persoonsnaamDelen(raw);
  return [d.achternaam, d.voorletters.slice(0, 1)].filter(Boolean).join(" ");
}

export type PersoonMatchSterkte = "zelfde" | "sterk" | "zwak" | "geen";

/**
 * Vergelijkt twee persoonsnamen. `zelfde`: volledige naam gelijk. `sterk`: zelfde achternaam
 * (en tussenvoegsels, als beide die noemen) en voorletters die overeenkomen ("Walter Terpstra" /
 * "W.S. Terpstra"), zonder twee verschillende uitgeschreven voornamen ("Jan" / "Johan"). `zwak`:
 * alleen de achternaam komt overeen. `geen`: andere achternaam.
 */
export function vergelijkPersoon(a: string | null | undefined, b: string | null | undefined): PersoonMatchSterkte {
  const x = persoonsnaamDelen(a);
  const y = persoonsnaamDelen(b);
  if (!x.achternaam || x.achternaam !== y.achternaam) return "geen";
  if (normalizePersonName(a) === normalizePersonName(b)) return "zelfde";
  if (x.tussenvoegsels && y.tussenvoegsels && x.tussenvoegsels !== y.tussenvoegsels) return "zwak";
  if (!x.voorletters || !y.voorletters) return "zwak";
  const [kort, lang] = x.voorletters.length <= y.voorletters.length ? [x.voorletters, y.voorletters] : [y.voorletters, x.voorletters];
  if (!lang.startsWith(kort)) return "zwak";
  // Twee uitgeschreven eerste voornamen die verschillen ("jan" / "johan") zijn verschillende mensen.
  const vx = x.voornamen.split(" ")[0];
  const vy = y.voornamen.split(" ")[0];
  const uitgeschreven = (v: string, d: PersoonsnaamDelen) => v.length > 1 && !d.voorletters.startsWith(v);
  if (uitgeschreven(vx, x) && uitgeschreven(vy, y) && vx !== vy) return "zwak";
  return "sterk";
}

/** Normalises a client/company name: strips legal suffixes and punctuation. */
export function normalizeCompanyName(raw: string | null | undefined): string {
  return normalizeText(raw)
    .replace(/\b(b\.?v\.?|n\.?v\.?|v\.?o\.?f\.?|bv|nv|vof|gmbh|s\.?a\.?)\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Generieke woorden in bedrijfsnamen die niets zeggen over wélk bedrijf het is.
 * "Bouwcombinatie Nieuw-Zuid" en "Combinatie Vught Verdiept" delen alleen zo'n woord.
 */
const GENERIC_COMPANY_WORDS = new Set([
  "combinatie",
  "bouwcombinatie",
  "bouw",
  "infra",
  "infrastructuur",
  "construction",
  "constructie",
  "groep",
  "group",
  "holding",
  "nederland",
  "netherlands",
  "projecten",
  "project",
  "engineering",
  "engineers",
  "consultants",
  "consultancy",
  "bouwbedrijf",
  "aannemersbedrijf",
  "aannemers",
  "aannemer",
  "international",
  "services",
  "civiel",
  "techniek",
  "werken",
]);

/** Distinctieve tokens van een bedrijfsnaam: zonder rechtsvorm en zonder generieke woorden. */
export function companyTokens(raw: string | null | undefined): string[] {
  return tokens(normalizeCompanyName(raw)).filter((t) => !GENERIC_COMPANY_WORDS.has(t));
}

/** Normalises a contract number: uppercase, no spaces, unify dashes. */
export function normalizeContractNumber(raw: string | null | undefined): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[–—]/g, "-")
    .trim();
}

/** Small Levenshtein for typo-tolerant token matching. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Tokens (>=3 chars) of a normalised string, punctuation stripped. */
export function tokens(s: string | null | undefined): string[] {
  return normalizeText(s)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

/** Number of query tokens that (fuzzily) occur in the haystack tokens. */
export function tokenOverlap(query: string | null | undefined, haystack: string | null | undefined): number {
  const hay = tokens(haystack);
  return tokens(query).filter((q) =>
    hay.some((h) => h === q || (q.length >= 4 && (h.includes(q) || q.includes(h))) || (q.length >= 5 && levenshtein(q, h) <= 1)),
  ).length;
}
