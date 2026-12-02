import { z } from "zod";

const EMAIL = z.string().email();

/**
 * Controleert een lijst e-mailadressen (gescheiden door komma, puntkomma of spatie).
 * Geeft een melding in gewoon Nederlands terug, of null als alles klopt. Leeg is toegestaan.
 */
export function controleerAdressen(waarde: string, veld: string): string | null {
  const fout = waarde
    .split(/[,;\s]+/)
    .map((a) => a.trim())
    .filter(Boolean)
    .filter((a) => !EMAIL.safeParse(a).success);
  if (fout.length === 0) return null;
  return `${veld}: ${fout.map((a) => `‘${a}’`).join(", ")} ${fout.length === 1 ? "is geen geldig e-mailadres" : "zijn geen geldige e-mailadressen"}.`;
}

const FORMS_HOSTS = new Set(["forms.office.com", "forms.cloud.microsoft", "forms.microsoft.com"]);

/**
 * Een Forms-link moet een https-link naar Microsoft Forms zijn met het formulier-id (`?id=…`).
 * Geeft een melding terug of null als de link klopt.
 */
export function controleerFormsLink(waarde: string, veld: string): string | null {
  let url: URL;
  try {
    url = new URL(waarde);
  } catch {
    return `${veld}: dit is geen volledige link. Plak de link uit Forms (https://forms.office.com/…ResponsePage.aspx?id=…).`;
  }
  if (url.protocol !== "https:") return `${veld}: de link moet met https:// beginnen.`;
  if (!FORMS_HOSTS.has(url.hostname.toLowerCase())) return `${veld}: de link moet naar Microsoft Forms gaan (forms.office.com, forms.cloud.microsoft of forms.microsoft.com), niet naar ${url.hostname}.`;
  if (url.username || url.password || url.port) return `${veld}: de link bevat een gebruikersnaam of poort; plak de link precies zoals Forms hem geeft.`;
  if (!/^[A-Za-z0-9_.-]{40,}$/.test(url.searchParams.get("id") ?? "")) return `${veld}: het formulier-id ontbreekt. Plak de volledige link (…ResponsePage.aspx?id=…).`;
  return null;
}
