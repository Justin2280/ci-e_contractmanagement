import { eq } from "drizzle-orm";
import { z } from "zod";
import { db as defaultDb, type Db } from "@/lib/db";
import { auditLog, contactpersonen, emailsIn, inzetten, tarieven } from "@/lib/db/schema";
import { herberekenHuidigTarief, zorgVoorBeginregel } from "@/lib/inzetten/tarieven";
import { verwerkIndexatie } from "@/lib/indexatie/verwerk";
import { afzenderUitThread } from "@/lib/acties/correspondentie";
import { todayIso } from "@/lib/format";
import { vindContact } from "./koppelen";
import { claimMailVoorVerwerken } from "./mail-status";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ApplyIndexatieSchema = z.object({
  emailId: z.string().uuid(),
  klantId: z.string().uuid().nullable(),
  percentage: z.number().gt(-50).lt(100),
  ingangsdatum: isoDate,
  akkoordOp: isoDate.nullable(),
  periodeTmWeek: z.string().nullable(),
  correcties: z.array(z.object({ project: z.string(), bedrag: z.number() })),
  regels: z.array(
    z.object({
      naam: z.string(),
      inzetId: z.string().uuid().nullable(),
      nieuwTarief: z.number().positive().nullable(),
      toepassen: z.boolean(),
      /** De beoordelaar heeft deze regel bewust aangevinkt terwijl het tarief lager is dan het huidige (B-112, 3C-F2). */
      verlagingAkkoord: z.boolean().optional(),
    }),
  ),
});
export type ApplyIndexatiePayload = z.infer<typeof ApplyIndexatieSchema>;

export interface ApplyIndexatieResult {
  bijgewerkt: string[];
  overgeslagen: string[];
  correctieActies: string[];
}

/**
 * Past een indexatie-akkoord/-bon toe: per gekozen inzet het nieuwe tarief uit de bon
 * (met tariefhistorie), aanvraag-acties afgerond en per contract een correctie-actie met de
 * bedragen van de bon. Groepeert per contract dat de indexatie draagt en roept daarvoor
 * `verwerkIndexatie` aan.
 */
export async function applyIndexatie(payload: ApplyIndexatiePayload, userId: string | null, database: Db = defaultDb, opts: { today?: string } = {}): Promise<ApplyIndexatieResult> {
  const p = ApplyIndexatieSchema.parse(payload);
  // Alles in één transactie (B-078): faalt één contract, dan is er niets half toegepast en blijft de mail te beoordelen.
  // `verwerkIndexatie` opent per contract een geneste transactie (savepoint) op deze transactie.
  return database.transaction(async (tx) => {
    await claimMailVoorVerwerken(tx, p.emailId);
    return pasIndexatieToe(p, userId, tx as unknown as Db, opts);
  });
}

