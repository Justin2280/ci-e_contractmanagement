/** Teksten voor een regel met een tevredenheidsactie (Dashboard en Acties). */

interface TevredenheidActie {
  soort: string;
  titel: string;
  inzet?: { medewerker: { naam: string }; klant?: { naam: string } | null } | null;
  klant?: { naam: string } | null;
  enquetes?: Array<{ ontvangerNaam: string | null; ontvangerEmail: string | null; status: string }>;
}

/** Over wie of welke klant de uitnodiging gaat. */
export function tevredenheidOnderwerp(a: TevredenheidActie): string {
  if (a.soort === "tevredenheid_jaarlijks") {
    const klant = a.klant?.naam ?? a.inzet?.klant?.naam;
    return klant ? `${klant} (jaarlijks)` : a.titel;
  }
  if (a.inzet) return `${a.inzet.medewerker.naam} · ${a.inzet.klant?.naam ?? "?"}`;
  return a.titel;
}

/** Ontvanger van de uitnodiging als die bekend is (naam, anders e-mailadres). */
export function tevredenheidOntvanger(a: TevredenheidActie): string | null {
  const e = a.enquetes?.find((x) => x.ontvangerNaam || x.ontvangerEmail);
  return e ? (e.ontvangerNaam ?? e.ontvangerEmail) : null;
}
