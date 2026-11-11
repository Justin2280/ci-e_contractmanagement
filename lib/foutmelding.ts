import { DrizzleError, DrizzleQueryError } from "drizzle-orm/errors";

export const DATABASE_FOUT = "Er ging iets mis bij het opslaan of ophalen van gegevens. Probeer het opnieuw; blijft het misgaan, neem dan contact op met de beheerder.";

/** Is dit (of de oorzaak ervan) een databasefout? Die bevat SQL, parameters en schema-namen. */
export function isDatabaseFout(err: unknown): boolean {
  for (let e = err, i = 0; e && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if (e instanceof DrizzleQueryError || e instanceof DrizzleError) return true;
    if (typeof e !== "object") return false;
    const x = e as { message?: unknown; code?: unknown; severity?: unknown; routine?: unknown };
    if (typeof x.message === "string" && x.message.startsWith("Failed query:")) return true;
    // Postgres-fout (pg, neon, PGlite): SQLSTATE-code van 5 tekens plus severity/routine.
    if (typeof x.code === "string" && /^[0-9A-Z]{5}$/.test(x.code) && (x.severity !== undefined || x.routine !== undefined)) return true;
  }
  return false;
}

/** Schending van een unieke index (Postgres SQLSTATE 23505), ook als oorzaak van een Drizzle-fout. */
export function isUniekeIndexFout(err: unknown): boolean {
  for (let e = err, i = 0; e && typeof e === "object" && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if ((e as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

/**
 * Melding voor de gebruiker bij een mislukte actie. Een databasefout gaat volledig naar de
 * serverlog en de gebruiker krijgt een algemene Nederlandse melding; andere fouten zijn
 * bedoelde meldingen uit de eigen code (bv. "Onbekende inzet") en gaan ongewijzigd door.
 */
export function gebruikersFout(err: unknown, context: string): string {
  if (isDatabaseFout(err)) {
    console.error(context, err);
    return DATABASE_FOUT;
  }
  return err instanceof Error ? err.message : String(err);
}
