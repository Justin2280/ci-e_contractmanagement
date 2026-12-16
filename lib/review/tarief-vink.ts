/**
 * Het vinkje "toepassen" bij een inzet in het beoordelingsscherm, nadat het bedrag is gewijzigd zonder dat de
 * beoordelaar het zelf in die regel typte (de tabel is aangepast, "zonder toeslag" is omgezet, een ander tarief is
 * gekozen). Zonder database: gebruikt in het scherm.
 *
 * Een tarief dat lager is dan het huidige wordt nooit vanzelf toegepast (B-113): de regel gaat uit en de beoordelaar
 * vinkt hem zelf weer aan. Stijgt het bedrag daarna weer tot het huidige tarief of hoger, dan gaat een regel die
 * vanzelf was uitgevinkt weer aan; een regel die de beoordelaar zelf uitvinkte blijft uit.
 */
export function vinkNaBedrag(regel: { toepassen: boolean; autoUit?: boolean; huidigTarief: number | null }, bedrag: number): { toepassen: boolean; autoUit: boolean } {
  const lager = regel.huidigTarief !== null && bedrag < regel.huidigTarief;
  if (lager) return { toepassen: false, autoUit: regel.toepassen || Boolean(regel.autoUit) };
  return { toepassen: regel.toepassen || Boolean(regel.autoUit), autoUit: false };
}

/** Hoger kan een uurtarief niet zijn; een groter getal is een tikfout (en past niet in de database). */
export const MAX_UURTARIEF = 9999.99;

/** Een toeslag per uur (ICT) is een paar euro; een groter bedrag is een tikfout. */
export const MAX_TOESLAG = 50;
