import { and, eq, inArray, like } from "drizzle-orm";
import { bedragNl, isoDatumsNaarNl } from "@/lib/rules/tekst";
import { z } from "zod";
import { db as defaultDb, type Db } from "@/lib/db";
import { acties, auditLog, contracten, inzetten, tarieven } from "@/lib/db/schema";
import { legTariefVast } from "@/lib/inzetten/tarieven";
import { effectiveContract } from "@/lib/contracts/effective";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { todayIso, toIsoDate } from "@/lib/format";
import { correctieTekst } from "@/lib/periods";
import { indexeerBedrag } from "./bereken";
import { addDays, parseISO } from "date-fns";

export const IndexatieVerwerkSchema = z.object({
  contractId: z.string().uuid(),
  actieId: z.string().uuid().nullable().optional(),
  /** Percentage, bv. 3 of 3.0 voor 3 %. */
  percentage: z.number().gt(-50).lt(100),
  ingangsdatum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  afronding: z.enum(["cent", "halve_euro", "hele_euro"]).default("cent"),
  inzetIds: z.array(z.string().uuid()),
  akkoordOp: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  toelichting: z.string().nullable().optional(),
  /** Expliciete nieuwe tarieven (bv. uit een indexatiebon); winnen van percentage × afronding. */
  nieuweTarieven: z.array(z.object({ inzetId: z.string().uuid(), nieuwTarief: z.number().positive(), verlagingToestaan: z.boolean().optional() })).optional(),
  /** Correctie uit een bon: t/m welke week en de bedragen per project; komt in de correctie-actie. */
  correctie: z
    .object({
      tmWeek: z.string().nullable(),
      bedragen: z.array(z.object({ project: z.string(), bedrag: z.number() })),
      bron: z.string().nullable(),
    })
    .optional(),
  /** Ook bij "vooraf": maak een correctie-actie (de bon bevat een correctie). */
  forceerCorrectieActie: z.boolean().optional(),
  /** De mail (bon/akkoord) waar dit uit komt; wordt aan de correctie-actie gehangen voor de conceptmail. */
  emailInId: z.string().uuid().nullable().optional(),
  /** Oude bon (eerder jaar): tariefhistorie wel schrijven, maar de correctie is al lang gedaan → actie meteen afgerond. */
  historisch: z.boolean().optional(),
  /** Uitdrukkelijk gekozen: een tarief mag omlaag (negatief percentage of een lager nieuw tarief). Anders wordt die inzet overgeslagen. */
  verlagingToestaan: z.boolean().optional(),
});
export type IndexatieVerwerk = z.infer<typeof IndexatieVerwerkSchema>;

/** Lopende inzetten op een contract en zijn directe kinderen (NOVK's/aanvullingen). */
export async function lopendeInzettenVanContract(contractId: string, database: Db = defaultDb) {
  const kinderen = await database.query.contracten.findMany({ where: eq(contracten.parentContractId, contractId), columns: { id: true } });
  const ids = [contractId, ...kinderen.map((k) => k.id)];
  return database.query.inzetten.findMany({
    where: and(inArray(inzetten.contractId, ids), zonderEindbesluit()),
    with: { medewerker: true, klant: true, project: true, contract: true },
  });
}

/**
 * Verwerkt een indexatie: nieuw tarief per gekozen inzet (met tariefhistorie), sluit de
 * indexatie-aanvraag af en maakt bij indexatie achteraf een correctie-actie voor de facturatie.
 */
