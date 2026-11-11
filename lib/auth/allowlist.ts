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
 * Hoort de `tid`-claim van het Entra-token bij onze tenant? In productie faalt dit dicht: zonder
 * ingestelde tenant of zonder `tid` in het token wordt niemand toegelaten (een v2-id-token van
 * Entra bevat altijd `tid`). Lokaal blijft het oude gedrag: alleen een afwijkende tenant weigeren.
 */
export function tenantToegestaan(tid: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const tenant = verwachteTenant(env);
  if (env.NODE_ENV === "production") {
    if (!tenant) {
      console.error("Inloggen geweigerd: AZURE_TENANT_ID (of een tenant-issuer) ontbreekt in productie");
      return false;
    }
    return !!tid && tid.toLowerCase() === tenant.toLowerCase();
  }
  return !(tenant && tid && tid.toLowerCase() !== tenant.toLowerCase());
}

/** Mag dit adres binnen volgens `ALLOWED_EMAILS`? Zonder lijst: ja. */
export function emailToegestaan(email: string): boolean {
  const allow = allowedEmails();
  return allow.size === 0 || allow.has(email.toLowerCase());
}
