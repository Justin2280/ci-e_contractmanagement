import { beschermBestaandContract } from "@/lib/contracts/behoud-indexatie";
import { verhuisContractNaarKlant } from "@/lib/contracts/verhuis";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { claimMailVoorVerwerken } from "./mail-status";
import { beginregelVolgtStart, controleVan, herberekenHuidigTarief, legTariefVast, standUitHistorie, verbeterTariefregel, verlagingDoorHistorie, zorgVoorBeginregel, type TariefVastgelegd } from "@/lib/inzetten/tarieven";
import { metVerlagingBij, VerlagingNietBevestigd, verlagingTekst } from "./verlaging";
import { fmtMoney } from "@/lib/format";
import { MAX_TOESLAG, MAX_UURTARIEF } from "@/lib/review/tarief-vink";
import { legLooptijdVast } from "@/lib/inzetten/looptijd";
import { db } from "@/lib/db";
import {
  acties,
  auditLog,
  contactpersonen,
  contracten,
  contractSoort,
  einddatumType,
  indexatieSoort,
  indexatieWijze,
  inzetten,
  klanten,
  medewerkers,
  projecten,
  tarieven,
} from "@/lib/db/schema";
import { normalizeCompanyName, normalizeContractNumber } from "@/lib/normalize";
import { vindOfMaakMedewerker } from "./medewerker";
import { vindContact, vindProject } from "./koppelen";
import { findByNumber, findChildrenByPrefix } from "@/lib/contracts/numbers";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { normaliseerMaandDag } from "@/lib/settings-schema";

const optDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
/** "MM-DD" dat echt bestaat (29 februari → 28 februari); anders een foutmelding in gewone taal. */
const maandDag = (veld: string) =>
  z
    .string()
    .refine((v) => normaliseerMaandDag(v) !== null, `${veld} is geen bestaande datum: gebruik maand-dag, bijvoorbeeld 07-01 voor 1 juli.`)
    .transform((v) => normaliseerMaandDag(v)!);

