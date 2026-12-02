import { and, desc, eq, gte, inArray, lte, or, TransactionRollbackError } from "drizzle-orm";
import { addDays, addMonths, parseISO } from "date-fns";
import { db as defaultDb, type Db } from "@/lib/db";
import { acties, contactpersonen, emailsIn, enqueteReacties, enquetes, instellingen, inzetten, klanten, type EmailIn } from "@/lib/db/schema";
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from "@/lib/settings-schema";
import { toIsoDate, todayIso } from "@/lib/format";
import { scoreKlant } from "@/lib/review/proposal";
import { heeftEindbesluit } from "@/lib/inzetten/fase";
import { formIdUitUrl, haalFormDefinitie, prefillUrl, type FormDefinitie } from "./forms";
import { STANDAARD_FORM_JAARLIJKS, STANDAARD_FORM_MEDEWERKER } from "./standaard-formulieren";
import { kiesOntvangerJaarlijks, kiesOntvangerMedewerker, planEnquetes, volledigeNaam, type Ontvanger, type PlanContact } from "./planning";
import { enqueteMail, isAutomatischAntwoord, kaalOnderwerp, projectleiderVraagMail, projectleiderVraagOnderwerp, type Dagdeel } from "./mail";
import { bouwReactie, isFlowMail, kiesEnquete, KLANT_DREMPEL, parseFlowMail, parseFormsExcel, zelfdePersoon, type Reactie } from "./reacties";
import type { EnqueteAntwoord } from "@/lib/llm/enquete-antwoord";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { NeonQueryResultHKT } from "drizzle-orm/neon-serverless";
import type * as dbSchema from "@/lib/db/schema";

/** De database of een lopende transactie daarop. */
export type Conn = PgDatabase<NeonQueryResultHKT, typeof dbSchema>;

export type EnqueteSoort = "medewerker" | "jaarlijks";

const OPEN_STATUSSEN = ["klaar", "verstuurd", "andere_persoon"] as const;

function nu(): string {
  return new Date().toISOString();
}

function metLog(logboek: Array<{ op: string; tekst: string }> | null | undefined, tekst: string): Array<{ op: string; tekst: string }> {
  return [...(logboek ?? []), { op: nu(), tekst }];
}

/** Instellingen uit een bepaalde database (de intake krijgt in tests een eigen database mee). */
export async function settingsUit(database: Db): Promise<Settings> {
  const row = await database.query.instellingen.findFirst({ where: eq(instellingen.key, "algemeen") });
  const parsed = row ? SettingsSchema.safeParse(row.value) : null;
  return parsed?.success ? parsed.data : DEFAULT_SETTINGS;
}

// ---------------------------------------------------------------------------
// Formulierdefinities (actueel uit Forms, gecachet in instellingen; anders de ingebouwde momentopname)
// ---------------------------------------------------------------------------

const cacheKey = (formId: string) => `tevredenheid:form:${formId}`;

export async function formDefinitie(
  soort: EnqueteSoort,
  settings: Pick<Settings, "tevredenheidFormMedewerker" | "tevredenheidFormJaarlijks">,
  opts: { database?: Db; vernieuw?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<FormDefinitie & { bron: "forms" | "cache" | "standaard" }> {
  const database = opts.database ?? defaultDb;
  const url = soort === "medewerker" ? settings.tevredenheidFormMedewerker : settings.tevredenheidFormJaarlijks;
  const standaard = soort === "medewerker" ? STANDAARD_FORM_MEDEWERKER : STANDAARD_FORM_JAARLIJKS;
  const formId = formIdUitUrl(url) ?? standaard.id;
  const rij = await database.query.instellingen.findFirst({ where: eq(instellingen.key, cacheKey(formId)) });
  const cache = (rij?.value as { def?: FormDefinitie } | undefined)?.def ?? null;
  if (cache && !opts.vernieuw) return { ...cache, url, bron: "cache" };
  try {
    const def = await haalFormDefinitie(url, opts.fetchImpl);
    const value = { def, opgehaaldOp: nu() };
    await database.insert(instellingen).values({ key: cacheKey(formId), value }).onConflictDoUpdate({ target: instellingen.key, set: { value } });
    return { ...def, bron: "forms" };
  } catch {
    if (cache) return { ...cache, url, bron: "cache" };
    if (formId === standaard.id) return { ...standaard, url, bron: "standaard" };
    return { id: formId, url, titel: "", prefillAan: false, vragen: [], bron: "standaard" };
  }
}

async function alleDefinities(settings: Settings, database: Db) {
  const [m, j] = await Promise.all([formDefinitie("medewerker", settings, { database }), formDefinitie("jaarlijks", settings, { database })]);
  return { medewerker: m, jaarlijks: j, lijst: [m, j] as FormDefinitie[], soortVan: (id: string): EnqueteSoort => (id === j.id ? "jaarlijks" : "medewerker") };
}

// ---------------------------------------------------------------------------
// Contactpersonen
// ---------------------------------------------------------------------------

/**
 * Zoekt een contactpersoon van de klant, of maakt hem aan. Het e-mailadres gaat vóór de naam: een opgegeven adres dat
 * bij geen contact hoort, wordt een nieuw contact (ook als de naam op een bestaand contact lijkt). Zonder e-mailadres
 * telt alleen een gelijke volledige naam. Van een bestaand contact wordt hooguit een lege rol aangevuld; e-mail en
 * rol van een ander worden nooit overgenomen.
 */
export async function vindOfMaakContact(
  klantId: string,
  persoon: { naam: string | null; email: string | null; functie: string | null },
  database: Conn = defaultDb,
): Promise<typeof contactpersonen.$inferSelect | null> {
  const naam = persoon.naam?.trim() || null;
  const email = persoon.email?.trim().toLowerCase() || null;
  if (!naam && !email) return null;
  const lijst = await database.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) });
  const hit = email ? lijst.find((c) => c.email?.trim().toLowerCase() === email) : lijst.find((c) => volledigeNaam(c.naam) === volledigeNaam(naam));
  if (hit) {
    const patch: Partial<typeof contactpersonen.$inferInsert> = {};
    if (persoon.functie && !hit.rol) patch.rol = persoon.functie;
    if (Object.keys(patch).length) {
      const [u] = await database.update(contactpersonen).set(patch).where(eq(contactpersonen.id, hit.id)).returning();
      return u;
    }
    return hit;
  }
  const [nieuw] = await database
    .insert(contactpersonen)
    .values({ klantId, naam: naam ?? email!.split("@")[0], email, rol: persoon.functie ?? "via klanttevredenheid" })
    .returning();
  return nieuw;
}

// ---------------------------------------------------------------------------
// Planning → uitnodigingen + acties
// ---------------------------------------------------------------------------

function contactVan(c: typeof contactpersonen.$inferSelect | null | undefined): PlanContact | null {
  return c ? { id: c.id, naam: c.naam, email: c.email, rol: c.rol, enqueteJaarlijks: c.enqueteJaarlijks } : null;
}

type InzetVoorOntvanger = typeof inzetten.$inferSelect & {
  contactpersoon: typeof contactpersonen.$inferSelect | null;
  enqueteContactpersoon: typeof contactpersonen.$inferSelect | null;
};

/** Wie krijgt de uitnodiging, volgens de huidige gegevens (projectleider van de inzet, vinkje bij de klant, ...)? */
function kiesOntvanger(soort: EnqueteSoort, inzet: InzetVoorOntvanger | null | undefined, klantContacten: Array<typeof contactpersonen.$inferSelect>): Ontvanger | null {
  const contacten = klantContacten.map((c) => contactVan(c)!);
  if (soort === "jaarlijks") return kiesOntvangerJaarlijks(contacten);
  if (!inzet) return null;
  return kiesOntvangerMedewerker({ enqueteContact: contactVan(inzet.enqueteContactpersoon), inzetContact: contactVan(inzet.contactpersoon), leidinggevende: inzet.leidinggevende, klantContacten: contacten });
}

