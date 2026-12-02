import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { acties, auditLog, contracten, inzetten, users } from "@/lib/db/schema";

/** Wat bij goedkeuren van een mail in het logboek komt (lib/review/approve.ts en apply-*.ts). */
const VERWERKT_ACTIES = ["extractie.goedgekeurd", "planning.toegepast", "indexatie.toegepast", "inzetafspraak.toegepast"];

type Details = {
  emailId?: string;
  inzetIds?: string[];
  bijgewerkt?: string[];
  overgeslagen?: string[];
  actieIds?: string[];
  contractActies?: string[];
  correctieActies?: string[];
} | null;

export interface MailResultaat {
  verwerkt: { op: Date; door: string | null } | null;
  genegeerd: { op: Date; door: string | null } | null;
  contracten: Array<{ id: string; nummer: string }>;
  inzetten: Array<{ id: string; medewerkerId: string; medewerker: string; klant: string | null; project: string | null }>;
  acties: Array<{ id: string; titel: string; soort: string; status: string }>;
  overgeslagen: string[];
}

/**
 * Wat er uit een mail voortkwam (3D-R10, W7): wie hem verwerkte of negeerde en wanneer, en welk contract, welke
 * inzetten (en dus medewerkers) en welke acties zijn aangemaakt of bijgewerkt. Alles komt uit wat al wordt
 * vastgelegd: het logboek, de bronmail op het contract en de mail op de actie.
 */
export async function laadResultaat(emailId: string): Promise<MailResultaat> {
  const logs = await db
    .select({ actie: auditLog.actie, entiteit: auditLog.entiteit, entiteitId: auditLog.entiteitId, details: auditLog.details, createdAt: auditLog.createdAt, naam: users.naam, email: users.email })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(or(and(eq(auditLog.entiteit, "email"), eq(auditLog.entiteitId, emailId)), and(eq(auditLog.actie, "extractie.goedgekeurd"), sql`${auditLog.details}->>'emailId' = ${emailId}`)))
    .orderBy(desc(auditLog.createdAt));

  const wie = (l: (typeof logs)[number]) => l.naam ?? l.email ?? null;
  const verwerkLogs = logs.filter((l) => VERWERKT_ACTIES.includes(l.actie));
  const laatsteVerwerkt = verwerkLogs[0];
  const laatsteGenegeerd = logs.find((l) => l.actie === "email.genegeerd");

  const inzetIds = new Set<string>();
  const actieIds = new Set<string>();
  const contractIds = new Set<string>();
  const overgeslagen: string[] = [];
  for (const l of verwerkLogs) {
    const d = l.details as Details;
    if (l.actie === "extractie.goedgekeurd" && l.entiteitId) contractIds.add(l.entiteitId);
    for (const id of [...(d?.inzetIds ?? []), ...(d?.bijgewerkt ?? [])]) inzetIds.add(id);
    for (const id of [...(d?.actieIds ?? []), ...(d?.contractActies ?? []), ...(d?.correctieActies ?? [])]) actieIds.add(id);
    for (const o of d?.overgeslagen ?? []) if (!overgeslagen.includes(o)) overgeslagen.push(o);
  }

  const [contractRows, inzetRows, actieRows] = await Promise.all([
    db.query.contracten.findMany({
      where: contractIds.size ? or(eq(contracten.bronEmailId, emailId), inArray(contracten.id, [...contractIds])) : eq(contracten.bronEmailId, emailId),
      columns: { id: true, nummer: true },
    }),
    inzetIds.size
      ? db.query.inzetten.findMany({ where: inArray(inzetten.id, [...inzetIds]), with: { medewerker: { columns: { naam: true } }, klant: { columns: { naam: true } }, project: { columns: { naam: true } } } })
      : Promise.resolve([]),
    db.query.acties.findMany({
      where: actieIds.size ? or(eq(acties.emailInId, emailId), inArray(acties.id, [...actieIds])) : eq(acties.emailInId, emailId),
      columns: { id: true, titel: true, soort: true, status: true },
    }),
  ]);

  return {
    verwerkt: laatsteVerwerkt?.createdAt ? { op: laatsteVerwerkt.createdAt, door: wie(laatsteVerwerkt) } : null,
    genegeerd: laatsteGenegeerd?.createdAt ? { op: laatsteGenegeerd.createdAt, door: wie(laatsteGenegeerd) } : null,
    contracten: contractRows,
    inzetten: inzetRows.map((i) => ({ id: i.id, medewerkerId: i.medewerkerId, medewerker: i.medewerker.naam, klant: i.klant?.naam ?? null, project: i.project?.naam ?? null })),
    acties: actieRows,
    overgeslagen,
  };
}