export const ApprovePayloadSchema = z.object({
  emailId: z.string().uuid(),
  contract: z.object({
    bestaandContractId: z.string().uuid().nullable(),
    nummer: z.string().trim().min(1),
    titel: z.string().nullable(),
    soort: z.enum(contractSoort.enumValues),
    parentContractId: z.string().uuid().nullable(),
    /** Nummer van het bovenliggende contract als dat nog niet in de database staat. */
    parentContractnummerTekst: z.string().nullable().optional(),
    /** Andere kenmerken van hetzelfde contract (worden bij het contract bewaard voor latere herkenning). */
    contractnummerAlternatieven: z.array(z.string()).optional(),
    startdatum: optDate,
    einddatum: optDate,
    einddatumType: z.enum(einddatumType.enumValues),
    opzegtermijnDagen: z.number().int().nullable(),
    opzegtermijnToelichting: z.string().nullable(),
    verlengingAfspraak: z.string().nullable(),
    intermediair: z.string().nullable(),
    eindklant: z.string().nullable(),
    indexatie: z.enum(indexatieSoort.enumValues),
    indexatieMoment: maandDag("Indexatiemoment").nullable(),
    indexatieToelichting: z.string().nullable(),
    indexatieWijze: z.enum(indexatieWijze.enumValues).optional(),
    indexatieAanvraagMoment: maandDag("Aanvraagmoment indexatie").nullable().optional(),
    indexatieKwartaal: z.number().int().min(1).max(4).nullable().optional(),
    betalingstermijnDagen: z.number().int().nullable(),
    facturatieFrequentie: z.string().nullable(),
    factuurEisen: z.string().nullable(),
    getekendOp: optDate,
    samenvatting: z.string().nullable(),
    pdfBijlageId: z.string().uuid().nullable(),
    /** Bestaand contract: velden die de beoordelaar expliciet wil overschrijven (anders alleen lege velden aanvullen, B-068). */
    overschrijven: z.array(z.string()).optional(),
  }),
  klant: z.object({
    id: z.string().uuid().nullable(),
    nieuweNaam: z.string().nullable(),
    aliasToevoegen: z.string().nullable(),
    kvk: z.string().nullable(),
    factuurEmail: z.string().nullable(),
  }),
  project: z.object({
    naam: z.string().nullable(),
    code: z.string().nullable(),
    locatie: z.string().nullable(),
    /** Bestaand project van de klant dat de beoordelaar koos. */
    id: z.string().uuid().nullable().optional(),
    /** De beoordelaar koos uitdrukkelijk "nieuw project" (geen bijna-gelijk bestaand project gebruiken). */
    nieuw: z.boolean().optional(),
  }),
  contactpersonen: z.array(z.object({ naam: z.string(), email: z.string().nullable(), telefoon: z.string().nullable(), rol: z.string().nullable() })),
  /** `bedrag` is het kale tarief; `bedragInclToeslag` het tarief inclusief toeslag als het contract die apart noemt. */
  contractTarieven: z.array(
    z.object({
      functie: z.string().nullable(),
      bedrag: z.number(),
      bedragInclToeslag: z.number().nullable().optional(),
      toeslagToelichting: z.string().nullable().optional(),
      geldigVanaf: optDate,
    }),
  ),
  /** Tarievenbrief: nieuwe tarieven voor lopende inzetten op het contract en zijn kinderen. */
  inzetTarieven: z
    .array(
      z.object({
        inzetId: z.string().uuid(),
        bedrag: z.number(),
        geldigVanaf: optDate,
        functie: z.string().nullable(),
        toepassen: z.boolean(),
        /** De beoordelaar heeft bevestigd dat dit tarief lager mag zijn dan het huidige (B-113; de server weigert het anders). */
        verlagingAkkoord: z.boolean().optional(),
        /** De toeslag geldt niet voor deze inzet (geen apparatuur): `bedrag` is dan het kale tarief. Weggelaten = laten zoals het is. */
        zonderToeslag: z.boolean().optional(),
        /** De toeslag die in `bedrag` zit (0 of null = geen). Weggelaten = de opslag op de inzet laten zoals hij is. */
        opslag: z.number().nullable().optional(),
        opslagToelichting: z.string().nullable().optional(),
        /**
         * Het huidige tarief staat zonder toeslag in het systeem terwijl de toeslag wel geldt: verbeter ook de regel die nu
         * geldt met dit bedrag per uur. Niet voor een inzet zonder toeslag of een inzet waar al een opslag op staat.
         */
        huidigToeslag: z.number().nullable().optional(),
      }),
    )
    .optional(),
  personen: z.array(
    z.object({
      naam: z.string(),
      medewerkerId: z.string().uuid().nullable(),
      bestaandeInzetId: z.string().uuid().nullable(),
      functie: z.string().nullable(),
      tarief: z.number().nullable(),
      tariefGeldigVanaf: optDate,
      /** Alle tarieven met ingangsdatum uit het document; worden als tariefhistorie vastgelegd. */
      tariefHistorie: z
        .array(z.object({ bedrag: z.number(), geldigVanaf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), toelichting: z.string().nullable() }))
        .optional(),
      startdatum: optDate,
      einddatum: optDate,
      einddatumType: z.enum(einddatumType.enumValues),
      inzetOmvang: z.string().nullable(),
      actiehouderUserId: z.string().uuid().nullable(),
      overslaan: z.boolean(),
      /** Medewerker is niet meer in dienst: inzet(ten) beëindigen en medewerker inactief maken. */
      uitDienst: z.boolean().optional(),
      uitDienstOp: optDate.optional(),
      /** De beoordelaar heeft bevestigd dat het tarief van de bestaande inzet omlaag mag (B-113; de server weigert het anders). */
      verlagingAkkoord: z.boolean().optional(),
    }),
  ),
});
export type ApprovePayload = z.infer<typeof ApprovePayloadSchema>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function approveExtraction(payload: ApprovePayload, userId: string, opts: { today?: string } = {}) {
  const p = ApprovePayloadSchema.parse(payload);
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  /** Meldingen over tarieven voor de beoordelaar (gepland, begrensd op de startdatum, alleen historie). */
  const tariefMeldingen: string[] = [];
  // Einddatum vóór startdatum is geen geldige looptijd (B-081).
  const eindVoorStart = (x: { startdatum: string | null; einddatum: string | null; einddatumType: string }) =>
    x.einddatumType === "vast" && Boolean(x.einddatum && x.startdatum && x.einddatum < x.startdatum);
  if (eindVoorStart(p.contract)) throw new Error("De einddatum van het contract ligt vóór de startdatum; pas een van beide aan.");
  // Tarieventabel: een tarief inclusief toeslag heeft het kale tarief nodig (anders is de toeslag niet te bepalen), en
  // een onmogelijk hoog bedrag is een tikfout.
  for (const t of p.contractTarieven) {
    const wie = t.functie ?? "een regel van de tarieventabel";
    if (t.bedragInclToeslag != null && t.bedragInclToeslag > 0 && !(t.bedrag > 0)) {
      throw new Error(`Vul bij ${wie} ook het tarief zonder toeslag in, of haal het tarief inclusief toeslag weg.`);
    }
    if (t.bedrag > MAX_UURTARIEF || (t.bedragInclToeslag ?? 0) > MAX_UURTARIEF) throw new Error(`Het tarief bij ${wie} kan niet kloppen: het is hoger dan ${fmtMoney(MAX_UURTARIEF)} per uur.`);
  }
  if ((p.inzetTarieven ?? []).some((t) => t.toepassen && t.huidigToeslag != null && (t.huidigToeslag < 0 || t.huidigToeslag > MAX_TOESLAG))) {
    throw new Error(`De toeslag over het huidige tarief kan niet kloppen: vul een bedrag in tussen ${fmtMoney(0)} en ${fmtMoney(MAX_TOESLAG)} per uur.`);
  }
  if ((p.inzetTarieven ?? []).some((t) => t.toepassen && t.bedrag > MAX_UURTARIEF)) throw new Error(`Een van de nieuwe tarieven kan niet kloppen: het is hoger dan ${fmtMoney(MAX_UURTARIEF)} per uur.`);
  for (const persoon of p.personen) {
    if (!persoon.overslaan && !persoon.uitDienst && eindVoorStart(persoon)) throw new Error(`De einddatum van ${persoon.naam} ligt vóór de startdatum; pas een van beide aan.`);
  }
  // Een ongeldig e-mailadres uit het document wordt niet opgeslagen (B-081).
  const geldigeMail = (e: string | null) => (e && EMAIL.test(e.trim()) ? e.trim() : null);
  p.klant.factuurEmail = geldigeMail(p.klant.factuurEmail);
  p.contactpersonen = p.contactpersonen.map((c) => ({ ...c, email: geldigeMail(c.email) }));

  return db.transaction(async (tx) => {
    // Eenmalig: een al verwerkte of genegeerde mail wordt geweigerd (B-066, B-114).
    await claimMailVoorVerwerken(tx, p.emailId);
    // Klant
    let klantId = p.klant.id;
    if (!klantId && p.klant.nieuweNaam) {
      const norm = normalizeCompanyName(p.klant.nieuweNaam);
      const existing = await tx.query.klanten.findFirst({ where: eq(klanten.naamGenormaliseerd, norm) });
      if (existing) klantId = existing.id;
      else {
        const [k] = await tx
          .insert(klanten)
          .values({ naam: p.klant.nieuweNaam, naamGenormaliseerd: norm, kvk: p.klant.kvk, factuurEmail: p.klant.factuurEmail })
          .returning();
        klantId = k.id;
      }
    }
    if (klantId && p.klant.aliasToevoegen) {
      const k = await tx.query.klanten.findFirst({ where: eq(klanten.id, klantId) });
      if (k && !k.aliassen.map(normalizeCompanyName).includes(normalizeCompanyName(p.klant.aliasToevoegen))) {
        await tx.update(klanten).set({ aliassen: [...k.aliassen, p.klant.aliasToevoegen] }).where(eq(klanten.id, klantId));
      }
    }

    // Project: het gekozen project, anders een bestaand project met een bijna-gelijke naam (B-077), anders nieuw.
    let projectId: string | null = null;
    const projectExpliciet = Boolean(p.project.id || p.project.nieuw);
    if (klantId && (p.project.naam || p.project.id)) {
      const vanKlant = await tx.query.projecten.findMany({ where: eq(projecten.klantId, klantId) });
      const gekozen = p.project.id ? vanKlant.find((pr) => pr.id === p.project.id) : undefined;
      const bijna = !gekozen && !p.project.nieuw ? vindProject(vanKlant, p.project.naam) : null;
      if (gekozen ?? bijna) projectId = (gekozen ?? bijna)!.id;
      else if (p.project.naam) {
        const [pr] = await tx.insert(projecten).values({ klantId, naam: p.project.naam, code: p.project.code, locatie: p.project.locatie }).returning();
        projectId = pr.id;
      }
    }

    // Contactpersonen: geen dubbel contact bij hetzelfde e-mailadres of dezelfde volledige naam (B-119).
    if (klantId) {
      const existing = await tx.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) });
      for (const c of p.contactpersonen) {
        if (vindContact(existing, c)) continue;
        const [nieuw] = await tx.insert(contactpersonen).values({ klantId, ...c }).returning();
        existing.push(nieuw);
      }
    }

    // Contract; het bovenliggende contract alsnog op nummer koppelen als het inmiddels bestaat.
    const alleContracten = await tx.query.contracten.findMany({
      columns: { id: true, nummer: true, parentContractId: true, parentContractnummerTekst: true, nummerAlternatieven: true },
    });
    const isTariefdocument = p.contract.soort === "tarievenbrief" || p.contract.soort === "verlenging";
    const alternatieven = (p.contract.contractnummerAlternatieven ?? []).map((n) => n.trim()).filter((n) => n && normalizeContractNumber(n) !== normalizeContractNumber(p.contract.nummer));
    const parentTekst = p.contract.parentContractnummerTekst?.trim() || null;
    const parentContractId =
      p.contract.parentContractId ?? (parentTekst ? (findByNumber(parentTekst, alleContracten, p.contract.bestaandContractId ?? undefined)?.id ?? null) : null);
    const contractValues = {
      nummer: p.contract.nummer,
      titel: p.contract.titel,
      soort: p.contract.soort,
      klantId,
      projectId,
      parentContractId,
      parentContractnummerTekst: parentTekst,
      nummerAlternatieven: alternatieven,
      startdatum: p.contract.startdatum,
      einddatum: p.contract.einddatumType === "vast" ? p.contract.einddatum : null,
      einddatumType: p.contract.einddatumType,
      opzegtermijnDagen: p.contract.opzegtermijnDagen,
      opzegtermijnToelichting: p.contract.opzegtermijnToelichting,
      verlengingAfspraak: p.contract.verlengingAfspraak,
      intermediair: p.contract.intermediair,
      eindklant: p.contract.eindklant,
      indexatie: p.contract.indexatie,
      indexatieMoment: p.contract.indexatieMoment,
      indexatieToelichting: p.contract.indexatieToelichting,
      indexatieWijze: p.contract.indexatieWijze ?? "vooraf",
      indexatieAanvraagMoment: p.contract.indexatieAanvraagMoment ?? null,
      indexatieKwartaal: p.contract.indexatieKwartaal ?? null,
      betalingstermijnDagen: p.contract.betalingstermijnDagen,
      facturatieFrequentie: p.contract.facturatieFrequentie,
      factuurEisen: p.contract.factuurEisen,
      getekendOp: p.contract.getekendOp,
      samenvatting: p.contract.samenvatting,
      status: "actief" as const,
      reviewStatus: "goedgekeurd" as const,
      bronEmailId: p.emailId,
      pdfBijlageId: p.contract.pdfBijlageId,
    };
    let contractId: string;
    let contractNummer = p.contract.nummer;
    if (p.contract.bestaandContractId) {
      contractId = p.contract.bestaandContractId;
      const current = await tx.query.contracten.findFirst({ where: eq(contracten.id, contractId) });
      if (!current) throw new Error("Het gekozen bestaande contract bestaat niet meer; kies het contract opnieuw.");
      contractNummer = current.nummer;
      // Only overwrite with non-null values so a tarievenbrief does not wipe known data.
      const patch: Record<string, unknown> = Object.fromEntries(Object.entries(contractValues).filter(([, v]) => v !== null && v !== undefined));
      // Niets stilletjes overschrijven (B-068): alleen lege velden aanvullen (bij een tarievenbrief/verlenging alleen de
      // einddatum), plus wat de beoordelaar expliciet aanpaste; nummer en status blijven; indexatie-afspraken blijven.
      beschermBestaandContract(patch, current, {
        isTariefdocument,
        overschrijven: [...(p.contract.overschrijven ?? []), ...(projectExpliciet ? ["projectId"] : [])],
        indexatieToelichting: p.contract.indexatieToelichting,
        indexatieKwartaal: p.contract.indexatieKwartaal,
      });
      // Het nummer van het bestaande contract blijft; een ander nummer uit het document wordt een alternatief kenmerk.
      const bekend = current.nummerAlternatieven ?? [];
      const nieuweAlternatieven = [...alternatieven, p.contract.nummer].filter(
        (a, i, l) =>
          normalizeContractNumber(a) !== normalizeContractNumber(current.nummer) &&
          !bekend.some((b) => normalizeContractNumber(b) === normalizeContractNumber(a)) &&
          l.findIndex((x) => normalizeContractNumber(x) === normalizeContractNumber(a)) === i,
      );
      patch.nummerAlternatieven = [...bekend, ...nieuweAlternatieven];
      // Naar een andere klant: de inzetten (en hun project) gaan mee; contactpersonen van de oude klant gaan eraf (B-080).
      if (klantId && current.klantId && current.klantId !== klantId) await verhuisContractNaarKlant(tx, current, klantId);
      let notities = current.notities?.replace("document nog niet gekoppeld.", "document gekoppeld.") ?? current.notities ?? null;
      if (isTariefdocument) {
        // Een tarievenbrief/verlenging verandert het contract zelf niet van soort en vervangt het contractdocument niet.
        delete patch.soort;
        const regel = `${p.contract.soort === "verlenging" ? "Verlenging" : "Tarievenbrief"} verwerkt op ${today}${p.contract.einddatum ? `, looptijd tot ${p.contract.einddatum}` : ""}.`;
        notities = notities ? `${notities}\n${regel}` : regel;
      }
      await tx.update(contracten).set({ ...patch, notities }).where(eq(contracten.id, contractId));
    } else {
      const [c] = await tx.insert(contracten).values(contractValues).returning();
      contractId = c.id;
      // Nieuw raam-/regiecontract: eerder ingelezen NOVK's/aanvullingen met dit nummer als prefix eronder hangen.
      for (const kind of findChildrenByPrefix(p.contract.nummer, alleContracten)) {
        if (!kind.parentContractId) await tx.update(contracten).set({ parentContractId: contractId }).where(eq(contracten.id, kind.id));
      }
    }
    // Wezen koppelen: contracten die op dit nummer wachtten als bovenliggend contract.
    const eigenNorm = normalizeContractNumber(p.contract.nummer);
    for (const c of alleContracten) {
      if (c.id === contractId || c.parentContractId || !c.parentContractnummerTekst) continue;
      if (normalizeContractNumber(c.parentContractnummerTekst) === eigenNorm) {
        await tx.update(contracten).set({ parentContractId: contractId }).where(eq(contracten.id, c.id));
      }
    }

    for (const t of p.contractTarieven) {
      await tx.insert(tarieven).values({
        contractId,
        functie: t.functie,
        bedrag: t.bedrag.toFixed(2),
        // Alleen een echt hoger bedrag is een toeslag.
        bedragInclToeslag: t.bedragInclToeslag != null && t.bedragInclToeslag > t.bedrag ? t.bedragInclToeslag.toFixed(2) : null,
        toeslagToelichting: t.bedragInclToeslag != null && t.bedragInclToeslag > t.bedrag ? (t.toeslagToelichting ?? null) : null,
        geldigVanaf: t.geldigVanaf ?? p.contract.startdatum ?? today,
        reden: p.contract.soort === "tarievenbrief" || p.contract.soort === "verlenging" ? "indexatie" : "initieel",
        bron: `E-mail ${p.emailId}`,
      });
    }

    /**
     * Legt de tariefhistorie uit een document vast op een inzet: één `tarieven`-rij per
     * (bedrag, ingangsdatum) die er nog niet is. De eerste regel is `initieel`, een regel met een
     * percentage/indexatie in de toelichting `indexatie`, de rest `verlenging`.
     */
    const schrijfTariefHistorie = async (inzetId: string, historie: Array<{ bedrag: number; geldigVanaf: string; toelichting: string | null }>, functie: string | null) => {
      if (!historie.length) return 0;
      const bestaand = await tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzetId) });
      const gezien = new Set(bestaand.map((t) => `${Number(t.bedrag).toFixed(2)}@${t.geldigVanaf}`));
      const gesorteerd = [...historie].sort((a, b) => a.geldigVanaf.localeCompare(b.geldigVanaf));
      let geschreven = 0;
      for (const [i, h] of gesorteerd.entries()) {
        const bedrag = h.bedrag.toFixed(2);
        const key = `${bedrag}@${h.geldigVanaf}`;
        if (gezien.has(key)) continue;
        gezien.add(key);
        const toelichting = h.toelichting ?? "";
        const reden = i === 0 && bestaand.length === 0 ? "initieel" : /%|indexa|inflatie|verhoging|tariefaanpassing/i.test(toelichting) ? "indexatie" : "verlenging";
        await tx.insert(tarieven).values({
          inzetId,
          functie,
          bedrag,
          geldigVanaf: h.geldigVanaf,
          reden,
          bron: `Document via e-mail ${p.emailId}${toelichting ? ` — ${toelichting}` : ""}`,
        });
        geschreven++;
      }
      return geschreven;
    };

    // Personen -> medewerkers + inzetten
    const inzetIds: string[] = [];
    const uitDienstInzetIds = new Set<string>();
    for (const [persoonIndex, persoon] of p.personen.entries()) {
      if (persoon.overslaan) continue;
      const bij = { soort: "persoon", index: persoonIndex } as const;
      const akkoord = persoon.verlagingAkkoord === true;
      // Geen medewerker gekozen = de beoordelaar koos "Nieuwe medewerker": dan ook echt een nieuwe (B-070).
      const medewerkerId = persoon.medewerkerId ?? (await vindOfMaakMedewerker(tx, persoon.naam, { functie: persoon.functie, nieuw: true })).id;
      const uitDienst = persoon.uitDienst === true;
      const uitDienstOp = uitDienst ? (persoon.uitDienstOp ?? persoon.einddatum ?? p.contract.einddatum ?? today) : null;
      // De inzet van een andere medewerker wordt nooit overschreven (B-065).
      if (persoon.bestaandeInzetId) await controleerInzetVanMedewerker(tx, persoon.bestaandeInzetId, medewerkerId, persoon.naam);
      // Geen duplicaat: bestaat er al een lopende inzet van deze medewerker op dit contract, werk die bij.
      let bestaandeInzetId = persoon.bestaandeInzetId;
      if (!bestaandeInzetId) {
        const dup = await tx.query.inzetten.findFirst({
          where: and(eq(inzetten.medewerkerId, medewerkerId), eq(inzetten.contractId, contractId), zonderEindbesluit()),
        });
        if (dup) bestaandeInzetId = dup.id;
      }
      // Een inzet die op een contract wacht (bv. per mail afgesproken: nog geen contract gekoppeld), wordt aangevuld
      // als het de enige zo'n inzet van deze medewerker bij deze klant is (A2: vroeger de status contract_wachten).
      if (!bestaandeInzetId && klantId) {
        const wachtend = await tx.query.inzetten.findMany({
          where: and(eq(inzetten.medewerkerId, medewerkerId), eq(inzetten.klantId, klantId), isNull(inzetten.contractId), zonderEindbesluit()),
        });
        if (wachtend.length === 1) bestaandeInzetId = wachtend[0].id;
      }
      const tariefStr = persoon.tarief !== null ? persoon.tarief.toFixed(2) : null;
      // Het tarief staat niet in `values`: het loopt alleen via de historie (B1).
      const tariefPer = persoon.tariefGeldigVanaf ?? persoon.startdatum ?? today;
      const values = {
        medewerkerId,
        contractId,
        contractnummerTekst: contractNummer,
        klantId,
        projectId,
        functie: persoon.functie,
        startdatum: persoon.startdatum,
        einddatum: uitDienst ? uitDienstOp : persoon.einddatumType === "vast" ? persoon.einddatum : null,
        einddatumType: uitDienst ? ("vast" as const) : persoon.einddatumType,
        inzetOmvang: persoon.inzetOmvang,
        actiehouderUserId: persoon.actiehouderUserId,
        status: uitDienst ? ("beeindigd" as const) : ("actief" as const),
      };
      if (bestaandeInzetId) {
        const current = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, bestaandeInzetId) });
        const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined));
        // Het project van een bestaande inzet blijft, tenzij de beoordelaar zelf een project koos (B-077).
        if (current?.projectId && !projectExpliciet) delete patch.projectId;
        // einddatumType may legitimately switch to a non-fixed type
        patch.einddatumType = values.einddatumType;
        if (values.einddatumType !== "vast") patch.einddatum = null;
        // Het eerste contract bij een inzet die erop wachtte: het tarief is het begintarief (A2: was status contract_wachten).
        const wasVoorlopig = Boolean(current && !current.contractId);
        // Het tarief loopt via de historie (B-069): een toekomstig tarief is gepland, een oud tarief alleen historie.
        // Een lager tarief dan het huidige alleen met het vinkje van de beoordelaar; de server weigert het anders (B-113).
        if (tariefStr && current?.tarief && Number(tariefStr) < Number(current.tarief) && !akkoord) {
          throw new VerlagingNietBevestigd(verlagingTekst(persoon.naam, current.tarief, tariefStr), bij);
        }
        if (tariefStr || (persoon.tariefHistorie ?? []).length) await zorgVoorBeginregel(tx, bestaandeInzetId, today);
        // Hoe het tarief op de inzet zich vóór deze mail verhield tot de historie: een bestaande afwijking blijft staan.
        const voor = await controleVan(tx, bestaandeInzetId, today);
        await tx
          .update(inzetten)
          .set({ ...patch, ...(values.startdatum ? { startdatumVoorlopig: false } : {}) })
          .where(eq(inzetten.id, bestaandeInzetId));
        if (current) await legLooptijdVast(tx, bestaandeInzetId, current, { bron: "E-mail", emailId: p.emailId, userId });
        await beginregelVolgtStart(tx, bestaandeInzetId, current?.startdatum ?? null);
        const historieVoor = await tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, bestaandeInzetId) });
        const uitHistorie = await schrijfTariefHistorie(bestaandeInzetId, persoon.tariefHistorie ?? [], persoon.functie);
        if (uitHistorie) {
          // De tarieventabel uit het document mag het tarief van nu of straks niet verlagen zonder akkoord (B-113).
          if (!akkoord) {
            const na = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, bestaandeInzetId), columns: { startdatum: true } });
            const historieNa = await tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, bestaandeInzetId) });
            const lager = verlagingDoorHistorie(current?.tarief ?? null, historieVoor, historieNa, na?.startdatum ?? null, today);
            if (lager) throw new VerlagingNietBevestigd(verlagingTekst(persoon.naam, lager.van, lager.naar, lager.per), bij);
          }
          const k = await herberekenHuidigTarief(tx, bestaandeInzetId, today, voor);
          if (k?.afwijking) tariefMeldingen.push(afwijkingTekst(persoon.naam));
        } else if (tariefStr && current?.tarief !== tariefStr) {
          // `legTariefVast` weigert zelf een tarief dat lager is dan wat op de ingangsdatum geldt (ook een gepland tarief).
          const r = await metVerlagingBij(persoon.naam, bij, () =>
            legTariefVast(tx, {
              inzetId: bestaandeInzetId,
              bedrag: persoon.tarief!,
              geldigVanaf: tariefPer,
              reden: wasVoorlopig ? "initieel" : p.contract.soort === "tarievenbrief" || p.contract.soort === "verlenging" ? "indexatie" : "verlenging",
              bron: `E-mail ${p.emailId}`,
              functie: persoon.functie,
              today,
              verlagingAkkoord: akkoord,
            }),
          );
          tariefMeldingen.push(...tariefMelding(persoon.naam, tariefStr, r));
        }
        inzetIds.push(bestaandeInzetId);
      } else {
        const [i] = await tx.insert(inzetten).values(values).returning();
        await legLooptijdVast(tx, i.id, null, { bron: "E-mail", emailId: p.emailId, userId });
        const uitHistorie = await schrijfTariefHistorie(i.id, persoon.tariefHistorie ?? [], persoon.functie);
        // Nieuwe inzet: eerst de historie, daarna volgt het tarief op de inzet daaruit.
        if (uitHistorie) await herberekenHuidigTarief(tx, i.id, today, { soort: "klopt" });
        if (!uitHistorie && tariefStr) {
          await legTariefVast(tx, { inzetId: i.id, bedrag: persoon.tarief!, geldigVanaf: tariefPer, reden: "initieel", bron: `E-mail ${p.emailId}`, functie: persoon.functie, today, verlagingAkkoord: true });
        }
        inzetIds.push(i.id);
      }
      if (uitDienst && uitDienstOp) {
        const eigenInzetId = inzetIds[inzetIds.length - 1];
        const r = await zetMedewerkerUitDienst(tx, medewerkerId, uitDienstOp, { extraInzetIds: [eigenInzetId], userId, emailId: p.emailId });
        for (const id of [...r.beeindigd, eigenInzetId]) uitDienstInzetIds.add(id);
      }
    }

    // Tarievenbrief: nieuwe tarieven op lopende inzetten (van dit contract en zijn kinderen)
    const geindexeerd: string[] = [];
    const huidigVerbeterd: Array<{ inzetId: string; van: string; naar: string; vanaf: string }> = [];
    for (const t of p.inzetTarieven ?? []) {
      if (!t.toepassen) continue;
      let inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, t.inzetId) });
      if (!inzet) continue;
      const geldigVanaf = t.geldigVanaf ?? p.contract.startdatum ?? today;
      const med = await tx.query.medewerkers.findFirst({ where: eq(medewerkers.id, inzet.medewerkerId), columns: { naam: true } });
      // Lager dan het huidige tarief alleen met het vinkje van de beoordelaar; de server weigert het anders (B-113).
      const naam = med?.naam ?? "inzet";
      const bij = { soort: "inzetTarief", inzetId: inzet.id } as const;
      // Het huidige tarief stond zonder toeslag in het systeem: verbeter de regel die nu geldt (keuze van de beoordelaar).
      const huidigMee = Boolean(t.huidigToeslag && t.huidigToeslag > 0 && t.zonderToeslag !== true && !inzet.zonderToeslag && inzet.tarief && !(Number(inzet.tariefOpslag ?? 0) > 0));
      let huidigGedaan = false;
      if (huidigMee) {
        await zorgVoorBeginregel(tx, inzet.id, today);
        const rijen = await tx.query.tarieven.findMany({ where: eq(tarieven.inzetId, inzet.id), orderBy: [asc(tarieven.geldigVanaf), asc(tarieven.createdAt)] });
        const { stand } = standUitHistorie(rijen, inzet.startdatum, today);
        if (stand) {
          const r = await verbeterTariefregel(tx, { regelId: stand.id, inzetId: inzet.id, bedrag: Number(stand.bedrag) + t.huidigToeslag!, geldigVanaf: stand.geldigVanaf, today, verlagingAkkoord: false, door: "de beoordelaar (toeslag over het huidige tarief)" });
          huidigVerbeterd.push({ inzetId: inzet.id, van: r.van.bedrag, naar: r.naar.bedrag, vanaf: r.naar.geldigVanaf });
          tariefMeldingen.push(`${naam}: het huidige tarief is verbeterd naar ${fmtMoney(r.naar.bedrag)} (was ${fmtMoney(r.van.bedrag)}, vanaf ${r.naar.geldigVanaf})`);
          inzet = (await tx.query.inzetten.findFirst({ where: eq(inzetten.id, t.inzetId) }))!;
          huidigGedaan = true;
        }
      }
      if (inzet.tarief && t.bedrag < Number(inzet.tarief) && !t.verlagingAkkoord) throw new VerlagingNietBevestigd(verlagingTekst(naam, inzet.tarief, t.bedrag.toFixed(2)), bij);
      if (!inzet.functie && t.functie) await tx.update(inzetten).set({ functie: t.functie }).where(eq(inzetten.id, inzet.id));
      // Met of zonder toeslag, en de toeslag die in het tarief zit: zoals de beoordelaar het in de regel heeft gezet.
      const toeslag: Partial<typeof inzetten.$inferInsert> = {};
      if (t.zonderToeslag !== undefined) toeslag.zonderToeslag = t.zonderToeslag;
      if (t.zonderToeslag === true) {
        toeslag.tariefOpslag = null;
        toeslag.tariefOpslagToelichting = null;
      } else if (huidigGedaan) {
        // De toeslag die nu bij het huidige tarief is opgeteld komt als opslag op de inzet, ook als de tabel voor het
        // nieuwe jaar een ander bedrag of geen toeslag noemt. Daardoor telt een volgende brief hem niet nog eens op.
        toeslag.tariefOpslag = t.huidigToeslag!.toFixed(2);
        toeslag.tariefOpslagToelichting = t.opslagToelichting ?? inzet.tariefOpslagToelichting ?? "ICT";
      } else if (t.opslag !== undefined) {
        toeslag.tariefOpslag = t.opslag && t.opslag > 0 ? t.opslag.toFixed(2) : null;
        toeslag.tariefOpslagToelichting = t.opslag && t.opslag > 0 ? (t.opslagToelichting ?? inzet.tariefOpslagToelichting ?? null) : null;
      }
      if (Object.keys(toeslag).length) await tx.update(inzetten).set(toeslag).where(eq(inzetten.id, inzet.id));
      // Via de historie (B-069/B-113): toekomst = gepland, vóór een latere regel = alleen historie, vóór de start = begrensd.
      // Ook lager dan een al gepland tarief op die datum: `legTariefVast` weigert het zonder akkoord.
      const r = await metVerlagingBij(naam, bij, () =>
        legTariefVast(tx, { inzetId: inzet.id, bedrag: t.bedrag, geldigVanaf, reden: "indexatie", bron: `E-mail ${p.emailId}`, functie: t.functie, today, verlagingAkkoord: t.verlagingAkkoord === true }),
      );
      tariefMeldingen.push(...tariefMelding(naam, t.bedrag.toFixed(2), r));
      geindexeerd.push(inzet.id);
    }
    // Indexatie-acties van dit contract en zijn kinderen zijn afgehandeld zodra een tarievenbrief is verwerkt
    // (ook als die een nieuw raamcontract aanmaakt) of nieuwe tarieven op inzetten zijn toegepast.
    if (isTariefdocument || geindexeerd.length || (p.contract.soort === "raamovereenkomst" && p.contractTarieven.length && p.inzetTarieven?.length)) {
      const kinderen = await tx.query.contracten.findMany({ where: eq(contracten.parentContractId, contractId), columns: { id: true } });
      await tx
        .update(acties)
        .set({ status: "afgerond", afgerondOp: new Date() })
        .where(
          and(
            inArray(acties.contractId, [contractId, ...kinderen.map((k) => k.id)]),
            eq(acties.soort, "indexatie_aanvragen"),
            inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"]),
          ),
        );
    }

    // Close acties that this document resolves (acties of uit-dienst-inzetten zijn al genegeerd)
    const afgerondIds = inzetIds.filter((id) => !uitDienstInzetIds.has(id));
    if (afgerondIds.length) {
      await tx
        .update(acties)
        .set({ status: "afgerond", afgerondOp: new Date() })
        .where(
          and(
            inArray(acties.inzetId, afgerondIds),
            inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"]),
            inArray(acties.soort, ["contract_opvragen", "overeenkomst_opvragen", "verlenging_uitvragen", ...(p.contract.soort === "tarievenbrief" ? ["indexatie_aanvragen" as const] : [])]),
          ),
        );
    }

    await tx.insert(auditLog).values({ userId, actie: "extractie.goedgekeurd", entiteit: "contract", entiteitId: contractId, details: { emailId: p.emailId, inzetIds, geindexeerd, ...(huidigVerbeterd.length ? { huidigVerbeterd } : {}) } });
    return { contractId, inzetIds, geindexeerd, tariefMeldingen };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function tariefMelding(naam: string, bedrag: string, r: TariefVastgelegd): string[] {
  const m: string[] = [];
  if (r.begrensdOpStart) m.push(`${naam}: ingangsdatum van ${fmtMoney(bedrag)} begrensd op de startdatum ${r.geldigVanaf}`);
  if (r.resultaat === "gepland") m.push(`${naam}: ${fmtMoney(bedrag)} gaat in op ${r.geldigVanaf} (gepland)`);
  if (r.resultaat === "historie") m.push(`${naam}: ${fmtMoney(bedrag)} per ${r.geldigVanaf} alleen in de historie gezet; er geldt al een nieuwer tarief`);
  if (r.afwijking) m.push(afwijkingTekst(naam));
  return m;
}