/** De regel over de ontvanger in de omschrijving van de actie. */
function ontvangerRegel(soort: EnqueteSoort, ontvanger: Ontvanger | null): string {
  if (ontvanger) return `Ontvanger: ${ontvanger.naam ?? ontvanger.email} (${ontvanger.bron}).`;
  return soort === "medewerker"
    ? "Nog geen projectleider bekend: kies hem bij de inzet (Projectleider voor tevredenheidsformulier) of vul de ontvanger in bij het concept."
    : "Nog geen contact voor het jaarlijkse formulier: vink bij de klant aan wie hem krijgt, of vul de ontvanger in bij het concept.";
}

const ONTVANGER_REGEL = /^(Ontvanger: .*|Nog geen projectleider bekend: .*|Nog geen contact voor het jaarlijkse formulier: .*)$/m;

function vervangOntvangerRegel(omschrijving: string | null, regel: string): string {
  const s = omschrijving ?? "";
  return ONTVANGER_REGEL.test(s) ? s.replace(ONTVANGER_REGEL, regel) : `${s}\n${regel}`.trim();
}

/** Actuele ontvanger van een nog niet verstuurde uitnodiging (null als die nu niet automatisch te bepalen is). */
async function actueleOntvanger(e: { soort: EnqueteSoort; inzetId: string | null; klantId: string | null }, database: Conn): Promise<Ontvanger | null> {
  const inzet = e.inzetId
    ? await database.query.inzetten.findFirst({ where: eq(inzetten.id, e.inzetId), with: { contactpersoon: true, enqueteContactpersoon: true } })
    : null;
  const klantId = inzet?.klantId ?? e.klantId;
  const contacten = klantId ? await database.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) }) : [];
  return kiesOntvanger(e.soort, inzet, contacten);
}

export interface SyncResultaat {
  aangemaakt: number;
  geenOntvanger: number;
  medewerkerGevraagd: number;
  verstuurd: number;
  geenReactie: number;
  overgeslagen: number;
}

const DAG = 86_400_000;

/**
 * Dagelijks: maakt uitnodigingen (enquête + actie met vervaldatum = ronde) voor wie aan de beurt is, kiest de
 * ontvanger, vraagt (optioneel) de medewerker naar de projectleider en houdt de status bij (verstuurd, geen reactie
 * na een herinnering, overgeslagen als de inzet stopt of de actie zonder reactie is afgesloten).
 */
