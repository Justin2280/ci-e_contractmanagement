import { and, eq, inArray } from "drizzle-orm";
import { legLooptijdVast } from "@/lib/inzetten/looptijd";
import { z } from "zod";
import { db as defaultDb, type Db } from "@/lib/db";
import { acties, auditLog, einddatumType, inzetten } from "@/lib/db/schema";
import { fmtDateShort, todayIso } from "@/lib/format";

export const MAIL_DOELEN = ["geen", "verzoek_verlenging", "bevestig_verlenging", "bevestig_beeindiging"] as const;
export type MailDoel = (typeof MAIL_DOELEN)[number];
/** Doelen die niet bij een einde-besluit horen maar wel als voorinstelling voor een conceptmail bestaan. */
export type ExtraMailDoel = "herinnering" | "indexatie_achteraf";

export const MAIL_DOEL_LABELS: Record<MailDoel, string> = {
  geen: "Geen mail",
  verzoek_verlenging: "Verzoek om verlenging aan de klant",
  bevestig_verlenging: "Bevestiging van de verlenging",
  bevestig_beeindiging: "Bevestiging van de beëindiging",
};

/** Instructie voor de conceptmail per doel; komt als extra aanwijzing in de prompt. */
export const MAIL_DOEL_INSTRUCTIE: Record<Exclude<MailDoel, "geen"> | ExtraMailDoel, string> = {
  verzoek_verlenging: "Doel: vraag de klant of de inzet wordt verlengd, tot wanneer en in welke omvang; noem de (verstreken of naderende) einddatum en vraag om een verlenging van het contract/de werkopdracht.",
  bevestig_verlenging: "Doel: bevestig dat de inzet wordt voortgezet tot de nieuwe einddatum en vraag om de bijbehorende verlenging/aanvulling van het contract of de werkopdracht.",
  bevestig_beeindiging: "Doel: bevestig dat de inzet per de genoemde einddatum eindigt, bedank voor de samenwerking en vraag zo nodig om afronding van de laatste urenstaten/facturatie.",
  herinnering:
    "Doel: een vriendelijke herinnering aan de eerder verstuurde mail waarop nog geen reactie is ontvangen. Verwijs kort naar die mail en de datum ervan, herhaal in één zin waar het om gaat en vraag om een reactie of een indicatie wanneer die komt. Geen verwijt.",
  indexatie_achteraf:
    "Doel: indexatie met terugwerkende kracht. Meld dat de CBS-cijfers beschikbaar zijn en noem het percentage en de indexreeks uit de extra gegevens. Vraag akkoord en een indexatiebon/correctie-opdrachtbon, zodat de uren vanaf het indexatiemoment tot nu in één correctiefactuur worden verrekend en daarna het nieuwe tarief wordt gehanteerd. Noem de betrokken medewerkers.",
};