function afwijkingTekst(naam: string): string {
  return `${naam}: het tarief op de inzet klopte al niet met de historie en is niet bijgewerkt; loop het na op de pagina Inzetten`;
}

/** Weigert als de gekozen inzet bij een andere medewerker hoort dan de gekozen/nieuwe medewerker. */
export async function controleerInzetVanMedewerker(tx: Tx, inzetId: string, medewerkerId: string, naam: string): Promise<void> {
  const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, inzetId), with: { medewerker: true } });
  if (inzet && inzet.medewerkerId !== medewerkerId) {
    throw new Error(
      `De gekozen inzet hoort bij ${inzet.medewerker?.naam ?? "een andere medewerker"}, niet bij ${naam}. Kies de juiste medewerker of laat een nieuwe inzet aanmaken.`,
    );
  }
}

export interface UitDienstAanpassing {
  id: string;
  /** Hoe de inzet vóór het uit dienst melden stond; "Weer in dienst" zet dit terug. */
  vorige: { einddatum: string | null; einddatumType: string; status: string; notities: string | null };
  naar: { einddatum: string | null; status: string };
  /** De inzet zou pas na de uitdienstdatum starten: gaat niet door. */
  nietGestart: boolean;
}

const UIT_DIENST_LOG = "inzet.uit_dienst_aangepast";

