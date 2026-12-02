import { z } from "zod";

const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
/** Dagen per maand in een gewoon jaar (29 februari bestaat niet elk jaar en wordt 28 februari). */
const DAGEN_IN_MAAND = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Een geldige "MM-DD" (maand 1–12, dag die in elk jaar bestaat; 02-29 → 02-28), of null. */
export function normaliseerMaandDag(waarde: string | null | undefined): string | null {
  const m = String(waarde ?? "").trim().match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const uit = maandDagUitInvoer(m[2], m[1]);
  return uit.ok ? uit.waarde : null;
}

/** Dag en maand uit het instellingenformulier → "MM-DD", of een foutmelding in gewone taal. */
export function maandDagUitInvoer(
  dag: string | number | null | undefined,
  maand: string | number | null | undefined,
  opts: { veld?: string } = {},
): { ok: true; waarde: string } | { ok: false; fout: string } {
  const voorbeeld = "Kies een bestaande dag en maand, bijvoorbeeld 15 januari.";
  const veld = opts.veld ?? "Datum voor het jaarlijkse formulier";
  const d = Number(String(dag ?? "").trim());
  const m = Number(String(maand ?? "").trim());
  if (!String(dag ?? "").trim() || !String(maand ?? "").trim() || !Number.isInteger(d) || !Number.isInteger(m) || m < 1 || m > 12 || d < 1 || d > 31) {
    return { ok: false, fout: `${veld} is niet geldig. ${voorbeeld}` };
  }
  const max = m === 2 ? 29 : DAGEN_IN_MAAND[m - 1];
  if (d > max) return { ok: false, fout: `${MAANDEN[m - 1].charAt(0).toUpperCase()}${MAANDEN[m - 1].slice(1)} heeft geen ${d} dagen. ${voorbeeld}` };
  const echt = Math.min(d, DAGEN_IN_MAAND[m - 1]);
  return { ok: true, waarde: `${String(m).padStart(2, "0")}-${String(echt).padStart(2, "0")}` };
}

/** Maand-dag uit een formulier met een dag- en een maandveld; beide leeg = geen waarde (null). */
export function optioneleMaandDag(dag: unknown, maand: unknown, veld: string): { ok: true; waarde: string | null } | { ok: false; fout: string } {
  const d = String(dag ?? "").trim();
  const m = String(maand ?? "").trim();
  if (!d && !m) return { ok: true, waarde: null };
  if (!d || !m) return { ok: false, fout: `${veld}: vul zowel de dag als de maand in, of laat beide leeg.` };
  return maandDagUitInvoer(d, m, { veld });
}

export const SettingsSchema = z.object({
  verlengingDagenVooraf: z.number().int().min(7).max(365).default(60),
  indexatieWekenVooraf: z.number().int().min(1).max(26).default(6),
  /**
   * "MM-DD" waarop bij indexatie achteraf (correctie) het percentage wordt aangevraagd; CBS-cijfers over Q2 zijn dan bekend.
   * Een ongeldige opgeslagen waarde valt terug op 15 september (en laat niet alle instellingen terugvallen).
   */
  indexatieAchterafAanvraagMoment: z
    .string()
    .transform((s) => normaliseerMaandDag(s) ?? "09-15")
    .default("09-15"),
  /** Dagen na het versturen van een mail waarna we zonder reactie een herinnering willen sturen. */
  opvolgenNaDagen: z.number().int().min(1).max(90).default(14),
  /** Zonder indexatieclausule: na hoeveel maanden zonder tariefwijziging stellen we een verhoging voor. */
  indexatieVoorstelNaMaanden: z.number().int().min(6).max(60).default(12),
  contractOpvragenDagenNaStart: z.number().int().min(0).max(120).default(14),
  einddatumControleKwartaal: z.boolean().default(true),
  /** Dagen na een verstreken vaste einddatum waarna "einde beoordelen" uiterlijk moet zijn beslist. */
  eindeBeoordelenDagenNa: z.number().int().min(0).max(90).default(14),
  /** Weekdag van de (enige) wekelijkse herinneringsmail: 1 = maandag … 7 = zondag. */
  reminderWeekdag: z.number().int().min(1).max(7).default(1),
  /** Maandelijks overzicht van lopende en toekomstige inzetten voor de directie. */
  maandoverzichtActief: z.boolean().default(true),
  maandoverzichtOntvangers: z.string().default("directie@ci-engineers.com"),
  maandoverzichtDag: z.number().int().min(1).max(28).default(1),
  /** Klanttevredenheid: medewerkerformulier een maand na de start (daarna jaarlijks) en het jaarlijkse algemene formulier. */
  tevredenheidActief: z.boolean().default(true),
  tevredenheidFormMedewerker: z
    .string()
    .default("https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=_-onPoyrZEim0Kji_7FvquDqbNXL21VBvlWq-BwfyRJUMTlSUUxBR0ZWVFRNUVc2MDYwUFFaNzkwRy4u"),
  tevredenheidFormJaarlijks: z
    .string()
    .default("https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=_-onPoyrZEim0Kji_7FvquDqbNXL21VBvlWq-BwfyRJUODlUSVJLQk9KMFk1VFo2N0dUMDZQS0s1MS4u"),
  /**
   * "MM-DD" waarop het jaarlijkse formulier naar alle klanten van het afgelopen jaar gaat. 29 februari wordt 28 februari;
   * een ongeldige opgeslagen waarde valt terug op 15 januari (zodat de planning nooit vastloopt).
   */
  tevredenheidJaarlijksDatum: z
    .string()
    .transform((s) => normaliseerMaandDag(s) ?? "01-15")
    .default("01-15"),
  /** Rondes die langer dan zoveel dagen geleden vielen, worden niet meer ingehaald. */
  tevredenheidInhaalDagen: z.number().int().min(0).max(365).default(30),
  /** Interne mail aan de medewerker: wie is je projectleider? (alleen als die nog niet bekend is) */
  tevredenheidMedewerkerVragen: z.boolean().default(false),
  stijlInstructies: z.string().default(""),
  afzenderNaam: z.string().default("CI-Engineers"),
  handtekening: z.string().default(""),
  /** Standaard cc-adres(sen) bij externe conceptmails, bv. directie@ci-engineers.com */
  standaardCc: z.string().default(""),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});
