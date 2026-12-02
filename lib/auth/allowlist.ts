/** De e-mailadressen uit `ALLOWED_EMAILS` (komma-gescheiden, kleine letters). Leeg = geen beperking. */
export function allowedEmails(): Set<string> {
  return new Set(
    (process.env.ALLOWED_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** De verwachte tenant: `AZURE_TENANT_ID`, anders het tenant-id uit de issuer-URL (alleen een GUID, niet `common`). */
function verwachteTenant(env: Record<string, string | undefined>): string | undefined {
  if (env.AZURE_TENANT_ID?.trim()) return env.AZURE_TENANT_ID.trim();
  const uitIssuer = env.AUTH_MICROSOFT_ENTRA_ID_ISSUER?.match(/microsoftonline\.com\/([^/]+)\//)?.[1];
  return uitIssuer && GUID.test(uitIssuer) ? uitIssuer : undefined;
}

/**
 * Staat de tenantcontrole bij inloggen aan, en waar volgt dat uit? Voor de pagina Instellingen: geeft de tenant-id
 * zelf niet prijs, alleen de laatste 4 tekens. Zelfde regel als `tenantToegestaan` (via `verwachteTenant`).
 */
export function tenantControle(env: Record<string, string | undefined> = process.env): { aan: boolean; bron: "AZURE_TENANT_ID" | "issuer" | null; laatste4: string | null } {
  const tenant = verwachteTenant(env);
  if (!tenant) return { aan: false, bron: null, laatste4: null };
  return { aan: true, bron: env.AZURE_TENANT_ID?.trim() ? "AZURE_TENANT_ID" : "issuer", laatste4: tenant.slice(-4) };
}

/**
 * Hoort de `tid`-claim van het Entra-token bij onze tenant?
 * - Is de tenant bekend (AZURE_TENANT_ID of een tenant-specifieke issuer), dan moet het token in productie een
 *   `tid` hebben die daarmee overeenkomt (een v2-id-token van Entra bevat altijd `tid`).
 * - Is er géén tenant ingesteld, dan wordt niet op tenant getoetst (zoals voorheen; `ALLOWED_EMAILS` blijft gelden)
 *   en verschijnt er in productie een waarschuwing in de log. Bewust niet dichtgezet: zonder zekerheid over de
 *   productie-instellingen zou dat iedereen kunnen buitensluiten. Zet AZURE_TENANT_ID om de controle af te dwingen.
 */
export function tenantToegestaan(tid: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const tenant = verwachteTenant(env);
  if (!tenant) {
    if (env.NODE_ENV === "production") console.warn("Geen tenantcontrole bij inloggen: AZURE_TENANT_ID (of een tenant-specifieke issuer) is niet ingesteld");
    return true;
  }
  if (env.NODE_ENV === "production") return !!tid && tid.toLowerCase() === tenant.toLowerCase();
  return !(tid && tid.toLowerCase() !== tenant.toLowerCase());
}

/** Mag dit adres binnen volgens `ALLOWED_EMAILS`? Zonder lijst: ja. */
export function emailToegestaan(email: string): boolean {
  const allow = allowedEmails();
  return allow.size === 0 || allow.has(email.toLowerCase());
}