/**
 * Markeert een medewerker als uit dienst (B-083/B-102): actief = false, en alleen de lopende inzetten
 * die NA de uitdienstdatum doorlopen (einddatum later of geen einddatum) worden ingekort tot die datum.
 * Een inzet met een eerdere einddatum blijft zoals hij is; een inzet die pas na de uitdienstdatum zou
 * starten verliest zijn geplande einddatum en krijgt status "beëindigd" met een notitie dat hij niet doorgaat. De
 * vorige stand komt per inzet in het audit-log, zodat "Weer in dienst" hem kan herstellen. Open acties
 * van de aangepaste inzetten worden genegeerd.
 */
export async function zetMedewerkerUitDienst(
  tx: Tx,
  medewerkerId: string,
  uitDienstOp: string,
  opts: { extraInzetIds?: string[]; userId?: string | null; emailId?: string | null } = {},
): Promise<{ beeindigd: string[]; aangepast: UitDienstAanpassing[] }> {
  await tx.update(medewerkers).set({ actief: false, uitDienstOp }).where(eq(medewerkers.id, medewerkerId));
  const lopend = await tx.query.inzetten.findMany({
    where: and(eq(inzetten.medewerkerId, medewerkerId), zonderEindbesluit()),
  });
  const aangepast: UitDienstAanpassing[] = [];
  for (const i of lopend) {
    const vorige = { einddatum: i.einddatum, einddatumType: i.einddatumType, status: i.status, notities: i.notities };
    const nietGestart = Boolean(i.startdatum && i.startdatum > uitDienstOp);
    if (nietGestart) {
      const notitie = `Gaat niet door: medewerker uit dienst per ${uitDienstOp} (inzet zou starten op ${i.startdatum}).`;
      await tx
        .update(inzetten)
        // De geplande looptijd vervalt: een einddatum in de toekomst zou de inzet later alsnog op de facturatielijst
        // zetten. De oude waarden staan in het audit-log, zodat "Weer in dienst" ze terugzet.
        .set({ status: "beeindigd", einddatum: null, einddatumType: i.einddatumType === "vast" ? "ntb" : i.einddatumType, notities: [i.notities, notitie].filter(Boolean).join("\n") })
        .where(eq(inzetten.id, i.id));
      await legLooptijdVast(tx, i.id, i, { bron: "Medewerker uit dienst", userId: opts.userId, emailId: opts.emailId });
      aangepast.push({ id: i.id, vorige, naar: { einddatum: null, status: "beeindigd" }, nietGestart });
    } else if (i.einddatumType !== "vast" || !i.einddatum || i.einddatum > uitDienstOp) {
      await tx.update(inzetten).set({ status: "beeindigd", einddatum: uitDienstOp, einddatumType: "vast" }).where(eq(inzetten.id, i.id));
      await legLooptijdVast(tx, i.id, i, { bron: "Medewerker uit dienst", userId: opts.userId, emailId: opts.emailId });
      aangepast.push({ id: i.id, vorige, naar: { einddatum: uitDienstOp, status: "beeindigd" }, nietGestart });
    }
  }
  for (const a of aangepast) {
    await tx.insert(auditLog).values({ userId: opts.userId ?? null, actie: UIT_DIENST_LOG, entiteit: "inzet", entiteitId: a.id, details: { medewerkerId, uitDienstOp, vorige: a.vorige, naar: a.naar } });
  }
  const ids = aangepast.map((a) => a.id);
  const actieIds = [...new Set([...ids, ...(opts.extraInzetIds ?? [])])];
  if (actieIds.length) {
    await tx
      .update(acties)
      .set({ status: "genegeerd", afgerondOp: new Date() })
      .where(and(inArray(acties.inzetId, actieIds), inArray(acties.status, ["open", "conceptmail_klaar"])));
  }
  return { beeindigd: ids, aangepast };
}

