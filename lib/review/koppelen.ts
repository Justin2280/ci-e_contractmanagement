import { levenshtein, normalizeCompanyName, normalizePersonName, tokens } from "@/lib/normalize";

/**
 * Bestaand project bij een bijna-gelijke naam (B-077): dezelfde genormaliseerde woorden (in welke
 * volgorde ook) of hooguit één tikfout. "A15 ViA15" = "ViA15 – A15"; "Rotterdam Centraal" =
 * "Rotterdam Centrall". Een andere naam ("ViaA15" tegen "A12/A15 Ressen – Oudbroeken") is een ander project.
 */
export function vindProject<T extends { naam: string }>(projecten: T[], naam: string | null | undefined): T | null {
  const doel = normalizeCompanyName(naam);
  if (!doel) return null;
  const sleutel = (s: string) => [...new Set(tokens(normalizeCompanyName(s)))].sort().join(" ");
  const doelSleutel = sleutel(doel);
  const compact = (s: string) => normalizeCompanyName(s).replace(/\s+/g, "");
  return (
    projecten.find((p) => normalizeCompanyName(p.naam) === doel) ??
    projecten.find((p) => doelSleutel !== "" && sleutel(p.naam) === doelSleutel) ??
    projecten.find((p) => compact(p.naam).length >= 5 && levenshtein(compact(p.naam), compact(doel)) <= 1) ??
    null
  );
}

/**
 * Bestaand contact bij dezelfde klant (B-119): zelfde e-mailadres, of dezelfde volledige naam
 * ("Hage, Nancy" = "Nancy Hage").
 */
export function vindContact<T extends { naam: string; email: string | null }>(contacten: T[], c: { naam?: string | null; email?: string | null }): T | null {
  const email = (c.email ?? "").trim().toLowerCase();
  if (email) {
    const opMail = contacten.find((x) => (x.email ?? "").trim().toLowerCase() === email);
    if (opMail) return opMail;
  }
  const naam = normalizePersonName(c.naam);
  if (!naam || naam.includes("@")) return null;
  return contacten.find((x) => normalizePersonName(x.naam) === naam) ?? null;
}