export async function syncEnquetes(
  settings: Settings,
  opts: {
    today?: string;
    database?: Db;
    /** Interne mail vanuit de gedeelde mailbox (alleen gebruikt als tevredenheidMedewerkerVragen aan staat). */
    stuurIntern?: (aan: string, onderwerp: string, body: string) => Promise<void>;
  } = {},
): Promise<SyncResultaat> {
  const database = opts.database ?? defaultDb;
  const today = opts.today ?? todayIso();
  const res: SyncResultaat = { aangemaakt: 0, geenOntvanger: 0, medewerkerGevraagd: 0, verstuurd: 0, geenReactie: 0, overgeslagen: 0 };

  // 1. Status bijwerken vanuit de acties (ook als de mail via Outlook of "markeer verstuurd" ging).
  const lopend = await database.query.enquetes.findMany({
    where: inArray(enquetes.status, [...OPEN_STATUSSEN]),
    with: { actie: true, inzet: { columns: { status: true } } },
  });
  for (const e of lopend) {
    if (e.inzet && heeftEindbesluit(e.inzet.status) && e.status !== "verstuurd") {
      await database.update(enquetes).set({ status: "overgeslagen", logboek: metLog(e.logboek, "Inzet beëindigd vóór het versturen") }).where(eq(enquetes.id, e.id));
      res.overgeslagen++;
      continue;
    }
    if (!e.actie) continue;
    // Actie zonder reactie afgerond of genegeerd (bv. op de Acties-pagina): de uitnodiging staat niet meer open.
    if (e.actie.status === "afgerond" || e.actie.status === "genegeerd") {
      await database.update(enquetes).set({ status: "overgeslagen", logboek: metLog(e.logboek, `Actie ${e.actie.status === "afgerond" ? "afgerond" : "genegeerd"} zonder reactie`) }).where(eq(enquetes.id, e.id));
      res.overgeslagen++;
      continue;
    }
    // Klaargezet en daarna buiten de app om verstuurd (actie op verstuurd gezet). Na een doorverwijzing niet: dan is
    // de eerstvolgende mail een gewone uitnodiging aan de nieuwe persoon.
    if (e.status === "klaar" && e.actie.status === "verstuurd") {
      await database
        .update(enquetes)
        .set({ status: "verstuurd", verstuurdOp: e.verstuurdOp ?? e.actie.updatedAt, logboek: metLog(e.logboek, "Verstuurd (actie op verstuurd gezet)") })
        .where(eq(enquetes.id, e.id));
      res.verstuurd++;
      continue;
    }
    // Na een herinnering aan de huidige ontvanger en nog een opvolgtermijn zonder reactie: geen reactie.
    if (e.status === "verstuurd" && e.actie.status === "verstuurd" && e.actie.herinneringen >= 1 && e.actie.opvolgenOp && e.actie.opvolgenOp < today) {
      await database.update(enquetes).set({ status: "geen_reactie", logboek: metLog(e.logboek, "Geen reactie na herinnering") }).where(eq(enquetes.id, e.id));
      await database.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, e.actie.id));
      res.geenReactie++;
    }
  }

  if (!settings.tevredenheidActief) return res;

  // 2. Nieuwe uitnodigingen.
  const rows = await database.query.inzetten.findMany({
    with: { medewerker: true, klant: { with: { contactpersonen: true } }, project: true, contactpersoon: true, enqueteContactpersoon: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const voorstellen = planEnquetes(
    rows.map((i) => ({
      id: i.id,
      medewerkerId: i.medewerkerId,
      medewerkerNaam: i.medewerker.naam,
      klantId: i.klantId,
      klantNaam: i.klant?.naam ?? null,
      projectNaam: i.project?.naam ?? null,
      status: i.status,
      startdatum: i.startdatum,
      startdatumVoorlopig: i.startdatumVoorlopig,
      einddatum: i.einddatum,
      einddatumType: i.einddatumType,
      actiehouderUserId: i.actiehouderUserId,
    })),
    { today, jaarlijksDatum: settings.tevredenheidJaarlijksDatum, inhaalDagen: settings.tevredenheidInhaalDagen },
  );
  if (!voorstellen.length) return res;
  const bestaand = new Set(
    (await database.query.enquetes.findMany({ where: inArray(enquetes.dedupeKey, voorstellen.map((v) => v.dedupeKey)), columns: { dedupeKey: true } })).map((e) => e.dedupeKey),
  );
  // Medewerkeruitnodigingen per inzet, ook met een sleutel in de oude vorm (medewerker:{inzet}:{datum}).
  const inzetIds = [...new Set(voorstellen.map((v) => v.inzetId).filter((x): x is string => Boolean(x)))];
  const perInzet = new Map<string, Array<typeof enquetes.$inferSelect & { actie: typeof acties.$inferSelect | null }>>();
  if (inzetIds.length) {
    for (const e of await database.query.enquetes.findMany({ where: and(eq(enquetes.soort, "medewerker"), inArray(enquetes.inzetId, inzetIds)), with: { actie: true } })) {
      perInzet.set(e.inzetId!, [...(perInzet.get(e.inzetId!) ?? []), e]);
    }
  }

  for (const v of voorstellen) {
    if (v.soort === "medewerker" && v.inzetId) {
      // Dezelfde ronde bestaat al (zelfde sleutel, of een uitnodiging binnen 60 dagen, bv. na een gecorrigeerde
      // startdatum). Staat hij nog op "klaar", dan schuiven ronde en vervaldatum mee.
      const zelfde = (perInzet.get(v.inzetId) ?? []).filter((e) => e.dedupeKey === v.dedupeKey || Math.abs(Date.parse(e.ronde) - Date.parse(v.ronde)) <= 60 * DAG);
      if (zelfde.length) {
        for (const e of zelfde) {
          if (e.status !== "klaar" || e.ronde === v.ronde) continue;
          await database.update(enquetes).set({ ronde: v.ronde, logboek: metLog(e.logboek, `Ronde verschoven naar ${v.ronde} (startdatum gewijzigd)`) }).where(eq(enquetes.id, e.id));
          if (e.actie && ["open", "conceptmail_klaar"].includes(e.actie.status)) await database.update(acties).set({ vervaldatum: v.ronde }).where(eq(acties.id, e.actie.id));
        }
        continue;
      }
    }
    if (bestaand.has(v.dedupeKey)) continue;
    const inzet = v.inzetId ? byId.get(v.inzetId) : undefined;
    // Kort geleden al een ingevuld formulier over deze inzet (bv. handmatig verstuurd)? Dan deze ronde overslaan.
    if (inzet) {
      const recent = await database.query.enqueteReacties.findFirst({
        where: and(eq(enqueteReacties.inzetId, inzet.id), gte(enqueteReacties.ingediendOp, addDays(parseISO(v.ronde), -180))),
        columns: { id: true },
      });
      if (recent) continue;
    }
    const klantContacten = rows.find((r) => r.klant?.id === v.klantId)?.klant?.contactpersonen ?? [];
    const ontvanger = kiesOntvanger(v.soort, inzet, klantContacten);
    const actieKey = `tevredenheid:${v.dedupeKey}`;
    // Actie en uitnodiging samen; bestaat de actie al (zelfde sleutel), dan wordt de uitnodiging daaraan gekoppeld.
    let enquete: typeof enquetes.$inferSelect | null = null;
    try {
      enquete = await database.transaction(async (tx) => {
        let [actie] = await tx
          .insert(acties)
          .values({
            soort: v.soort === "medewerker" ? "tevredenheid_medewerker" : "tevredenheid_jaarlijks",
            titel: v.titel,
            omschrijving: `${v.omschrijving}\n${ontvangerRegel(v.soort, ontvanger)}`,
            vervaldatum: v.ronde,
            dedupeKey: actieKey,
            inzetId: v.inzetId,
            klantId: v.klantId,
            medewerkerId: v.medewerkerId,
            toegewezenUserId: v.toegewezenUserId,
          })
          .onConflictDoNothing({ target: acties.dedupeKey })
          .returning();
        if (!actie) {
          const bestaandeActie = await tx.query.acties.findFirst({ where: eq(acties.dedupeKey, actieKey) });
          const alGekoppeld = bestaandeActie ? await tx.query.enquetes.findFirst({ where: eq(enquetes.actieId, bestaandeActie.id), columns: { id: true } }) : null;
          if (bestaandeActie && !alGekoppeld) actie = bestaandeActie;
        }
        const [nieuw] = await tx
          .insert(enquetes)
          .values({
            soort: v.soort,
            dedupeKey: v.dedupeKey,
            ronde: v.ronde,
            inzetId: v.inzetId,
            klantId: v.klantId,
            medewerkerId: v.medewerkerId,
            actieId: actie?.id ?? null,
            contactpersoonId: ontvanger?.contactpersoonId ?? null,
            ontvangerNaam: ontvanger?.naam ?? null,
            ontvangerEmail: ontvanger?.email ?? null,
            logboek: [{ op: nu(), tekst: ontvanger ? `Uitnodiging klaargezet voor ${ontvanger.naam ?? ontvanger.email}` : "Uitnodiging klaargezet; ontvanger nog onbekend" }],
          })
          .onConflictDoNothing({ target: enquetes.dedupeKey })
          .returning();
        // Bestond de uitnodiging toch al (gelijktijdige run): ook de actie niet aanmaken.
        if (!nieuw) tx.rollback();
        return nieuw;
      });
    } catch (err) {
      if (err instanceof TransactionRollbackError) continue;
      throw err;
    }
    if (!enquete) continue;
    res.aangemaakt++;
    if (!ontvanger) res.geenOntvanger++;

    if (!ontvanger && v.soort === "medewerker" && inzet && settings.tevredenheidMedewerkerVragen && inzet.medewerker.email && opts.stuurIntern) {
      const mail = projectleiderVraagMail({ medewerkerNaam: inzet.medewerker.naam, klantNaam: inzet.klant?.naam ?? null, projectNaam: inzet.project?.naam ?? null, ronde: v.ronde });
      try {
        await opts.stuurIntern(inzet.medewerker.email, mail.onderwerp, mail.body);
        await database
          .update(enquetes)
          .set({ medewerkerGevraagdOp: new Date(), logboek: metLog(enquete.logboek, `${inzet.medewerker.naam} gevraagd wie de projectleider is`) })
          .where(eq(enquetes.id, enquete.id));
        res.medewerkerGevraagd++;
      } catch (err) {
        console.error("Vraag aan medewerker niet verstuurd", err);
      }
    }
  }
  return res;
}

// ---------------------------------------------------------------------------
// Status van de actie volgen
// ---------------------------------------------------------------------------

/**
 * Houdt de uitnodiging in de pas met de actie als de gebruiker die op de Acties-pagina afrondt, negeert of heropent.
 * Afgerond/genegeerd: overgeslagen (tenzij al ingevuld). Heropend: weer klaar, of verstuurd als hij al verstuurd was.
 */
export async function volgActieStatus(actieId: string, status: string, database: Db = defaultDb): Promise<void> {
  const e = await database.query.enquetes.findFirst({ where: eq(enquetes.actieId, actieId) });
  if (!e || e.status === "ingevuld") return;
  if ((status === "afgerond" || status === "genegeerd") && (OPEN_STATUSSEN as readonly string[]).includes(e.status)) {
    await database
      .update(enquetes)
      .set({ status: "overgeslagen", logboek: metLog(e.logboek, `Actie ${status === "afgerond" ? "afgerond" : "genegeerd"} op de Acties-pagina; uitnodiging overgeslagen`) })
      .where(eq(enquetes.id, e.id));
  } else if (status === "open" && (e.status === "overgeslagen" || e.status === "geen_reactie")) {
    await database
      .update(enquetes)
      .set({ status: e.verstuurdOp ? "verstuurd" : "klaar", logboek: metLog(e.logboek, "Actie heropend; uitnodiging staat weer open") })
      .where(eq(enquetes.id, e.id));
  }
}

/** "Terugzetten" van een overgeslagen uitnodiging (pagina Klanttevredenheid): weer open, de actie weer op open. */
export async function zetUitnodigingTerug(enqueteId: string, database: Db = defaultDb): Promise<void> {
  const e = await database.query.enquetes.findFirst({ where: eq(enquetes.id, enqueteId) });
  if (!e || e.status !== "overgeslagen") return;
  await database.transaction(async (tx) => {
    await tx
      .update(enquetes)
      .set({ status: e.verstuurdOp ? "verstuurd" : "klaar", logboek: metLog(e.logboek, "Teruggezet (was overgeslagen)") })
      .where(eq(enquetes.id, e.id));
    if (e.actieId) await tx.update(acties).set({ status: "open", afgerondOp: null }).where(eq(acties.id, e.actieId));
  });
}

// ---------------------------------------------------------------------------
// Conceptmail en versturen
// ---------------------------------------------------------------------------

export async function enqueteVanActie(actieId: string, database: Db = defaultDb) {
  return database.query.enquetes.findFirst({
    where: eq(enquetes.actieId, actieId),
    with: { inzet: { with: { medewerker: true, project: true, klant: true } }, klant: true, contactpersoon: true, actie: true },
  });
}

/**
 * Het concept voor een tevredenheidsactie: vaste tekst met de vooraf ingevulde formulierlink. Is de uitnodiging nog
 * niet verstuurd, dan wordt de ontvanger opnieuw bepaald (een intussen gekozen projectleider of aangevinkt contact).
 */
export async function maakEnqueteConcept(
  actieId: string,
  input: { settings: Settings; dagdeel: Dagdeel; herinnering: boolean; database?: Db },
): Promise<{ aan: string; onderwerp: string; body: string; prefillAan: boolean }> {
  const database = input.database ?? defaultDb;
  const gevonden = await enqueteVanActie(actieId, database);
  if (!gevonden) throw new Error("Bij deze actie hoort geen tevredenheidsuitnodiging");
  let e = gevonden;
  if (e.status === "klaar") {
    const ontvanger = await actueleOntvanger(e, database);
    if (ontvanger && ontvanger.email.toLowerCase() !== e.ontvangerEmail?.toLowerCase()) {
      const patch = { contactpersoonId: ontvanger.contactpersoonId, ontvangerNaam: ontvanger.naam, ontvangerEmail: ontvanger.email };
      await database
        .update(enquetes)
        .set({ ...patch, logboek: metLog(e.logboek, `Ontvanger bijgewerkt: ${ontvanger.naam ?? ontvanger.email} (${ontvanger.bron})`) })
        .where(eq(enquetes.id, e.id));
      if (e.actie) await database.update(acties).set({ omschrijving: vervangOntvangerRegel(e.actie.omschrijving, ontvangerRegel(e.soort, ontvanger)) }).where(eq(acties.id, e.actie.id));
      e = { ...e, ...patch };
    }
  }
  const def = await formDefinitie(e.soort, input.settings, { database });
  const klantNaam = e.inzet?.klant?.naam ?? e.klant?.naam ?? null;
  const link = prefillUrl(def, { organisatie: klantNaam, medewerker: e.inzet?.medewerker.naam ?? null, project: e.inzet?.project?.naam ?? null });
  const eersteRonde = e.inzet?.startdatum ? e.ronde === toIsoDate(addMonths(parseISO(e.inzet.startdatum), 1)) : true;
  const mail = enqueteMail({
    soort: e.soort,
    ontvangerNaam: e.ontvangerNaam,
    medewerkerNaam: e.inzet?.medewerker.naam ?? null,
    klantNaam,
    projectNaam: e.inzet?.project?.naam ?? null,
    startdatum: e.inzet?.startdatum ?? null,
    eersteRonde,
    jaar: Number(e.ronde.slice(0, 4)),
    link,
    dagdeel: input.dagdeel,
    // Na een doorverwijzing krijgt de nieuwe persoon een gewone uitnodiging, geen herinnering.
    herinnering: input.herinnering && e.status === "verstuurd",
  });
  await database.update(enquetes).set({ onderwerp: mail.onderwerp }).where(eq(enquetes.id, e.id));
  return { aan: e.ontvangerEmail ?? "", onderwerp: mail.onderwerp, body: mail.body, prefillAan: def.prefillAan };
}

/** Na het versturen (of klaarzetten in Outlook): onderwerp en ontvanger vastleggen zodat antwoorden herkend worden. */
export async function enqueteNaVersturen(
  actieId: string,
  mail: { aan: string[]; onderwerp: string; verstuurd: boolean; internDomein?: string | null },
  database: Db = defaultDb,
): Promise<void> {
  const e = await enqueteVanActie(actieId, database);
  // Al ingevuld (bv. actie heropend en toch nog gemaild): de uitnodiging blijft ingevuld.
  if (!e || e.status === "ingevuld") return;
  const email = mail.aan[0]?.trim().toLowerCase() ?? null;
  const klantId = e.inzet?.klantId ?? e.klantId;
  const klantContacten = klantId ? await database.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) }) : [];
  let contact = email ? (klantContacten.find((c) => c.email?.trim().toLowerCase() === email) ?? null) : null;
  // Echt verstuurd naar een nieuw adres: onthouden als contact van de klant (niet voor een eigen collega).
  const intern = Boolean(mail.internDomein && domein(email) === mail.internDomein.trim().toLowerCase());
  if (!contact && email && klantId && mail.verstuurd && !intern) {
    const genoemd = e.contactpersoonId ? klantContacten.find((c) => c.id === e.contactpersoonId) : null;
    if (genoemd && !genoemd.email) {
      // Doorverwezen persoon zonder bekend adres: de gebruiker heeft het adres nu ingevuld.
      [contact] = await database.update(contactpersonen).set({ email }).where(eq(contactpersonen.id, genoemd.id)).returning();
    } else {
      const naam = email === e.ontvangerEmail?.trim().toLowerCase() ? e.ontvangerNaam : null;
      contact = await vindOfMaakContact(klantId, { naam, email, functie: null }, database);
    }
  }
  // Alleen een tweede mail aan dezelfde (huidige) ontvanger is een herinnering.
  const herinnering = e.status === "verstuurd" && Boolean(email) && email === e.ontvangerEmail?.trim().toLowerCase();
  await database
    .update(enquetes)
    .set({
      onderwerp: mail.onderwerp,
      ontvangerEmail: email ?? e.ontvangerEmail,
      ontvangerNaam: contact?.naam ?? (email && email !== e.ontvangerEmail?.toLowerCase() ? null : e.ontvangerNaam),
      contactpersoonId: contact?.id ?? (email && email !== e.ontvangerEmail?.toLowerCase() ? null : e.contactpersoonId),
      ...(mail.verstuurd ? { status: "verstuurd" as const, verstuurdOp: herinnering ? e.verstuurdOp : new Date() } : {}),
      logboek: metLog(e.logboek, mail.verstuurd ? `${herinnering ? "Herinnering" : "Uitnodiging"} verstuurd aan ${mail.aan.join(", ")}` : `Concept in Outlook gezet voor ${mail.aan.join(", ")}`),
    })
    .where(eq(enquetes.id, e.id));
  // Een eerste mail aan deze ontvanger (ook na een doorverwijzing) telt niet als herinnering.
  if (mail.verstuurd && !herinnering) await database.update(acties).set({ herinneringen: 0 }).where(eq(acties.id, actieId));
  // De ontvanger wordt (pas bij echt versturen) de projectleider van de inzet, of bij het jaarlijkse formulier het
  // vaste contact als de klant er nog geen heeft.
  if (contact && mail.verstuurd && e.soort === "medewerker" && e.inzetId) {
    await database.update(inzetten).set({ enqueteContactpersoonId: contact.id }).where(eq(inzetten.id, e.inzetId));
  }
  if (contact && mail.verstuurd && e.soort === "jaarlijks" && !klantContacten.some((c) => c.enqueteJaarlijks)) {
    await database.update(contactpersonen).set({ enqueteJaarlijks: true }).where(eq(contactpersonen.id, contact.id));
  }
}

