import { db } from "@/lib/db";
import { auditLog } from "@/lib/db/schema";

export type Wijziging = { oud: unknown; nieuw: unknown } | { gewijzigd: true };

/**
 * Verschil tussen twee objecten als `{ veld: { oud, nieuw } }`, alleen voor gewijzigde velden.
 * Velden in `alleenMelden` (lange vrije teksten zoals handtekening en stijl) krijgen alleen
 * `{ gewijzigd: true }`: hun inhoud hoort niet in het logboek.
 */
export function verschil<T extends Record<string, unknown>>(oud: T, nieuw: Partial<T>, alleenMelden: ReadonlyArray<keyof T> = []): Record<string, Wijziging> {
  const uit: Record<string, Wijziging> = {};
  for (const [k, v] of Object.entries(nieuw)) {
    if (v === undefined) continue;
    const was = oud[k];
    if (JSON.stringify(was ?? null) === JSON.stringify(v ?? null)) continue;
    uit[k] = alleenMelden.includes(k as keyof T) ? { gewijzigd: true } : { oud: was ?? null, nieuw: v ?? null };
  }
  return uit;
}

/** Schrijft één regel naar `audit_log`. */
export async function schrijfAudit(regel: { userId: string | null; actie: string; entiteit?: string; entiteitId?: string; details?: Record<string, unknown> }) {
  await db.insert(auditLog).values({
    userId: regel.userId,
    actie: regel.actie,
    entiteit: regel.entiteit ?? null,
    entiteitId: regel.entiteitId ?? null,
    details: regel.details ?? null,
  });
}
