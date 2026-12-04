import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { claimMailVoorVerwerken } from "./mail-status";
import { db as defaultDb, type Db } from "@/lib/db";
import { acties, auditLog, contactpersonen, inzetten, klanten, projecten } from "@/lib/db/schema";
import { normalizeCompanyName } from "@/lib/normalize";
import { vindOfMaakMedewerker } from "./medewerker";
import { vindContact, vindProject } from "./koppelen";
import { controleerInzetVanMedewerker, tariefMelding } from "./approve";
import { todayIso } from "@/lib/format";
import { legLooptijdVast } from "@/lib/inzetten/looptijd";
import { beginregelVolgtStart, legTariefVast, zorgVoorBeginregel } from "@/lib/inzetten/tarieven";
import { metVerlagingBij, VerlagingNietBevestigd, verlagingTekst } from "./verlaging";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optDate = isoDate.nullable();

export const ApplyInzetafspraakSchema = z.object({
  emailId: z.string().uuid(),
  klantId: z.string().uuid().nullable(),
  nieuweKlantNaam: z.string().nullable(),
  project: z.object({ naam: z.string().nullable(), code: z.string().nullable(), locatie: z.string().nullable() }),
  contactpersoon: z.object({ toevoegen: z.boolean(), naam: z.string().nullable(), email: z.string().nullable(), rol: z.string().nullable() }).nullable(),
  /** Tekst uit de mail waarin staat dat het contract volgt; komt in de actie en de notities. */
  contractVolgtTekst: z.string().nullable(),
  verwachtContractSoort: z.enum(["nadere_overeenkomst", "overeenkomst_van_opdracht", "inhuur", "overig"]),
  actiehouderUserId: z.string().uuid().nullable(),
  personen: z.array(
    z.object({
      naam: z.string(),
      medewerkerId: z.string().uuid().nullable(),
      bestaandeInzetId: z.string().uuid().nullable(),
      functie: z.string().nullable(),
      startdatum: optDate,
      startdatumVoorlopig: z.boolean(),
      einddatum: optDate,
      einddatumType: z.enum(["vast", "ntb", "onbepaald", "einde_opdracht"]),
      inzetOmvang: z.string().nullable(),
      tarief: z.number().nullable(),
      opslag: z.number().nullable(),
      opslagToelichting: z.string().nullable(),
      overslaan: z.boolean(),
      /** De beoordelaar heeft bevestigd dat het tarief van de bestaande inzet omlaag mag (B1; de server weigert het anders). */
      verlagingAkkoord: z.boolean().optional(),
    }),
  ),
});
export type ApplyInzetafspraakPayload = z.infer<typeof ApplyInzetafspraakSchema>;

export interface ApplyInzetafspraakResult {
  inzetIds: string[];
  overgeslagen: string[];
  actieIds: string[];
  /** Over tarieven: gepland, begrensd op de startdatum, of niet op de inzet gezet omdat die al afweek van de historie. */
  tariefMeldingen: string[];
}

const SOORT_LABEL: Record<ApplyInzetafspraakPayload["verwachtContractSoort"], string> = {
  nadere_overeenkomst: "nadere overeenkomst",
  overeenkomst_van_opdracht: "overeenkomst van opdracht",
  inhuur: "werkopdracht",
  overig: "overeenkomst",
};

/**
 * Legt een inzetafspraak vast waarvan het contract nog moet volgen: per persoon een inzet met
 * status `actief` en zonder contract (dat is wat "Contract ontbreekt" laat zien), plus een actie om de overeenkomst op te
 * vragen. Zodra het contract binnenkomt koppelt de gewone contractverwerking zich aan deze inzet.
 */