export const EindeBesluitSchema = z
  .object({
    inzetId: z.string().uuid(),
    besluit: z.enum(["beeindigen_einddatum", "beeindigen_andere_datum", "verlengen"]),
    datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    einddatumType: z.enum(einddatumType.enumValues).optional(),
    mail: z.enum(MAIL_DOELEN).default("geen"),
    actieId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => v.besluit !== "beeindigen_andere_datum" || Boolean(v.datum), { message: "Vul de einddatum in.", path: ["datum"] })
  .refine((v) => v.besluit !== "verlengen" || (v.einddatumType ?? "vast") !== "vast" || Boolean(v.datum), { message: "Vul de nieuwe einddatum in.", path: ["datum"] });
export type EindeBesluit = z.infer<typeof EindeBesluitSchema>;

const AFGESLOTEN_SOORTEN = ["einde_beoordelen", "verlenging_uitvragen", "einddatum_controleren"];
/** Bij beëindigen zijn ook deze vragen over de inzet achterhaald (B-103). */
const AFGESLOTEN_BIJ_BEEINDIGEN = ["indexatie_voorstellen"];
/** Ook een verstuurde vraag (wacht op reactie) is na het besluit beantwoord (B-044). */
const NIET_AFGEHANDELD = ["open", "conceptmail_klaar", "verstuurd"] as const;

/**
 * Dedupe-sleutel van de mail-actie bij een einde-besluit. De opruimronde van de dagelijkse run laat acties met deze
 * sleutel met rust zolang de mail nog niet verstuurd is (B-040); de engine maakt zelf nooit zo'n sleutel.
 */
export const BESLUIT_MAIL_PREFIX = "einde_besluit:";
export function isBesluitMailActie(a: { dedupeKey: string | null }): boolean {
  return Boolean(a.dedupeKey?.startsWith(BESLUIT_MAIL_PREFIX));
}

/**
 * Legt het besluit over het einde van een inzet vast: beëindigen per de
 * einddatum, per een andere datum, of verlengen. Sluit de bijbehorende
 * acties af (ook een verstuurde vraag). Als er een mail moet volgen, blijft
 * (of komt) één actie open waarop de conceptmail wordt gemaakt; die krijgt
 * een eigen sleutel zodat de dagelijkse run hem niet opruimt.
 */
export async function besluitEindeInzet(input: EindeBesluit, userId: string | null, database: Db = defaultDb): Promise<{ inzetId: string; mailActieId: string | null }> {
  const v = EindeBesluitSchema.parse(input);
  return database.transaction(async (tx) => {
    const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, v.inzetId), with: { medewerker: true, klant: true, project: true } });
    if (!inzet) throw new Error("Inzet niet gevonden");
    if (v.besluit === "beeindigen_einddatum" && !inzet.einddatum) throw new Error("Deze inzet heeft geen einddatum; kies een datum.");
    // Een einddatum vóór de startdatum is geen geldige looptijd (zoals in het inzetformulier, B-081).
    if (v.besluit !== "beeindigen_einddatum" && v.datum && inzet.startdatum && v.datum < inzet.startdatum) {
      throw new Error(`De datum ligt vóór de startdatum van de inzet (${fmtDateShort(inzet.startdatum)}).`);
    }

    const patch =
      v.besluit === "beeindigen_einddatum"
        ? { status: "beeindigd" as const }
        : v.besluit === "beeindigen_andere_datum"
          ? { status: "beeindigd" as const, einddatum: v.datum!, einddatumType: "vast" as const }
          : {
              status: "actief" as const,
              einddatumType: v.einddatumType ?? ("vast" as const),
              einddatum: (v.einddatumType ?? "vast") === "vast" ? v.datum! : null,
            };
    await tx.update(inzetten).set(patch).where(eq(inzetten.id, v.inzetId));
    await legLooptijdVast(tx, v.inzetId, inzet, { bron: "Einde of verlenging vastgelegd", userId });

    // Acties over dit einde (in elke nog niet afgehandelde status) afronden; de eventuele mail-actie blijft open.
    const soorten = [...AFGESLOTEN_SOORTEN, ...(patch.status === "beeindigd" ? AFGESLOTEN_BIJ_BEEINDIGEN : [])];
    const open = (await tx.query.acties.findMany({ where: and(eq(acties.inzetId, v.inzetId), inArray(acties.status, [...NIET_AFGEHANDELD])) })).filter((a) =>
      soorten.includes(a.soort),
    );
    let mailActieId: string | null = null;
    if (v.mail !== "geen") {
      const wie = `${inzet.medewerker.naam} bij ${inzet.klant?.naam ?? "?"}${inzet.project ? ` (${inzet.project.naam})` : ""}`;
      const titel = `${MAIL_DOEL_LABELS[v.mail]}: ${wie}`;
      const omschrijving = `Besluit: ${besluitLabel(v)}. Stuur nog de mail "${MAIL_DOEL_LABELS[v.mail].toLowerCase()}".`;
      const sleutel = `${BESLUIT_MAIL_PREFIX}${v.inzetId}:${crypto.randomUUID()}`;
      // Bij voorkeur de actie waarop het besluit werd genomen, anders een openstaande einde-/verlengingsactie.
      const bestaande =
        open.find((a) => a.id === v.actieId) ??
        open.find((a) => a.soort === "einde_beoordelen" && a.status !== "verstuurd") ??
        open.find((a) => a.soort === "verlenging_uitvragen" && a.status !== "verstuurd");
      if (bestaande) {
        mailActieId = bestaande.id;
        await tx
          .update(acties)
          .set({ titel, omschrijving, dedupeKey: sleutel, status: bestaande.status === "verstuurd" ? "open" : bestaande.status, opvolgenOp: null, afgerondOp: null })
          .where(eq(acties.id, bestaande.id));
      } else {
        const [a] = await tx
          .insert(acties)
          .values({
            soort: "einde_beoordelen",
            titel,
            omschrijving,
            dedupeKey: sleutel,
            inzetId: v.inzetId,
            contractId: inzet.contractId,
            medewerkerId: inzet.medewerkerId,
            vervaldatum: todayIso(),
            toegewezenUserId: inzet.actiehouderUserId ?? userId,
          })
          .returning();
        mailActieId = a.id;
      }
    }
    const afTeRonden = open.filter((a) => a.id !== mailActieId).map((a) => a.id);
    if (afTeRonden.length) {
      await tx.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(inArray(acties.id, afTeRonden));
    }
    await tx.insert(auditLog).values({
      userId,
      actie: "inzet.einde_besluit",
      entiteit: "inzet",
      entiteitId: v.inzetId,
      details: { besluit: v.besluit, datum: v.datum ?? null, einddatumType: patch.einddatumType ?? null, mail: v.mail, mailActieId },
    });
    return { inzetId: v.inzetId, mailActieId };
  });
}

export function besluitLabel(v: Pick<EindeBesluit, "besluit" | "datum" | "einddatumType">): string {
  if (v.besluit === "beeindigen_einddatum") return "beëindigd per de einddatum";
  if (v.besluit === "beeindigen_andere_datum") return `beëindigd per ${v.datum}`;
  const t = v.einddatumType ?? "vast";
  return t === "vast" ? `verlengd tot ${v.datum}` : `verlengd (${t})`;
}