// ---------------------------------------------------------------------------
// Reacties
// ---------------------------------------------------------------------------

export interface VerwerkResultaat {
  reactieId: string | null;
  dubbel: boolean;
  enqueteId: string | null;
  andereInvuller: boolean;
  klantId?: string | null;
  medewerkerId?: string | null;
}

/**
 * Slaat een reactie op en koppelt hem aan de uitnodiging, medewerker, klant en inzet; alles in één transactie, zodat
 * een fout halverwege geen half verwerkte reactie achterlaat. Komt een reactie opnieuw binnen die al bestaat maar nog
 * niet gekoppeld is, dan wordt alsnog gekoppeld.
 */
export async function verwerkReactie(
  reactie: Reactie,
  soort: EnqueteSoort,
  bron: "flow" | "excel",
  opts: { database?: Db; emailInId?: string | null } = {},
): Promise<VerwerkResultaat> {
  return (opts.database ?? defaultDb).transaction((tx) => verwerkReactieIn(tx, reactie, soort, bron, opts.emailInId ?? null));
}

async function verwerkReactieIn(database: Conn, reactie: Reactie, soort: EnqueteSoort, bron: "flow" | "excel", emailInId: string | null): Promise<VerwerkResultaat> {
  // Dezelfde reactie via een andere weg (Excel-export naast de flow, met een ander ID): zelfde formulier, zelfde
  // indientijd (binnen een minuut) en dezelfde naam.
  if (reactie.ingediendOp && reactie.naam) {
    const t = reactie.ingediendOp.getTime();
    const rond = await database.query.enqueteReacties.findMany({
      where: and(eq(enqueteReacties.formId, reactie.formId), gte(enqueteReacties.ingediendOp, new Date(t - 59_999)), lte(enqueteReacties.ingediendOp, new Date(t + 59_999))),
    });
    const zelfde = rond.find((r) => r.externId !== reactie.externId && r.naam && volledigeNaam(r.naam) === volledigeNaam(reactie.naam));
    if (zelfde) {
      if (zelfde.enqueteId) return { reactieId: zelfde.id, dubbel: true, enqueteId: null, andereInvuller: false };
      reactie = { ...reactie, externId: zelfde.externId };
    }
  }
  const [nieuw] = await database
    .insert(enqueteReacties)
    .values({
      soort,
      formId: reactie.formId,
      externId: reactie.externId,
      ingediendOp: reactie.ingediendOp,
      naam: reactie.naam,
      functie: reactie.functie,
      organisatie: reactie.organisatie,
      medewerkerTekst: reactie.medewerkerTekst,
      projectTekst: reactie.projectTekst,
      antwoorden: reactie.antwoorden,
      gemiddelde: reactie.gemiddelde !== null ? reactie.gemiddelde.toFixed(2) : null,
      nps: reactie.nps,
      bron,
      emailInId,
    })
    .onConflictDoNothing()
    .returning();
  const bestaand = nieuw
    ? null
    : await database.query.enqueteReacties.findFirst({ where: and(eq(enqueteReacties.formId, reactie.formId), eq(enqueteReacties.externId, reactie.externId)) });
  // Al ingelezen en gekoppeld: dubbel. Al ingelezen maar los: hieronder alsnog proberen te koppelen.
  if (!nieuw && (!bestaand || bestaand.enqueteId)) return { reactieId: bestaand?.id ?? null, dubbel: true, enqueteId: null, andereInvuller: false };
  const rij = (nieuw ?? bestaand)!;

  // Alleen kandidaten die ertoe doen: open uitnodigingen en ingevulde van de laatste 400 dagen.
  const grens = toIsoDate(addDays(new Date(), -400));
  const [kandidaten, alleMedewerkers, alleKlanten] = await Promise.all([
    database.query.enquetes.findMany({
      where: and(eq(enquetes.soort, soort), or(inArray(enquetes.status, [...OPEN_STATUSSEN]), and(eq(enquetes.status, "ingevuld"), gte(enquetes.ronde, grens)))),
      with: { medewerker: true, klant: true, inzet: { with: { project: true, klant: true } } },
      orderBy: [desc(enquetes.ronde)],
    }),
    database.query.medewerkers.findMany({ columns: { id: true, naam: true } }),
    database.query.klanten.findMany({ columns: { id: true, naam: true, aliassen: true } }),
  ]);
  const gekozen = kiesEnquete(
    reactie,
    soort,
    kandidaten.map((k) => ({
      id: k.id,
      soort: k.soort,
      status: k.status,
      medewerkerNaam: k.medewerker?.naam ?? null,
      klant: k.klant ?? k.inzet?.klant ?? null,
      projectNaam: k.inzet?.project?.naam ?? null,
      verstuurdOp: k.verstuurdOp,
      ronde: k.ronde,
      inzetId: k.inzetId,
    })),
    { medewerkers: alleMedewerkers.map((m) => m.naam), klanten: alleKlanten },
  );
  const enquete = gekozen ? kandidaten.find((k) => k.id === gekozen.id)! : null;

  let klantId = enquete?.klantId ?? enquete?.inzet?.klantId ?? null;
  let inzetId = enquete?.inzetId ?? null;
  let medewerkerId = enquete?.medewerkerId ?? null;
  if (!enquete) {
    // Geen uitnodiging (bv. oude reacties uit de Excel-export): zo goed mogelijk aan medewerker/klant/inzet koppelen.
    if (reactie.organisatie) {
      // Alleen een duidelijke klant (score ≥ 4, en niet gelijk met een andere klant).
      const scores = alleKlanten.map((k) => ({ k, s: scoreKlant(reactie.organisatie, k) })).sort((a, b) => b.s - a.s);
      if (scores[0] && scores[0].s >= KLANT_DREMPEL && !(scores[1] && scores[1].s === scores[0].s)) klantId = scores[0].k.id;
    }
    if (soort === "medewerker" && reactie.medewerkerTekst) {
      const treffers = alleMedewerkers.filter((m) => zelfdePersoon(reactie.medewerkerTekst, m.naam));
      if (treffers.length === 1) medewerkerId = treffers[0].id;
      if (medewerkerId) {
        const zijnInzetten = await database.query.inzetten.findMany({ where: eq(inzetten.medewerkerId, medewerkerId), orderBy: [desc(inzetten.startdatum)] });
        const datum = reactie.ingediendOp ? toIsoDate(reactie.ingediendOp) : todayIso();
        const passend = zijnInzetten.filter((i) => (!klantId || i.klantId === klantId) && (!i.startdatum || i.startdatum <= datum));
        inzetId = passend[0]?.id ?? null;
        klantId ??= passend[0]?.klantId ?? null;
      }
    }
  }

  const andereInvuller = enquete ? await markeerIngevuld(database, enquete, reactie) : false;

  // Leren wie de juiste persoon is: de invuller wordt (of blijft) contactpersoon; met e-mailadres ook de vaste ontvanger.
  // Alleen bij een gekoppelde uitnodiging: uit losse (oude) reacties wordt niets geleerd.
  if (enquete && klantId && reactie.naam) {
    const zelfde = enquete.ontvangerNaam && zelfdePersoon(reactie.naam, enquete.ontvangerNaam);
    const contact = await vindOfMaakContact(klantId, { naam: reactie.naam, email: zelfde ? enquete.ontvangerEmail ?? null : null, functie: reactie.functie }, database);
    if (contact?.email) {
      if (soort === "medewerker" && inzetId) await database.update(inzetten).set({ enqueteContactpersoonId: contact.id }).where(eq(inzetten.id, inzetId));
      if (soort === "jaarlijks" && !contact.enqueteJaarlijks) {
        await database.update(contactpersonen).set({ enqueteJaarlijks: false }).where(and(eq(contactpersonen.klantId, klantId), eq(contactpersonen.enqueteJaarlijks, true)));
        await database.update(contactpersonen).set({ enqueteJaarlijks: true }).where(eq(contactpersonen.id, contact.id));
      }
    }
  }

  await database.update(enqueteReacties).set({ enqueteId: enquete?.id ?? null, klantId, inzetId, medewerkerId }).where(eq(enqueteReacties.id, rij.id));
  // Opnieuw binnengekomen en nog steeds niet te koppelen: verder niets nieuws.
  return { reactieId: rij.id, dubbel: !nieuw && !enquete, enqueteId: enquete?.id ?? null, andereInvuller, klantId, medewerkerId };
}