async function pasIndexatieToe(p: ApplyIndexatiePayload, userId: string | null, database: Db, opts: { today?: string }): Promise<ApplyIndexatieResult> {
  const bijgewerkt: string[] = [];
  const overgeslagen: string[] = [];
  const correctieActies: string[] = [];

  const rows = p.regels.filter((r) => r.toepassen && r.inzetId && r.nieuwTarief !== null);
  // Met de reden erbij: dezelfde naam kan op de bon twee keer voorkomen (één regel toegepast, één niet).
  for (const r of p.regels) if (!rows.includes(r)) overgeslagen.push(`${r.naam} (${!r.inzetId ? "geen inzet gekozen" : r.nieuwTarief === null ? "geen nieuw tarief" : "regel niet aangevinkt"})`);

  // Groeperen op het contract dat de indexatie-afspraak draagt.
  const perContract = new Map<string, Array<{ inzetId: string; nieuwTarief: number; naam: string; verlagingAkkoord: boolean }>>();
  for (const r of rows) {
    const inzet = await database.query.inzetten.findFirst({ where: eq(inzetten.id, r.inzetId!), with: { contract: { with: { parent: true } } } });
    // Een bon raakt alleen inzetten van de klant van de bon (B-112).
    if (inzet && p.klantId && inzet.klantId !== p.klantId) {
      overgeslagen.push(`${r.naam} (inzet hoort bij een andere klant dan de bon)`);
      continue;
    }
    if (!inzet?.contract) {
      overgeslagen.push(`${r.naam} (geen contract aan de inzet gekoppeld)`);
      continue;
    }
    const bron = inzet.contract.indexatie === "onbekend" && inzet.contract.parent ? inzet.contract.parent : inzet.contract;
    perContract.set(bron.id, [...(perContract.get(bron.id) ?? []), { inzetId: inzet.id, nieuwTarief: r.nieuwTarief!, naam: r.naam, verlagingAkkoord: r.verlagingAkkoord === true }]);
  }

  const email = await database.query.emailsIn.findFirst({ where: eq(emailsIn.id, p.emailId) });
  // Een bon uit een eerder jaar is historie: tarieven en historie wel vastleggen, de correctie is al gedaan.
  const historisch = Number(p.ingangsdatum.slice(0, 4)) < Number((opts.today ?? todayIso()).slice(0, 4));
  // De financiële afzender uit de thread (wie de bon stuurde) als contactpersoon vastleggen voor de volgende ronde.
  const afzender = afzenderUitThread(email?.bodyText ?? null);
  if (p.klantId && afzender) {
    const bekend = vindContact(await database.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, p.klantId) }), afzender);
    if (!bekend) await database.insert(contactpersonen).values({ klantId: p.klantId, naam: afzender.naam ?? afzender.email, email: afzender.email, rol: "Financieel (indexatie)" });
  }
  const bron = `Indexatiebon${p.periodeTmWeek ? ` t/m ${p.periodeTmWeek.replace(/^(\d{4})-W(\d{1,2})$/, "week $2/$1")}` : ""} (e-mail "${email?.onderwerp ?? p.emailId}")`;

  // Tarieven via de historie (B-069, B-100): eerst het oorspronkelijke tarief vastleggen, na het verwerken het
  // huidige tarief uit de historie afleiden en een ingangsdatum vóór de start van de inzet begrenzen.
  const tx = database as unknown as Parameters<typeof zorgVoorBeginregel>[0];
  const today = opts.today ?? todayIso();
  const alleInzetIds = [...perContract.values()].flat().map((x) => x.inzetId);
  const bekendeRegels = new Set<string>();
  for (const inzetId of alleInzetIds) {
    await zorgVoorBeginregel(tx, inzetId);
    for (const t of await database.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId), columns: { id: true } })) bekendeRegels.add(t.id);
  }

  for (const [contractId, list] of perContract) {
    const r = await verwerkIndexatie(
      {
        contractId,
        percentage: p.percentage,
        ingangsdatum: p.ingangsdatum,
        afronding: "cent",
        inzetIds: list.map((x) => x.inzetId),
        nieuweTarieven: list.map((x) => ({ inzetId: x.inzetId, nieuwTarief: x.nieuwTarief, verlagingToestaan: x.verlagingAkkoord })),
        akkoordOp: p.akkoordOp,
        toelichting: bron,
        correctie: { tmWeek: p.periodeTmWeek, bedragen: p.correcties, bron },
        forceerCorrectieActie: p.correcties.length > 0,
        emailInId: p.emailId,
        historisch,
      },
      userId,
      database,
      opts,
    );
    for (const x of r.resultaat) if (x.naar !== null) bijgewerkt.push(x.inzetId);
    // Al eerder verwerkt of een verlaging: niet toegepast, en dat staat met de reden in het resultaat (B-042, 3C-F2).
    for (const o of r.overgeslagen) overgeslagen.push(`${o.naam} (${o.reden})`);
    if (r.correctieActieId) correctieActies.push(r.correctieActieId);
  }
  for (const inzetId of alleInzetIds) {
    const inzet = await database.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), columns: { startdatum: true } });
    if (inzet?.startdatum) {
      const nieuw = (await database.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId) })).filter((t) => !bekendeRegels.has(t.id) && t.geldigVanaf < inzet.startdatum!);
      for (const t of nieuw) await database.update(tarieven).set({ geldigVanaf: inzet.startdatum }).where(eq(tarieven.id, t.id));
    }
    await herberekenHuidigTarief(tx, inzetId, today);
  }

  await database.insert(auditLog).values({
    userId,
    actie: "indexatie.toegepast",
    entiteit: "email",
    entiteitId: p.emailId,
    details: { klantId: p.klantId, percentage: p.percentage, ingangsdatum: p.ingangsdatum, bijgewerkt, overgeslagen, correctieActies },
  });
  return { bijgewerkt, overgeslagen, correctieActies };
}