export async function verwerkIndexatie(input: IndexatieVerwerk, userId: string | null, database: Db = defaultDb, opts: { today?: string } = {}) {
  const v = IndexatieVerwerkSchema.parse(input);
  const today = opts.today ?? todayIso();
  const jaar = v.ingangsdatum.slice(0, 4);
  return database.transaction(async (tx) => {
    const contract = await tx.query.contracten.findFirst({ where: eq(contracten.id, v.contractId), with: { parent: true, klant: true } });
    if (!contract) throw new Error("Contract niet gevonden");
    const voorwaarden = effectiveContract(contract);
    const kinderen = await tx.query.contracten.findMany({ where: eq(contracten.parentContractId, contract.id), columns: { id: true } });
    const contractIds = [contract.id, ...kinderen.map((k) => k.id)];

    const expliciet = new Map((v.nieuweTarieven ?? []).map((t) => [t.inzetId, t.nieuwTarief]));
    /** Per inzet uitdrukkelijk bevestigd dat het tarief omlaag mag (het vinkje van de beoordelaar bij een bon). */
    const magOmlaag = new Set((v.nieuweTarieven ?? []).filter((t) => t.verlagingToestaan).map((t) => t.inzetId));
    const rows = v.inzetIds.length ? await tx.query.inzetten.findMany({ where: and(inArray(inzetten.id, v.inzetIds), inArray(inzetten.contractId, contractIds)), with: { medewerker: true } }) : [];
    const resultaat: Array<{ inzetId: string; naam: string; van: number | null; naar: number | null }> = [];
    /** Niet toegepast, met de reden in gewone taal (al verwerkt, of het tarief zou omlaag gaan). */
    const overgeslagen: Array<{ inzetId: string; naam: string; reden: string }> = [];
    /** Wat de gebruiker moet weten over toegepaste tarieven (gepland, begrensd, afwijking niet bijgewerkt). */
    const meldingen: string[] = [];
    for (const i of rows) {
      const huidig = i.tarief !== null ? Number(i.tarief) : null;
      const opgegeven = expliciet.get(i.id);
      if (huidig === null && opgegeven === undefined) {
        resultaat.push({ inzetId: i.id, naam: i.medewerker.naam, van: null, naar: null });
        continue;
      }
      // Een ingangsdatum vóór de start van de inzet wordt begrensd op de startdatum (B-113); daar staat de regel dan.
      const ingang = i.startdatum && v.ingangsdatum < i.startdatum ? i.startdatum : v.ingangsdatum;
      // Idempotent per inzet + ingangsdatum: een tweede keer verwerken (dubbelklik, terugknop, heropende actie) stapelt niet (B-042).
      const alVerwerkt = await tx.query.tarieven.findFirst({
        where: and(eq(tarieven.inzetId, i.id), inArray(tarieven.geldigVanaf, [...new Set([v.ingangsdatum, ingang])]), eq(tarieven.reden, "indexatie")),
        columns: { bedrag: true },
      });
      if (alVerwerkt) {
        resultaat.push({ inzetId: i.id, naam: i.medewerker.naam, van: huidig, naar: null });
        overgeslagen.push({ inzetId: i.id, naam: i.medewerker.naam, reden: `al geïndexeerd per ${v.ingangsdatum} (€ ${Number(alVerwerkt.bedrag).toFixed(2)})` });
        continue;
      }
      const nieuw = opgegeven ?? indexeerBedrag(huidig!, v.percentage, v.afronding);
      // Een indexatie verlaagt nooit stil een tarief (3C-F2).
      if (huidig !== null && nieuw < huidig && !v.verlagingToestaan && !magOmlaag.has(i.id)) {
        resultaat.push({ inzetId: i.id, naam: i.medewerker.naam, van: huidig, naar: null });
        overgeslagen.push({ inzetId: i.id, naam: i.medewerker.naam, reden: `nieuw tarief € ${nieuw.toFixed(2)} is lager dan het huidige € ${huidig.toFixed(2)}` });
        continue;
      }
      // Via de historie (B1): de regel komt in `tarieven` en het tarief op de inzet volgt daaruit (een ingangsdatum in
      // de toekomst is gepland, een oude alleen historie). Op een verlaging is hierboven al gecontroleerd.
      const r = await legTariefVast(tx, {
        inzetId: i.id,
        bedrag: nieuw,
        geldigVanaf: v.ingangsdatum,
        reden: "indexatie",
        bron: `Indexatie ${jaar}: ${v.percentage}%${huidig !== null ? ` op € ${huidig.toFixed(2)}` : ""}${v.akkoordOp ? `, akkoord ${v.akkoordOp}` : ""}${v.toelichting ? ` (${v.toelichting})` : ""}`,
        functie: i.functie,
        today,
        verlagingAkkoord: true,
      });
      if (r.resultaat === "gepland") meldingen.push(`${i.medewerker.naam}: € ${nieuw.toFixed(2)} gaat in op ${r.geldigVanaf} (gepland)`);
      if (r.begrensdOpStart) meldingen.push(`${i.medewerker.naam}: ingangsdatum begrensd op de startdatum ${r.geldigVanaf}`);
      if (r.afwijking) meldingen.push(`${i.medewerker.naam}: het tarief op de inzet klopte al niet met de historie en is niet bijgewerkt; loop het na op de pagina Inzetten`);
      resultaat.push({ inzetId: i.id, naam: i.medewerker.naam, van: huidig, naar: nieuw });
    }

    // Aanvraag-acties van dit contract en zijn kinderen voor dít indexatiejaar zijn hiermee afgehandeld
    // (een oude bon van vorig jaar mag de aanvraag van dit jaar niet sluiten). Werd er niets toegepast omdat elk tarief
    // omlaag zou gaan, dan is er nog niets afgehandeld.
    const alleenVerlagingen = overgeslagen.length > 0 && overgeslagen.every((o) => o.reden.includes("lager")) && !resultaat.some((r) => r.naar !== null);
    if (!alleenVerlagingen) await tx
      .update(acties)
      .set({ status: "afgerond", afgerondOp: new Date() })
      .where(
        and(
          inArray(acties.contractId, contractIds),
          eq(acties.soort, "indexatie_aanvragen"),
          like(acties.dedupeKey, `%:${jaar}`),
          inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"]),
        ),
      );
    if (v.actieId && !alleenVerlagingen) await tx.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, v.actieId));

    // Achteraf: de facturatie moet de uren sinds de ingangsdatum nog corrigeren.
    let correctieActieId: string | null = null;
    const achteraf = (voorwaarden.indexatieWijze ?? "vooraf") === "achteraf_correctie" || v.forceerCorrectieActie === true;
    if (achteraf && resultaat.some((r) => r.naar !== null)) {
      // Dezelfde correctieperiode als in het verzoek aan de klant (B-043).
      const correctie = correctieTekst(today);
      const aanvraag = v.actieId ? await tx.query.acties.findFirst({ where: eq(acties.id, v.actieId) }) : null;
      const namen = resultaat
        .filter((r) => r.naar !== null)
        .map((r) => `${r.naam} (${r.van !== null ? `${bedragNl(r.van)} → ` : ""}${bedragNl(r.naar!)})`)
        .join(", ");
      const tmWeek = v.correctie?.tmWeek ? v.correctie.tmWeek.replace(/^(\d{4})-W(\d{1,2})$/, "$2/$1") : `${correctie.periode.eindWeek}`;
      const bedragen = v.correctie?.bedragen.length
        ? ` Bedragen volgens de bon: ${v.correctie.bedragen.map((b) => `${bedragNl(b.bedrag)} (${b.project})`).join(", ")}; totaal ${bedragNl(v.correctie.bedragen.reduce((a, b) => a + b.bedrag, 0))}.`
        : "";
      // Tekst die mensen lezen: datums als dd-mm-jjjj en bedragen met een komma (B-097, B-110).
      const omschrijving = isoDatumsNaarNl((v.historisch ? "Historisch (verwerkt uit een oude mail; correctie destijds al gedaan): " : "") + (v.correctie
        ? `Correctiefactuur opstellen voor de uren van ${v.ingangsdatum} t/m week ${tmWeek} met ${v.percentage}% en daarna het nieuwe tarief factureren.${bedragen}${v.correctie.bron ? ` Bron: ${v.correctie.bron}.` : ""} Betreft: ${namen}.`
        : `Correctiefactuur/-bon opstellen voor de uren van ${v.ingangsdatum} t/m ${correctie.tm} met ${v.percentage}% en vanaf ${correctie.vanaf} het nieuwe tarief factureren. Betreft: ${namen}.`));
      const dedupeKey = `indexatie_verwerken:${contract.id}:${jaar}`;
      const bestaandeCorrectie = await tx.query.acties.findFirst({ where: eq(acties.dedupeKey, dedupeKey) });
      if (bestaandeCorrectie) {
        await tx
          .update(acties)
          .set({
            omschrijving,
            status: v.historisch ? "afgerond" : bestaandeCorrectie.status === "genegeerd" ? "open" : bestaandeCorrectie.status,
            afgerondOp: v.historisch ? (bestaandeCorrectie.afgerondOp ?? new Date()) : bestaandeCorrectie.status === "afgerond" ? bestaandeCorrectie.afgerondOp : null,
            ...(v.emailInId ? { emailInId: v.emailInId } : {}),
          })
          .where(eq(acties.id, bestaandeCorrectie.id));
        correctieActieId = bestaandeCorrectie.id;
      } else {
        const [ins] = await tx
          .insert(acties)
          .values({
            soort: "indexatie_verwerken",
            titel: `Correctie indexatie ${jaar} (${v.percentage}%): ${contract.nummer} (${contract.klant?.naam ?? "?"})`,
            omschrijving,
            vervaldatum: toIsoDate(addDays(parseISO(today), 14)),
            dedupeKey,
            contractId: contract.id,
            inzetId: resultaat.find((r) => r.naar !== null)?.inzetId ?? null,
            toegewezenUserId: aanvraag?.toegewezenUserId ?? null,
            emailInId: v.emailInId ?? null,
            ...(v.historisch ? { status: "afgerond" as const, afgerondOp: new Date() } : {}),
          })
          .returning({ id: acties.id });
        correctieActieId = ins?.id ?? null;
      }
    }

    await tx.insert(auditLog).values({
      userId,
      actie: "indexatie.verwerkt",
      entiteit: "contract",
      entiteitId: contract.id,
      details: { percentage: v.percentage, ingangsdatum: v.ingangsdatum, afronding: v.afronding, resultaat, overgeslagen, meldingen, correctieActieId },
    });
    return { contractId: contract.id, resultaat, overgeslagen, meldingen, correctieActieId };
  });
}