/**
 * Zet een uitnodiging op ingevuld door deze reactie en rondt de actie af. Was hij al ingevuld (tweede reactie, bv.
 * twee collega's), dan alleen een regel in het logboek; de eerste invuller blijft staan. Geeft terug of iemand anders
 * dan de aangeschrevene invulde.
 */
async function markeerIngevuld(
  database: Conn,
  enquete: typeof enquetes.$inferSelect,
  reactie: Pick<Reactie, "naam" | "functie" | "ingediendOp">,
  extra = "",
): Promise<boolean> {
  const wie = [reactie.naam, reactie.functie].filter(Boolean).join(", ") || "onbekend";
  if (enquete.status === "ingevuld") {
    await database
      .update(enquetes)
      .set({ logboek: metLog(enquete.logboek, `Nog een reactie, van ${wie}${extra}`) })
      .where(eq(enquetes.id, enquete.id));
    return false;
  }
  const andereInvuller = Boolean(reactie.naam && enquete.ontvangerNaam && !zelfdePersoon(reactie.naam, enquete.ontvangerNaam));
  await database
    .update(enquetes)
    .set({
      status: "ingevuld",
      ingevuldDoorNaam: reactie.naam,
      ingevuldDoorFunctie: reactie.functie,
      ingevuldOp: reactie.ingediendOp ?? new Date(),
      logboek: metLog(enquete.logboek, `${andereInvuller ? `Ingevuld door ${wie} (aangeschreven: ${enquete.ontvangerNaam})` : `Ingevuld door ${wie}`}${extra}`),
    })
    .where(eq(enquetes.id, enquete.id));
  if (enquete.actieId) await database.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, enquete.actieId));
  return andereInvuller;
}

/**
 * Handmatig koppelen van een losse reactie (die niet automatisch te koppelen was) aan een openstaande uitnodiging van
 * dezelfde soort: de uitnodiging wordt ingevuld en de actie afgerond, zoals bij automatisch koppelen.
 */