/**
 * Maakt een uit-dienst-markering ongedaan en zet de inzetten terug die door het uit dienst melden zijn
 * aangepast (B-102), voor zover ze sindsdien niet anders zijn gewijzigd. Geeft de herstelde inzetten terug.
 */
export async function herstelMedewerkerInDienst(tx: Tx, medewerkerId: string): Promise<{ hersteld: string[] }> {
  const m = await tx.query.medewerkers.findFirst({ where: eq(medewerkers.id, medewerkerId) });
  await tx.update(medewerkers).set({ actief: true, uitDienstOp: null }).where(and(eq(medewerkers.id, medewerkerId), ne(medewerkers.actief, true)));
  const hersteld: string[] = [];
  if (!m?.uitDienstOp) return { hersteld };
  const log = await tx.query.auditLog.findMany({ where: and(eq(auditLog.actie, UIT_DIENST_LOG), eq(auditLog.entiteit, "inzet")) });
  for (const regel of log) {
    const d = regel.details as { medewerkerId?: string; uitDienstOp?: string; vorige?: UitDienstAanpassing["vorige"]; naar?: UitDienstAanpassing["naar"] } | null;
    if (!d?.vorige || d.medewerkerId !== medewerkerId || d.uitDienstOp !== m.uitDienstOp || !regel.entiteitId || hersteld.includes(regel.entiteitId)) continue;
    const i = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, regel.entiteitId) });
    // Alleen terugzetten als de inzet nog staat zoals het uit dienst melden hem achterliet.
    if (!i || i.status !== d.naar?.status || (i.einddatum ?? null) !== (d.naar?.einddatum ?? null)) continue;
    await tx
      .update(inzetten)
      .set({ einddatum: d.vorige.einddatum, einddatumType: d.vorige.einddatumType as typeof i.einddatumType, status: d.vorige.status as typeof i.status, notities: d.vorige.notities })
      .where(eq(inzetten.id, i.id));
    await legLooptijdVast(tx, i.id, i, { bron: "Medewerker weer in dienst" });
    hersteld.push(i.id);
  }
  return { hersteld };
}

void isNull;