export async function applyInzetafspraak(
  payload: ApplyInzetafspraakPayload,
  userId: string | null,
  database: Db = defaultDb,
  opts: { today?: string } = {},
): Promise<ApplyInzetafspraakResult> {
  const p = ApplyInzetafspraakSchema.parse(payload);
  const today = opts.today ?? todayIso();
  return database.transaction(async (tx) => {
    // Eenmalig: een al verwerkte of genegeerde mail wordt geweigerd (B-066, B-114).
    await claimMailVoorVerwerken(tx, p.emailId);
    let klantId = p.klantId;
    if (!klantId && p.nieuweKlantNaam) {
      const norm = normalizeCompanyName(p.nieuweKlantNaam);
      const bestaand = await tx.query.klanten.findFirst({ where: eq(klanten.naamGenormaliseerd, norm) });
      klantId = bestaand?.id ?? (await tx.insert(klanten).values({ naam: p.nieuweKlantNaam, naamGenormaliseerd: norm }).returning())[0].id;
    }

    let projectId: string | null = null;
    if (klantId && p.project.naam) {
      const bestaand = vindProject(await tx.query.projecten.findMany({ where: eq(projecten.klantId, klantId) }), p.project.naam);
      projectId = bestaand?.id ?? (await tx.insert(projecten).values({ klantId, naam: p.project.naam, code: p.project.code, locatie: p.project.locatie }).returning())[0].id;
    }

    // Geen dubbel contact: zelfde e-mail of zelfde volledige naam (B-119).
    if (klantId && p.contactpersoon?.toevoegen && p.contactpersoon.email) {
      const bestaand = await tx.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) });
      if (!vindContact(bestaand, p.contactpersoon)) {
        await tx.insert(contactpersonen).values({ klantId, naam: p.contactpersoon.naam ?? p.contactpersoon.email, email: p.contactpersoon.email, rol: p.contactpersoon.rol });
      }
    }
    const contact =
      klantId && p.contactpersoon?.email ? (vindContact(await tx.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) }), p.contactpersoon) ?? undefined) : undefined;

    const inzetIds: string[] = [];
    const overgeslagen: string[] = [];
    const actieIds: string[] = [];
    const tariefMeldingen: string[] = [];

    for (const [persoonIndex, persoon] of p.personen.entries()) {
      if (persoon.overslaan) {
        overgeslagen.push(persoon.naam);
        continue;
      }
      const bij = { soort: "persoon", index: persoonIndex } as const;
      const akkoord = persoon.verlagingAkkoord === true;
      // Geen medewerker gekozen = "Nieuwe medewerker": dan ook echt een nieuwe (B-070).
      const medewerkerId = persoon.medewerkerId ?? (await vindOfMaakMedewerker(tx, persoon.naam, { functie: persoon.functie, nieuw: true })).id;
      // De inzet van een andere medewerker wordt nooit overschreven (B-065).
      if (persoon.bestaandeInzetId) await controleerInzetVanMedewerker(tx, persoon.bestaandeInzetId, medewerkerId, persoon.naam);
      const tariefStr = persoon.tarief !== null ? persoon.tarief.toFixed(2) : null;
      const values = {
        medewerkerId,
        klantId,
        projectId,
        functie: persoon.functie,
        tariefOpslag: persoon.opslag !== null ? persoon.opslag.toFixed(2) : null,
        tariefOpslagToelichting: persoon.opslagToelichting,
        startdatum: persoon.startdatum,
        startdatumVoorlopig: persoon.startdatumVoorlopig,
        einddatum: persoon.einddatumType === "vast" ? persoon.einddatum : null,
        einddatumType: persoon.einddatumType,
        inzetOmvang: persoon.inzetOmvang,
        actiehouderUserId: p.actiehouderUserId,
        contactpersoonId: contact?.id ?? null,
        // A2: de oude status contract_wachten wordt niet meer geschreven; "geen contract gekoppeld" zegt hetzelfde.
        status: "actief" as const,
      };

      // Het tarief loopt via de historie (B1), met dezelfde regels als bij een werkopdracht: een ingangsdatum in de
      // toekomst is gepland, vóór de start begrensd, en een verlaging alleen met het vinkje van de beoordelaar.
      const tariefBron = `Afspraak per e-mail${persoon.opslag ? ` (incl. ${persoon.opslagToelichting ?? "opslag"} € ${persoon.opslag.toFixed(2)})` : ""}`;
      const geldigVanaf = persoon.startdatum ?? today;
      let inzetId = persoon.bestaandeInzetId;
      if (inzetId) {
        const current = await tx.query.inzetten.findFirst({
          where: eq(inzetten.id, inzetId),
          columns: { tarief: true, startdatum: true, einddatum: true, einddatumType: true, status: true, contractId: true, contractnummerTekst: true },
        });
        if (tariefStr && current?.tarief && Number(tariefStr) < Number(current.tarief) && !akkoord) {
          throw new VerlagingNietBevestigd(verlagingTekst(persoon.naam, current.tarief, tariefStr), bij);
        }
        const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined));
        patch.einddatumType = values.einddatumType;
        if (values.einddatumType !== "vast") patch.einddatum = null;
        patch.startdatumVoorlopig = values.startdatumVoorlopig;
        // Een bestaande inzet houdt zijn opgeslagen status (een vastgelegd einde wordt niet ongedaan gemaakt).
        delete patch.status;
        await tx.update(inzetten).set(patch).where(eq(inzetten.id, inzetId));
        if (current) await legLooptijdVast(tx, inzetId, current, { bron: "E-mail (afspraak)", emailId: p.emailId, userId });
        // Het oorspronkelijke tarief in de historie (B-100), op de startdatum zoals die na de afspraak is: een
        // beginregel die al op de oude startdatum stond schuift mee als de afspraak de start vervroegt.
        const meeverhuisd = await beginregelVolgtStart(tx, inzetId, current?.startdatum ?? null);
        if (tariefStr && !meeverhuisd) await zorgVoorBeginregel(tx, inzetId, today);
        if (tariefStr && current?.tarief !== tariefStr) {
          // `legTariefVast` weigert zelf een tarief dat lager is dan wat op de ingangsdatum geldt (ook een gepland tarief).
          const id = inzetId;
          const r = await metVerlagingBij(persoon.naam, bij, () =>
            legTariefVast(tx, {
              inzetId: id,
              bedrag: persoon.tarief!,
              geldigVanaf,
              reden: current?.tarief ? "verlenging" : "initieel",
              bron: tariefBron,
              functie: persoon.functie,
              today,
              verlagingAkkoord: akkoord,
            }),
          );
          tariefMeldingen.push(...tariefMelding(persoon.naam, tariefStr, r));
        }
      } else {
        inzetId = (await tx.insert(inzetten).values(values).returning())[0].id;
        await legLooptijdVast(tx, inzetId, null, { bron: "E-mail (afspraak)", emailId: p.emailId, userId });
        // Nieuwe inzet: het tarief wordt de beginregel; het tarief op de inzet volgt daaruit.
        if (tariefStr) {
          await legTariefVast(tx, { inzetId, bedrag: persoon.tarief!, geldigVanaf, reden: "initieel", bron: tariefBron, functie: persoon.functie, today, verlagingAkkoord: true });
        }
      }
      inzetIds.push(inzetId);

      // Actie om de overeenkomst op te vragen: vervalt op de startdatum, want dan moet hij er zijn.
      const label = SOORT_LABEL[p.verwachtContractSoort];
      const [actie] = await tx
        .insert(acties)
        .values({
          soort: "overeenkomst_opvragen",
          titel: `${label.charAt(0).toUpperCase()}${label.slice(1)} opvragen: ${persoon.naam}`,
          omschrijving: [
            `Inzet afgesproken per e-mail, ${label} volgt nog.`,
            persoon.startdatum ? `Start ${persoon.startdatum}${persoon.startdatumVoorlopig ? " (nog niet definitief)" : ""}.` : null,
            tariefStr ? `Tarief € ${tariefStr}${persoon.opslag ? ` (incl. ${persoon.opslagToelichting ?? "opslag"} € ${persoon.opslag.toFixed(2)})` : ""}.` : null,
            p.contractVolgtTekst ? `Toezegging: “${p.contractVolgtTekst}”` : null,
          ]
            .filter(Boolean)
            .join(" "),
          vervaldatum: persoon.startdatum ?? today,
          dedupeKey: `overeenkomst_opvragen:${inzetId}`,
          inzetId,
          medewerkerId,
          emailInId: p.emailId,
          toegewezenUserId: p.actiehouderUserId,
        })
        .onConflictDoNothing({ target: acties.dedupeKey })
        .returning({ id: acties.id });
      if (actie) actieIds.push(actie.id);
    }

    // Openstaande "contract opvragen"-acties van deze inzetten zijn nu gedekt door de nieuwe actie.
    if (inzetIds.length) {
      await tx
        .update(acties)
        .set({ status: "afgerond", afgerondOp: new Date() })
        .where(and(inArray(acties.inzetId, inzetIds), eq(acties.soort, "contract_opvragen"), inArray(acties.status, ["open", "conceptmail_klaar"])));
    }

    await tx.insert(auditLog).values({
      userId,
      actie: "inzetafspraak.toegepast",
      entiteit: "email",
      entiteitId: p.emailId,
      details: { klantId, projectId, inzetIds, overgeslagen, actieIds, tariefMeldingen },
    });
    return { inzetIds, overgeslagen, actieIds, tariefMeldingen };
  });
}