export async function koppelReactie(reactieId: string, enqueteId: string, database: Db = defaultDb): Promise<void> {
  await database.transaction(async (tx) => {
    const r = await tx.query.enqueteReacties.findFirst({ where: eq(enqueteReacties.id, reactieId) });
    if (!r) throw new Error("Reactie niet gevonden");
    if (r.enqueteId) throw new Error("Deze reactie hoort al bij een uitnodiging");
    const e = await tx.query.enquetes.findFirst({ where: eq(enquetes.id, enqueteId), with: { inzet: { columns: { klantId: true } } } });
    if (!e) throw new Error("Uitnodiging niet gevonden");
    if (e.soort !== r.soort) throw new Error("Deze uitnodiging is voor een ander formulier");
    if (!(OPEN_STATUSSEN as readonly string[]).includes(e.status)) throw new Error("Deze uitnodiging staat niet meer open");
    await markeerIngevuld(tx, e, r, " (handmatig gekoppeld)");
    await tx
      .update(enqueteReacties)
      .set({ enqueteId: e.id, klantId: e.inzet?.klantId ?? e.klantId, inzetId: e.inzetId, medewerkerId: e.medewerkerId ?? r.medewerkerId })
      .where(eq(enqueteReacties.id, r.id));
  });
}

/** Excel-export uit Forms inlezen (oude reacties of als terugval voor de flow). */
export async function importeerExcel(buf: ArrayBuffer | Buffer, settings: Settings, database: Db = defaultDb) {
  const defs = await alleDefinities(settings, database);
  const { def, reacties } = parseFormsExcel(buf, defs.lijst);
  const soort = defs.soortVan(def.id);
  let nieuw = 0;
  let gekoppeld = 0;
  let nietGekoppeld = 0;
  for (const r of reacties) {
    const uit = await verwerkReactie(bouwReactie(def, r), soort, "excel", { database });
    if (!uit.dubbel) {
      nieuw++;
      // Niet aan een medewerker (medewerkerformulier) of klant te koppelen: telt niet mee in de overzichten.
      if (!uit.klantId || (soort === "medewerker" && !uit.medewerkerId)) nietGekoppeld++;
    }
    if (uit.enqueteId) gekoppeld++;
  }
  return { soort, totaal: reacties.length, nieuw, gekoppeld, nietGekoppeld };
}

// ---------------------------------------------------------------------------
// Inkomende mail: formulierreactie (flow) of antwoord op een uitnodiging
// ---------------------------------------------------------------------------

function domein(email: string | null | undefined): string | null {
  return email?.trim().toLowerCase().split("@")[1] || null;
}

/** Publieke maildiensten: daar zegt het domein niets over de klant (alleen een exact adres telt). */
const PUBLIEKE_DOMEINEN = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.nl",
  "outlook.com",
  "outlook.nl",
  "live.com",
  "live.nl",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "ziggo.nl",
  "kpnmail.nl",
  "kpnplanet.nl",
  "planet.nl",
  "xs4all.nl",
  "home.nl",
  "telfort.nl",
  "proton.me",
  "protonmail.com",
]);

/**
 * Handelt een mail in de gedeelde mailbox af als die bij de klanttevredenheid hoort. Geeft true terug als dat zo is
 * (dan slaat de intake de contractverwerking over).
 *
 * - Formulierreactie van de Power Automate-flow: alleen van een intern adres (de flow mailt vanuit een eigen account).
 * - Antwoord op een uitnodiging: hetzelfde kale onderwerp én een afzender die bij die uitnodiging past (de
 *   aangeschrevene, hetzelfde domein, of het domein van een contactpersoon van die klant). Interne afzenders tellen
 *   nooit als klant.
 * - Antwoord op "Wie is je projectleider bij …?": alleen van de medewerker van díe uitnodiging, en alleen als het
 *   interne domein bekend is.
 */
