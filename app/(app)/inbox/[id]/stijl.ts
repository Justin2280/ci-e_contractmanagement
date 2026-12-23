/**
 * Vaste klassen voor de mail en de beoordeelschermen, zodat meldingen en keuzelijsten overal hetzelfde zijn.
 * Bewust geen "use client": de pagina (server) en de panelen (browser) gebruiken ze allebei.
 */
const vlak = "rounded-md border px-3 py-2 text-sm";
export const MELDING = {
  letOp: `${vlak} border-amber-300 bg-amber-50 text-amber-950`,
  uitleg: `${vlak} border-sky-200 bg-sky-50 text-sky-950`,
  fout: `${vlak} border-red-200 bg-red-50 text-red-950`,
  gelukt: `${vlak} border-emerald-300 bg-emerald-50 text-emerald-950`,
  rustig: `${vlak} bg-card`,
} as const;

/** Vinkje dat je bewust moet zetten (bv. een tariefverlaging), zoals op de inzetpagina. */
export const AKKOORD = "mt-1 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900";

/** Keuzelijst met dezelfde hoogte, rand en letter als het invoerveld ernaast; de breedte geef je zelf mee. */
export const KEUZE_BASIS = "h-8 min-w-0 rounded-lg border bg-background px-2 text-base text-foreground md:text-sm";
export const KEUZE = `${KEUZE_BASIS} w-full border-input`;

/** Label met het veld eronder. De tekst is grijs, wat je invult niet. */
export const VELD = "flex min-w-0 flex-col gap-1 text-xs text-muted-foreground [&_input]:text-foreground";

/** Onderaan een beoordeling: wat er nog moet gebeuren, de knop en de uitkomst. */
export const AFSLUITING = "flex flex-wrap items-center gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10";
/** De knop daarin: een lange tekst loopt op een smalle telefoon door op een tweede regel. */
export const AFSLUITKNOP = "h-auto min-h-8 max-w-full py-1 whitespace-normal";
