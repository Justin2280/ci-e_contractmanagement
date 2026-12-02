import { eq } from "drizzle-orm";
import type { db } from "@/lib/db";
import { medewerkers } from "@/lib/db/schema";
import { normalizePersonName, vergelijkPersoon } from "@/lib/normalize";

export interface MedewerkerKandidaat {
  id: string;
  label: string;
  score: number;
}

export interface MedewerkerMatch {
  /** Automatisch gekozen medewerker; alleen bij een sterke, eenduidige treffer. */
  medewerkerId: string | null;
  kandidaten: MedewerkerKandidaat[];
  /** Beste kandidaat (ook bij een zwakke treffer), om zijn inzetten als keuze te tonen. */
  voorgesteldId: string | null;
  /** Er zijn kandidaten maar geen automatische keuze: de beoordelaar moet zelf kiezen. */
  keuzeNodig: boolean;
  waarschuwing: string | null;
}

export const WAARSCHUWING_ALLEEN_ACHTERNAAM = "Alleen de achternaam komt overeen: controleer of dit dezelfde persoon is.";

/**
 * Zoekt de medewerker bij een naam uit een document. Automatisch kiezen gebeurt alleen bij een
 * sterke treffer: de volledige naam, of achternaam + voorletter(s) die overeenkomen, en geen
 * tweede kandidaat met dezelfde score. Alleen dezelfde achternaam ("Walter Terpstra" tegen
 * "Karin Terpstra") is een suggestie met waarschuwing; de beoordelaar kiest dan zelf.
 */
export function matchMedewerker(naam: string, lijst: Array<{ id: string; naam: string; actief?: boolean }>): MedewerkerMatch {
  const kandidaten = lijst
    .map((m) => {
      const sterkte = vergelijkPersoon(naam, m.naam);
      const score = sterkte === "zelfde" ? 100 : sterkte === "sterk" ? 90 : sterkte === "zwak" ? 50 : 0;
      const uitDienst = m.actief === false;
      return { id: m.id, label: uitDienst ? `${m.naam} (uit dienst)` : m.naam, score: uitDienst ? Math.max(score - 1, 0) : score, uitDienst };
    })
    .filter((k) => k.score > 0)
    .sort((a, b) => b.score - a.score);
  const top = kandidaten[0];
  const tweede = kandidaten[1];
  const eenduidig = Boolean(top && top.score >= 90 && !(tweede && tweede.score >= top.score));
  // Iemand die uit dienst is wordt niet automatisch gekozen; de beoordelaar beslist.
  const medewerkerId = top && eenduidig && !top.uitDienst ? top.id : null;
  const waarschuwing = !top
    ? null
    : medewerkerId
      ? null
      : top.uitDienst && eenduidig
        ? `${top.label}: niet automatisch gekozen; kies de medewerker of een nieuwe.`
        : top.score < 90
          ? WAARSCHUWING_ALLEEN_ACHTERNAAM
          : "Meerdere medewerkers passen bij deze naam: kies de juiste.";
  return {
    medewerkerId,
    kandidaten: kandidaten.slice(0, 5).map(({ id, label, score }) => ({ id, label, score })),
    voorgesteldId: top?.id ?? null,
    keuzeNodig: Boolean(top) && !medewerkerId,
    waarschuwing,
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Bestaande medewerker met precies dezelfde (volledige) naam, of een nieuwe. Er wordt vergeleken op
 * de nieuw berekende vorm van `naam`, niet op de opgeslagen kolom (die kan van vóór B-070 zijn).
 * Met `nieuw: true` (de beoordelaar koos "Nieuwe medewerker") komt er altijd een nieuwe medewerker,
 * ook als er een naamgenoot met precies dezelfde naam bestaat.
 */
export async function vindOfMaakMedewerker(
  tx: Tx,
  naam: string,
  opts: { functie?: string | null; nieuw?: boolean } = {},
): Promise<{ id: string; nieuw: boolean }> {
  const schoon = naam.replace(/\s+/g, " ").trim();
  const norm = normalizePersonName(schoon);
  const alle = await tx.query.medewerkers.findMany({ columns: { id: true, naam: true, naamGenormaliseerd: true } });
  const zelfde = alle.find((m) => normalizePersonName(m.naam) === norm);
  if (zelfde && !opts.nieuw) {
    if (zelfde.naamGenormaliseerd !== norm && !alle.some((m) => m.id !== zelfde.id && m.naamGenormaliseerd === norm)) {
      await tx.update(medewerkers).set({ naamGenormaliseerd: norm }).where(eq(medewerkers.id, zelfde.id));
    }
    return { id: zelfde.id, nieuw: false };
  }
  // De unieke index ligt op de opgeslagen kolom: een oude waarde van iemand anders die toevallig gelijk is
  // aan de nieuwe vorm wordt eerst bijgewerkt naar de nieuwe vorm van die persoon.
  let sleutel = norm || schoon.toLowerCase();
  for (const m of alle.filter((x) => x.naamGenormaliseerd === sleutel)) {
    const eigen = normalizePersonName(m.naam);
    if (eigen !== sleutel && !alle.some((x) => x.naamGenormaliseerd === eigen)) {
      await tx.update(medewerkers).set({ naamGenormaliseerd: eigen }).where(eq(medewerkers.id, m.id));
      m.naamGenormaliseerd = eigen;
    }
  }
  // Naamgenoot met precies dezelfde naam: unieke sleutel met volgnummer.
  for (let i = 2; alle.some((x) => x.naamGenormaliseerd === sleutel); i++) sleutel = `${norm} (${i})`;
  const [m] = await tx.insert(medewerkers).values({ naam: schoon, naamGenormaliseerd: sleutel, functie: opts.functie ?? null }).returning({ id: medewerkers.id });
  return { id: m.id, nieuw: true };
}