export async function verwerkEnqueteMail(
  email: EmailIn,
  opts: {
    database?: Db;
    settings: Settings;
    classificeer: (mail: { onderwerp: string | null; van: string | null; tekst: string }) => Promise<EnqueteAntwoord>;
    /** Domein van de eigen organisatie (bv. ci-engineers.com); onbekend = niemand geldt als intern. */
    internDomein?: string | null;
  },
): Promise<boolean> {
  const database = opts.database ?? defaultDb;
  const internDomein = opts.internDomein?.trim().toLowerCase() || null;
  const van = email.vanEmail?.trim().toLowerCase() || null;
  const isIntern = Boolean(internDomein && van && domein(van) === internDomein);
  const afzender = email.vanNaam?.trim() || van || "onbekende afzender";

  if (isFlowMail(email.onderwerp)) {
    if (!isIntern) {
      // Iedereen kan een mail met dit onderwerp sturen; alleen de flow (intern account) mag reacties aanleveren.
      await database
        .update(emailsIn)
        .set({
          classificatie: "klanttevredenheid",
          classificatieToelichting: internDomein
            ? `Formulierreactie van een extern adres genegeerd (${van ?? "afzender onbekend"}): alleen de Power Automate-flow vanuit een eigen account mag reacties aanleveren.`
            : "Formulierreactie van een extern adres genegeerd: het eigen maildomein is niet ingesteld (GRAPH_SHARED_MAILBOX), dus de afzender is niet te controleren.",
          verwerkstatus: "genegeerd",
          fout: null,
        })
        .where(eq(emailsIn.id, email.id));
      return true;
    }
    const defs = await alleDefinities(opts.settings, database);
    const parsed = parseFlowMail(email.onderwerp, email.bodyText, defs.lijst);
    if (!parsed) {
      await database
        .update(emailsIn)
        .set({ classificatie: "klanttevredenheid", verwerkstatus: "fout", fout: "Formulierreactie niet te lezen: geen JSON van ‘Reactiedetails ophalen’ in de mail gevonden." })
        .where(eq(emailsIn.id, email.id));
      return true;
    }
    const reactie = bouwReactie(parsed.def, parsed.ruw);
    const uit = await verwerkReactie(reactie, defs.soortVan(parsed.def.id), "flow", { database, emailInId: email.id });
    const over = reactie.medewerkerTekst ? ` over ${reactie.medewerkerTekst}` : "";
    await database
      .update(emailsIn)
      .set({
        classificatie: "klanttevredenheid",
        classificatieToelichting: uit.dubbel
          ? "Formulierreactie was al ingelezen"
          : `Formulierreactie${over} van ${[reactie.naam, reactie.functie, reactie.organisatie].filter(Boolean).join(", ") || "onbekend"}${uit.enqueteId ? "" : " (niet aan een uitnodiging gekoppeld)"}`,
        verwerkstatus: "verwerkt",
        fout: null,
      })
      .where(eq(emailsIn.id, email.id));
    return true;
  }

  // Antwoord op een uitnodiging of op de vraag aan de medewerker: herkend aan het onderwerp én de afzender.
  const kaal = kaalOnderwerp(email.onderwerp);
  if (!kaal || !van) return false;
  const kandidaten = await database.query.enquetes.findMany({
    where: inArray(enquetes.status, [...OPEN_STATUSSEN]),
    with: { actie: true, inzet: { with: { klant: true, project: true, medewerker: true } }, klant: true },
    orderBy: [desc(enquetes.updatedAt)],
  });
  const markeer = (toelichting: string) =>
    database.update(emailsIn).set({ classificatie: "klanttevredenheid", classificatieToelichting: toelichting, verwerkstatus: "verwerkt", fout: null }).where(eq(emailsIn.id, email.id));
  const notitieOpActie = async (e: (typeof kandidaten)[number], tekst: string) => {
    if (!e.actie) return;
    await database
      .update(acties)
      .set({ omschrijving: `${tekst}\n${e.actie.omschrijving ?? ""}`.trim() })
      .where(eq(acties.id, e.actie.id));
  };

  // Vraag aan de medewerker: alleen het antwoord van díe medewerker telt.
  const vragen = kandidaten.filter(
    (e) => e.medewerkerGevraagdOp && kaalOnderwerp(projectleiderVraagOnderwerp(e.inzet?.klant?.naam ?? null, e.inzet?.project?.naam ?? null)) === kaal,
  );
  const eigenVragen = vragen.filter((e) => e.inzet?.medewerker.email?.trim().toLowerCase() === van);
  if (eigenVragen.length && !internDomein) {
    // Zonder bekend intern domein is niet te controleren dat dit echt de medewerker is: niet automatisch toepassen.
    for (const e of eigenVragen) await notitieOpActie(e, `Antwoord van ${afzender} op de vraag wie de projectleider is ontvangen, maar niet automatisch verwerkt (eigen maildomein onbekend); bekijk de mail.`);
    await markeer(`Antwoord van ${afzender} op de projectleidersvraag; niet automatisch verwerkt omdat het eigen maildomein niet is ingesteld.`);
    return true;
  }
  if (isIntern) {
    // Een collega (of de afzender zelf) in de uitnodigingsthread is nooit de klant.
    if (!eigenVragen.length) return false;
    const antwoord = await classificeer(opts, email);
    await database.transaction(async (tx) => {
      for (const e of eigenVragen) await pasAntwoordToe(e, antwoord, { vanNaam: email.vanNaam, vanEmail: van, intern: true }, { database: tx, settings: opts.settings, internDomein });
      await tx.update(emailsIn).set({ classificatie: "klanttevredenheid", classificatieToelichting: antwoord.toelichting, verwerkstatus: "verwerkt", fout: null }).where(eq(emailsIn.id, email.id));
    });
    return true;
  }

  // Antwoord op een uitnodiging: onderwerp én afzender moeten passen.
  const opOnderwerp = kandidaten.filter((e) => e.onderwerp && kaalOnderwerp(e.onderwerp) === kaal);
  if (!opOnderwerp.length) return false;
  const klantIds = [...new Set(opOnderwerp.map((e) => e.inzet?.klantId ?? e.klantId).filter((x): x is string => Boolean(x)))];
  const contactDomeinen = new Map<string, Set<string>>();
  if (klantIds.length) {
    for (const c of await database.query.contactpersonen.findMany({ where: inArray(contactpersonen.klantId, klantIds), columns: { klantId: true, email: true } })) {
      const d = domein(c.email);
      if (!d || PUBLIEKE_DOMEINEN.has(d) || d === internDomein) continue;
      const set = contactDomeinen.get(c.klantId) ?? new Set<string>();
      set.add(d);
      contactDomeinen.set(c.klantId, set);
    }
  }
  const vanDomein = domein(van);
  const past = (e: (typeof kandidaten)[number]) => {
    const ontvanger = e.ontvangerEmail?.trim().toLowerCase() ?? null;
    if (ontvanger === van) return true;
    if (!vanDomein || PUBLIEKE_DOMEINEN.has(vanDomein)) return false;
    if (domein(ontvanger) === vanDomein) return true;
    const klantId = e.inzet?.klantId ?? e.klantId;
    return Boolean(klantId && contactDomeinen.get(klantId)?.has(vanDomein));
  };
  let passend = opOnderwerp.filter(past);
  if (!passend.length) return false;
  if (passend.length > 1) {
    const exact = passend.filter((e) => e.ontvangerEmail?.trim().toLowerCase() === van);
    if (exact.length === 1) passend = exact;
  }
  const automatisch = isAutomatischAntwoord(email.onderwerp);
  if (passend.length > 1) {
    // Niet eenduidig: niets automatisch wijzigen, de gebruiker kijkt zelf.
    if (!automatisch) for (const e of passend) await notitieOpActie(e, `Reactie van ${afzender} ontvangen maar niet eenduidig te koppelen; bekijk de mail.`);
    await markeer(`${automatisch ? "Automatisch antwoord" : "Reactie"} van ${afzender} op een tevredenheidsuitnodiging, maar niet eenduidig aan één uitnodiging te koppelen (${passend.length} mogelijk); niets automatisch gewijzigd.`);
    return true;
  }
  const enquete = passend[0];
  if (automatisch) {
    // Afwezigheidsmelding e.d.: alleen vastleggen, de status en opvolging blijven zoals ze zijn.
    await database
      .update(enquetes)
      .set({ logboek: metLog(enquete.logboek, `Automatisch antwoord van ${afzender}: ${email.onderwerp ?? ""}`.trim()) })
      .where(eq(enquetes.id, enquete.id));
    await markeer(`Automatisch antwoord (bv. afwezigheid) van ${afzender}; alleen vastgelegd in het logboek van de uitnodiging.`);
    return true;
  }
  const antwoord = await classificeer(opts, email);
  await database.transaction(async (tx) => {
    await pasAntwoordToe(enquete, antwoord, { vanNaam: email.vanNaam, vanEmail: van, intern: false }, { database: tx, settings: opts.settings, internDomein });
    await tx.update(emailsIn).set({ classificatie: "klanttevredenheid", classificatieToelichting: antwoord.toelichting, verwerkstatus: "verwerkt", fout: null }).where(eq(emailsIn.id, email.id));
  });
  return true;
}

function classificeer(opts: { classificeer: (mail: { onderwerp: string | null; van: string | null; tekst: string }) => Promise<EnqueteAntwoord> }, email: EmailIn) {
  return opts.classificeer({ onderwerp: email.onderwerp, van: [email.vanNaam, email.vanEmail ? `<${email.vanEmail}>` : null].filter(Boolean).join(" "), tekst: email.bodyText ?? "" });
}

type EnqueteMetActie = typeof enquetes.$inferSelect & {
  actie: typeof acties.$inferSelect | null;
  inzet: (typeof inzetten.$inferSelect & { klant: typeof klanten.$inferSelect | null }) | null;
  klant: typeof klanten.$inferSelect | null;
};

/** Past een (door het taalmodel gelezen) antwoord toe op de uitnodiging en de actie, in één transactie. */
export async function pasAntwoordToe(
  e: EnqueteMetActie,
  antwoord: EnqueteAntwoord,
  mail: { vanNaam: string | null; vanEmail: string | null; intern: boolean },
  opts: { database?: Conn; settings: Pick<Settings, "opvolgenNaDagen">; internDomein?: string | null; today?: string },
): Promise<void> {
  await (opts.database ?? defaultDb).transaction((tx) => pasAntwoordToeIn(tx, e, antwoord, mail, opts));
}

