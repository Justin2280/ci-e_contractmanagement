import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { medewerkers } from "@/lib/db/schema";
import { normalizePersonName } from "@/lib/normalize";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Zoekt een medewerker op genormaliseerde naam ("Walter Terpstra" = "W. Terpstra") en maakt hem anders aan.
 * Zelfde regel als bij goedkeuren in de Inbox (`lib/review/approve.ts`, personen → medewerkers).
 */
export async function vindOfMaakMedewerker(tx: Tx | Db, naam: string, functie: string | null = null): Promise<{ id: string; nieuw: boolean }> {
  const norm = normalizePersonName(naam);
  const bestaand = await tx.query.medewerkers.findFirst({ where: eq(medewerkers.naamGenormaliseerd, norm) });
  if (bestaand) return { id: bestaand.id, nieuw: false };
  const [m] = await tx.insert(medewerkers).values({ naam: naam.trim(), naamGenormaliseerd: norm, functie }).returning();
  return { id: m.id, nieuw: true };
}
