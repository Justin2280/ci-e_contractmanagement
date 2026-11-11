/** De e-mailadressen uit `ALLOWED_EMAILS` (komma-gescheiden, kleine letters). Leeg = geen beperking. */
export function allowedEmails(): Set<string> {
  return new Set(
    (process.env.ALLOWED_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Mag dit adres binnen volgens `ALLOWED_EMAILS`? Zonder lijst: ja. */
export function emailToegestaan(email: string): boolean {
  const allow = allowedEmails();
  return allow.size === 0 || allow.has(email.toLowerCase());
}