async function pasAntwoordToeIn(
  database: Conn,
  e: EnqueteMetActie,
  antwoord: EnqueteAntwoord,
  mail: { vanNaam: string | null; vanEmail: string | null; intern: boolean },
  opts: { settings: Pick<Settings, "opvolgenNaDagen">; internDomein?: string | null; today?: string },
): Promise<void> {
  const today = opts.today ?? todayIso();
  const klantId = e.inzet?.klantId ?? e.klantId;
  const van = mail.vanEmail?.toLowerCase() ?? null;
  const internDomein = opts.internDomein?.trim().toLowerCase() || null;
  const isInternAdres = (adres: string | null | undefined) => Boolean(internDomein && adres && domein(adres) === internDomein);
  const extern = Boolean(van && !mail.intern && !isInternAdres(van));
  const afzenderIsAnder = Boolean(extern && van && van !== e.ontvangerEmail?.toLowerCase());
  let logboek = e.logboek;
  const set: Partial<typeof enquetes.$inferInsert> = {};

  // Genoemde persoon; antwoordt iemand anders dan de aangeschrevene (doorgestuurd), dan is dat zelf de juiste persoon.
  let persoon = antwoord.naam || antwoord.email ? { naam: antwoord.naam, email: antwoord.email, functie: antwoord.functie } : null;
  if (!persoon && afzenderIsAnder && antwoord.uitkomst !== "weigert") persoon = { naam: mail.vanNaam, email: van, functie: null };
  // Een eigen collega wordt nooit klantcontact.
  if (persoon && isInternAdres(persoon.email)) persoon = null;
  const contact = persoon && klantId ? await vindOfMaakContact(klantId, persoon, database) : null;
  const wie = contact ? `${contact.naam}${contact.email ? ` <${contact.email}>` : ""}` : persoon?.naam ?? persoon?.email ?? null;

  const leerContact = async () => {
    if (!contact?.email) return;
    if (e.soort === "medewerker" && e.inzetId) await database.update(inzetten).set({ enqueteContactpersoonId: contact.id }).where(eq(inzetten.id, e.inzetId));
    if (e.soort === "jaarlijks" && klantId) {
      await database.update(contactpersonen).set({ enqueteJaarlijks: false }).where(and(eq(contactpersonen.klantId, klantId), eq(contactpersonen.enqueteJaarlijks, true)));
      await database.update(contactpersonen).set({ enqueteJaarlijks: true }).where(eq(contactpersonen.id, contact.id));
    }
  };

  const actieSet: Partial<typeof acties.$inferInsert> = {};
  const notitie = (t: string) => {
    actieSet.omschrijving = `${t}\n${e.actie?.omschrijving ?? ""}`.trim();
  };

  switch (antwoord.uitkomst) {
    case "andere_persoon": {
      logboek = metLog(logboek, mail.intern ? `Medewerker noemt ${wie ?? "(geen naam)"} als projectleider` : `${mail.vanNaam ?? van ?? "Ontvanger"} verwijst naar ${wie ?? "(geen naam)"}: ${antwoord.toelichting}`);
      if (mail.intern) {
        if (contact?.email) {
          Object.assign(set, { contactpersoonId: contact.id, ontvangerNaam: contact.naam, ontvangerEmail: contact.email });
          await leerContact();
          notitie(`Projectleider volgens ${mail.vanNaam ?? "de medewerker"}: ${wie}.`);
        } else {
          notitie(`${mail.vanNaam ?? "Medewerker"}: projectleider is ${wie ?? "niet genoemd"}${wie ? " (e-mailadres onbekend)" : ""}. ${antwoord.toelichting}`);
        }
        break;
      }
      // Doorverwezen (met of zonder adres): de volgende mail is een gewone uitnodiging aan de nieuwe persoon, en de
      // herinneringsteller begint opnieuw.
      set.status = "andere_persoon";
      Object.assign(actieSet, { status: "open", opvolgenOp: null, herinneringen: 0 });
      if (contact?.email) {
        Object.assign(set, { contactpersoonId: contact.id, ontvangerNaam: contact.naam, ontvangerEmail: contact.email });
        await leerContact();
        notitie(`Doorverwezen naar ${wie}: maak een nieuw concept voor deze persoon.`);
      } else {
        Object.assign(set, { contactpersoonId: contact?.id ?? null, ontvangerNaam: persoon?.naam ?? null, ontvangerEmail: null });
        notitie(`${mail.vanNaam ?? "Reactie"}: juiste persoon is ${wie ?? "niet genoemd"}${wie ? " (e-mailadres onbekend: vul het in bij het concept)" : ""}. ${antwoord.toelichting}`);
      }
      break;
    }
    case "doorgestuurd": {
      // De collega heeft de mail al; telt als nieuwe ontvanger, dus de herinneringsteller begint opnieuw.
      logboek = metLog(logboek, `Doorgestuurd naar ${wie ?? "een collega"}`);
      set.status = "andere_persoon";
      actieSet.herinneringen = 0;
      if (contact?.email) {
        Object.assign(set, { contactpersoonId: contact.id, ontvangerNaam: contact.naam, ontvangerEmail: contact.email });
        await leerContact();
      }
      if (e.actie?.status === "verstuurd") actieSet.opvolgenOp = toIsoDate(addDays(parseISO(today), opts.settings.opvolgenNaDagen));
      break;
    }
    case "ingevuld": {
      logboek = metLog(logboek, `${mail.vanNaam ?? van ?? "Ontvanger"} meldt dat het formulier is ingevuld`);
      if (afzenderIsAnder) await leerContact();
      break;
    }
    case "weigert": {
      logboek = metLog(logboek, `${mail.vanNaam ?? van ?? "Ontvanger"} doet niet mee: ${antwoord.toelichting}`);
      set.status = "overgeslagen";
      Object.assign(actieSet, { status: "afgerond", afgerondOp: new Date() });
      break;
    }
    default: {
      logboek = metLog(logboek, `Reactie van ${mail.vanNaam ?? van ?? "onbekend"}: ${antwoord.toelichting}`);
      if (afzenderIsAnder) await leerContact();
      // Vraag of onduidelijk antwoord: de actie terug naar "open" met de notitie vooraan, zodat de gebruiker hem ziet.
      // Geen opvolgdatum: anders volgt na een herinnering de volgende dag "geen reactie".
      notitie(`Reactie ontvangen (${mail.vanNaam ?? van ?? "onbekend"}): ${antwoord.toelichting}`);
      if (e.actie && !["afgerond", "genegeerd"].includes(e.actie.status)) Object.assign(actieSet, { status: "open", opvolgenOp: null });
    }
  }

  await database.update(enquetes).set({ ...set, logboek }).where(eq(enquetes.id, e.id));
  if (e.actie && Object.keys(actieSet).length) await database.update(acties).set(actieSet).where(eq(acties.id, e.actie.id));
}

// ---------------------------------------------------------------------------
// Overzicht
// ---------------------------------------------------------------------------

export async function enqueteOverzicht(database: Db = defaultDb) {
  const [rijen, reacties] = await Promise.all([
    database.query.enquetes.findMany({
      with: {
        medewerker: true,
        klant: { with: { contactpersonen: true } },
        inzet: { with: { project: true, contactpersoon: true, enqueteContactpersoon: true, klant: { with: { contactpersonen: true } } } },
        actie: { columns: { id: true, status: true } },
      },
      orderBy: [desc(enquetes.ronde)],
      limit: 400,
    }),
    database.query.enqueteReacties.findMany({
      with: { medewerker: true, klant: true, enquete: true, inzet: { with: { project: true } } },
      orderBy: [desc(enqueteReacties.ingediendOp)],
      limit: 400,
    }),
  ]);
  // De ontvanger zoals die nu is: bij een nog niet verstuurde uitnodiging opnieuw bepaald (een intussen gekozen
  // projectleider of aangevinkt contact), anders de vastgelegde.
  const uitnodigingen = rijen.map((u) => {
    const nieuw = u.status === "klaar" ? kiesOntvanger(u.soort, u.inzet, u.inzet?.klant?.contactpersonen ?? u.klant?.contactpersonen ?? []) : null;
    const ontvangerActueel = nieuw
      ? { naam: nieuw.naam, email: nieuw.email as string | null }
      : u.ontvangerNaam || u.ontvangerEmail
        ? { naam: u.ontvangerNaam, email: u.ontvangerEmail }
        : null;
    return { ...u, ontvangerActueel };
  });
  return { uitnodigingen, reacties };
}

/**
 * Samenvatting per herkende medewerker of klant; reacties die niet te herkennen waren tellen niet mee in de groepen,
 * maar alleen als aantal ("Niet herkend").
 */
export function samenvattingMetNietHerkend<T extends { gemiddelde: string | null; nps: number | null }>(rijen: T[], sleutel: (r: T) => string | null) {
  return { rijen: samenvatting(rijen, sleutel), nietHerkend: rijen.filter((r) => !sleutel(r)).length };
}

/** Gemiddelde (sterren) en NPS per groep (medewerker of klant). */
export function samenvatting<T extends { gemiddelde: string | null; nps: number | null }>(rijen: T[], sleutel: (r: T) => string | null) {
  const groepen = new Map<string, { aantal: number; som: number; metScore: number; nps: number[] }>();
  for (const r of rijen) {
    const k = sleutel(r);
    if (!k) continue;
    const g = groepen.get(k) ?? { aantal: 0, som: 0, metScore: 0, nps: [] };
    g.aantal++;
    if (r.gemiddelde !== null) {
      g.som += Number(r.gemiddelde);
      g.metScore++;
    }
    if (r.nps !== null) g.nps.push(r.nps);
    groepen.set(k, g);
  }
  return [...groepen.entries()]
    .map(([naam, g]) => ({
      naam,
      aantal: g.aantal,
      gemiddelde: g.metScore ? Math.round((g.som / g.metScore) * 10) / 10 : null,
      // NPS-score: % promotors (9–10) min % criticasters (0–6).
      nps: g.nps.length ? Math.round(((g.nps.filter((n) => n >= 9).length - g.nps.filter((n) => n <= 6).length) / g.nps.length) * 100) : null,
    }))
    .sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
}
