import { and, eq, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { db } from "@/lib/db";
import { acties, inzetten, tarieven } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { todayIso, toIsoDate } from "@/lib/format";
import { zonderEindbesluit } from "@/lib/inzetten/fase-sql";
import { heeftEindbesluit } from "@/lib/inzetten/fase";
import { ensurePeriodesEnRegels } from "@/lib/facturatie/periodes";
import { evalueerRegels, indexatieMomentOngeldig, type ActieVoorstel, type RegelInzet } from "./engine";
import { effectiveContract } from "@/lib/contracts/effective";
import { isBesluitMailActie } from "@/lib/inzetten/einde";
import { activeerGeplandeTarieven, maakOntbrekendeBeginregels, tariefStanden } from "@/lib/inzetten/tarieven";
import { cbsIndexcijfer, cbsPercentage, cbsTekst } from "@/lib/indexatie/cbs";
import { indexatieKwartaalVan } from "@/lib/indexatie/kwartaal";
import { indexatieMonitor } from "@/lib/indexatie/monitor";
import { formDefinitie, syncEnquetes, type SyncResultaat } from "@/lib/tevredenheid/service";
import { graphConfigured, sharedMailbox } from "@/lib/graph/client";
import { sendMail } from "@/lib/graph/mail";

/** Laadt de actuele stand uit de database en laat de pure regels-engine bepalen welke acties er horen te zijn. */
async function bepaalVoorstellen(today: string) {
  const settings = await getSettings();
  const rows = await db.query.inzetten.findMany({
    where: zonderEindbesluit(),
    with: { medewerker: true, klant: true, project: true, contract: { with: { parent: true } } },
  });
  const standen = await tariefStanden(
    rows.map((r) => r.id),
    today,
  );
  const regelInzetten: RegelInzet[] = rows.map((i) => ({
    id: i.id,
    medewerkerId: i.medewerkerId,
    medewerkerNaam: i.medewerker.naam,
    klantNaam: i.klant?.naam ?? null,
    projectNaam: i.project?.naam ?? null,
    status: i.status,
    startdatum: i.startdatum,
    einddatum: i.einddatum,
    einddatumType: i.einddatumType,
    contractId: i.contractId,
    contractnummerTekst: i.contractnummerTekst,
    actiehouderUserId: i.actiehouderUserId,
    tarief: standen.get(i.id)?.huidig ?? (i.tarief !== null ? Number(i.tarief) : null),
    laatsteTariefwijziging: standen.get(i.id)?.sinds ?? i.tariefGeldigVanaf ?? i.startdatum,
    startdatumVoorlopig: i.startdatumVoorlopig,
    contract: i.contract
      ? (() => {
          // Een aanvulling/NOVK erft indexatie en opzegtermijn van het raam-/regiecontract.
          const c = effectiveContract(i.contract);
          const indexatieBron = i.contract.indexatie === "onbekend" && i.contract.parent ? i.contract.parent : i.contract;
          // De voorwaarden van de indexatie (en het "eerste jaar") komen van het contract dat de afspraak draagt, zodat
          // alle inzetten onder één raamcontract dezelfde voorwaarden hebben, ongeacht hun volgorde (B-041).
          const v = indexatieBron === i.contract ? c : indexatieBron;
          return {
            id: c.id,
            nummer: c.nummer,
            indexatieContractId: indexatieBron.id,
            indexatieContractNummer: indexatieBron.nummer,
            indexatie: v.indexatie,
            indexatieMoment: v.indexatieMoment,
            indexatieWijze: v.indexatieWijze,
            indexatieAanvraagMoment: v.indexatieAanvraagMoment,
            indexatieToelichting: v.indexatieToelichting,
            indexatieKwartaal: indexatieKwartaalVan(v),
            startdatum: c.startdatum,
            indexatieStartdatum: indexatieBron.startdatum,
            opzegtermijnDagen: c.opzegtermijnDagen,
            reviewStatus: c.reviewStatus,
            heeftDocument: Boolean(c.pdfBijlageId),
            einddatum: c.einddatumType === "vast" ? c.einddatum : null,
          };
        })()
      : null,
  }));

  // Een ongeldig "MM-DD" (bv. dag-maand ingetypt) wordt niet geraden: de engine valt terug op 1 januari of de
  // instelling, en de run meldt het, zodat iemand op de contractpagina dag en maand opnieuw kiest.
  const gemeld = new Set<string>();
  for (const i of rows) {
    for (const c of [i.contract, i.contract?.parent]) {
      if (!c || gemeld.has(c.id)) continue;
      gemeld.add(c.id);
      if (indexatieMomentOngeldig(c.indexatieMoment)) console.error(`Contract ${c.nummer}: indexatiemoment "${c.indexatieMoment}" is ongeldig; 01-01 gebruikt. Kies dag en maand opnieuw op de contractpagina.`);
      if (indexatieMomentOngeldig(c.indexatieAanvraagMoment)) console.error(`Contract ${c.nummer}: aanvraagmoment indexatie "${c.indexatieAanvraagMoment}" is ongeldig; de instelling gebruikt.`);
    }
  }

  // CBS-cijfer (reeks 7112) van het 2e kwartaal; gecachet, zodat de omschrijvingen een percentage kunnen noemen.
  const cbsCijfer = await cbsIndexcijfer(Number(today.slice(0, 4)), 2, { today });
  const cbsTxt = cbsTekst(cbsCijfer);
  const cbs = cbsTxt && cbsPercentage(cbsCijfer) !== null ? { tekst: cbsTxt, percentage: cbsPercentage(cbsCijfer)! } : null;
  // Contracten met een afwijkend CBS-kwartaal (bv. Nieuw-Zuid: 1e kwartaal) krijgen hun eigen cijfer.
  const cbsPerKwartaal: Partial<Record<number, { tekst: string; percentage: number } | null>> = { 2: cbs };
  for (const k of new Set(regelInzetten.map((i) => i.contract?.indexatieKwartaal).filter((k): k is number => typeof k === "number" && k !== 2))) {
    const c = await cbsIndexcijfer(Number(today.slice(0, 4)), k, { today });
    const t = cbsTekst(c);
    cbsPerKwartaal[k] = t && cbsPercentage(c) !== null ? { tekst: t, percentage: cbsPercentage(c)! } : null;
  }
  const voorstellen = evalueerRegels({ today, inzetten: regelInzetten, settings, cbs, cbsPerKwartaal });
  return { voorstellen, standen };
}

/**
 * Ververst één open indexatie-aanvraag met de actuele stand (omschrijving met de betrokken medewerkers, uiterste
 * datum, ankerinzet). De omschrijving wordt anders pas bij de volgende dagelijkse run bijgewerkt; een conceptmail
 * mag nooit op een verouderde lijst leunen. Geeft true terug als de actie is bijgewerkt.
 */
export async function ververseIndexatieAanvraag(actieId: string, opts: { today?: string } = {}): Promise<boolean> {
  const today = opts.today ?? todayIso();
  const actie = await db.query.acties.findFirst({ where: eq(acties.id, actieId), columns: { dedupeKey: true, soort: true, status: true } });
  if (!actie?.dedupeKey || actie.soort !== "indexatie_aanvragen" || !["open", "conceptmail_klaar"].includes(actie.status)) return false;
  const { voorstellen } = await bepaalVoorstellen(today);
  const v = voorstellen.find((x) => x.dedupeKey === actie.dedupeKey);
  if (!v) return false;
  await db
    .update(acties)
    .set({ omschrijving: v.omschrijving, vervaldatum: v.vervaldatum, inzetId: v.inzetId ?? null, medewerkerId: v.medewerkerId ?? null })
    .where(eq(acties.id, actieId));
  return true;
}

/** Vragen over een inzet die na versturen achterhaald kunnen raken (niet: tevredenheid en indexatie, die hun eigen afhandeling hebben). */
const OPRUIMBAAR_NA_VERSTUREN: string[] = ["verlenging_uitvragen", "einde_beoordelen", "einddatum_controleren", "indexatie_voorstellen", "contract_opvragen", "overeenkomst_opvragen"];

/**
 * Terugkerende vragen per inzet: er staat er hooguit één tegelijk open (B-046, B-047). Een nieuwe periode (kwartaal, jaar,
 * verjaardag) maakt geen tweede actie zolang de vorige van dezelfde inzet nog open of verstuurd is.
 */
const EEN_TEGELIJK: string[] = ["einddatum_controleren", "contract_opvragen", "indexatie_voorstellen"];
/**
 * Soorten die in beeld één soort zijn (3D-D8): "Overeenkomst opvragen" uit een inzetafspraak in de Inbox en
 * "Contract opvragen" van de dagelijkse controle. Staat er voor de inzet al één open, dan komt er geen tweede bij.
 */
const ZELFDE_VRAAG: Record<string, ActieVoorstel["soort"][]> = {
  contract_opvragen: ["contract_opvragen", "overeenkomst_opvragen"],
};
/** Een bewust genegeerde periodieke vraag komt pas na zoveel dagen terug (niet vanzelf op 1 januari). */
const NEGEREN_GELDT_DAGEN = 90;

/** Slaat één voorstel van de engine op (nieuw op dedupe-sleutel, of een bestaande indexatie-aanvraag bijwerken/heropenen). */
async function bewaarVoorstel(v: ActieVoorstel, today: string): Promise<{ aangemaakt: number; heropend: number }> {
  let heropend = 0;
  if (EEN_TEGELIJK.includes(v.soort) && v.inzetId) {
    const eerdere = await db.query.acties.findMany({
      // Ook een handmatig aangemaakte actie (zonder sleutel) telt mee.
      where: and(inArray(acties.soort, ZELFDE_VRAAG[v.soort] ?? [v.soort]), eq(acties.inzetId, v.inzetId), or(isNull(acties.dedupeKey), ne(acties.dedupeKey, v.dedupeKey))),
      columns: { status: true, afgerondOp: true },
    });
    const loopt = eerdere.some((a) => ["open", "conceptmail_klaar", "verstuurd"].includes(a.status));
    const netGenegeerd =
      v.soort !== "indexatie_voorstellen" &&
      eerdere.some((a) => a.status === "genegeerd" && a.afgerondOp && differenceInCalendarDays(parseISO(today), a.afgerondOp) < NEGEREN_GELDT_DAGEN);
    if (loopt || netGenegeerd) return { aangemaakt: 0, heropend };
  }
  // Einde beoordelen: loopt er nog een verlengingsverzoek voor dezelfde einddatum, dan wordt daar beslist
  // (de besluitvorm staat op die actie) en komt er geen tweede actie bij.
  if (v.soort === "einde_beoordelen" && v.inzetId) {
    const verlenging = await db.query.acties.findFirst({
      where: and(eq(acties.dedupeKey, v.dedupeKey.replace(/^einde_beoordelen:/, "verlenging_uitvragen:")), inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"])),
      columns: { id: true },
    });
    if (verlenging) return { aangemaakt: 0, heropend };
  }
  // Een open indexatie-aanvraag krijgt de actuele omschrijving (CBS-cijfer, betrokken mensen, periode).
  if (v.soort === "indexatie_aanvragen") {
    // Open aanvraag: actuele omschrijving, uiterlijke datum (einde lopende periode) en een lopende ankerinzet.
    await db
      .update(acties)
      .set({ omschrijving: v.omschrijving, vervaldatum: v.vervaldatum, inzetId: v.inzetId ?? null, medewerkerId: v.medewerkerId ?? null })
      .where(and(eq(acties.dedupeKey, v.dedupeKey), inArray(acties.status, ["open", "conceptmail_klaar"])));
    if (v.heropenen) {
      // Afgerond terwijl de aanvraag aantoonbaar niet af is (deels verwerkt, of daarna kwam er een te indexeren inzet bij):
      // weer openzetten. Bewust afgerond zonder verwerking blijft dicht (B-054). "Genegeerd" blijft een bewuste keuze,
      // behalve wanneer de opruimronde hem sloot omdat de ankerinzet beëindigd werd (die actie hoort bij het contract).
      const bestaand = await db.query.acties.findMany({
        where: and(eq(acties.dedupeKey, v.dedupeKey), inArray(acties.status, ["afgerond", "genegeerd"])),
        with: { inzet: { columns: { status: true } } },
      });
      const teIndexeren = v.heropenen.inzetIds.length
        ? await db.query.inzetten.findMany({ where: inArray(inzetten.id, v.heropenen.inzetIds), columns: { createdAt: true } })
        : [];
      for (const b of bestaand) {
        if (b.status === "genegeerd" && !heeftEindbesluit(b.inzet?.status ?? "")) continue;
        if (b.status === "afgerond") {
          const nieuweInzet = Boolean(b.afgerondOp) && teIndexeren.some((i) => i.createdAt && i.createdAt > b.afgerondOp!);
          if (!v.heropenen.deelsVerwerkt && !nieuweInzet) continue;
        }
        await db
          .update(acties)
          .set({ status: "open", afgerondOp: null, omschrijving: v.omschrijving, vervaldatum: v.vervaldatum, inzetId: v.inzetId ?? null, medewerkerId: v.medewerkerId ?? null })
          .where(eq(acties.id, b.id));
        heropend++;
      }
    }
  }
  // Een actie die al bestaat en nog open is krijgt de actuele toelichting van de regel. De tekst werd anders alleen bij
  // het aanmaken geschreven en liep daarna achter (bv. "uiterlijk … duidelijkheid" terwijl de opzegdatum al voorbij is).
  // Alleen de toelichting: status, uiterste datum, titel en toewijzing blijven zoals ze zijn.
  if (v.soort !== "indexatie_aanvragen") {
    await db
      .update(acties)
      .set({ omschrijving: v.omschrijving })
      .where(and(eq(acties.dedupeKey, v.dedupeKey), inArray(acties.status, ["open", "conceptmail_klaar"]), or(isNull(acties.omschrijving), ne(acties.omschrijving, v.omschrijving))));
  }
  const inserted = await db
    .insert(acties)
    .values({
      soort: v.soort,
      titel: v.titel,
      omschrijving: v.omschrijving,
      vervaldatum: v.vervaldatum,
      dedupeKey: v.dedupeKey,
      inzetId: v.inzetId ?? null,
      contractId: v.contractId ?? null,
      medewerkerId: v.medewerkerId ?? null,
      toegewezenUserId: v.toegewezenUserId ?? null,
    })
    .onConflictDoNothing({ target: acties.dedupeKey })
    .returning({ id: acties.id });
  return { aangemaakt: inserted.length, heropend };
}

/**
 * Loads state, runs the pure rules engine and upserts acties on dedupe_key.
 * Also closes acties that are no longer relevant.
 */
export async function runDailyRules(opts: { today?: string } = {}) {
  const today = opts.today ?? todayIso();

  await ensurePeriodesEnRegels(today);
  // Tarief via de historie (B1): eerst een beginregel voor elke inzet met een tarief maar zonder historie (verandert
  // geen tarief), dan de tarieven die volgens de historie vandaag ingaan. Een afwijking tussen de inzet en de historie
  // blijft staan (lijst op de pagina Inzetten); deze stap trekt die nooit gelijk.
  let beginregels = { aangemaakt: [] as string[], zonderDatum: [] as string[], fouten: [] as string[] };
  try {
    beginregels = await maakOntbrekendeBeginregels(undefined, today);
  } catch (err) {
    console.error("Regels: beginregels tarieven overgeslagen", err);
  }
  const geactiveerd = await activeerGeplandeTarieven({ today });
  const { voorstellen, standen } = await bepaalVoorstellen(today);

  let aangemaakt = 0;
  let heropend = 0;
  for (const v of voorstellen) {
    try {
      const r = await bewaarVoorstel(v, today);
      aangemaakt += r.aangemaakt;
      heropend += r.heropend;
    } catch (err) {
      // Eén actie die niet op te slaan is (bv. een onmogelijke datum uit oude data) houdt de rest niet tegen.
      console.error(`Regels: actie ${v.dedupeKey} overgeslagen`, err);
    }
  }

  // "Urenbon opvragen" bestaat niet meer als automatische actie (afvinken gebeurt op de facturatiepagina):
  // wat er nog openstaat, wordt gesloten.
  const oudeUrenbonActies = await db
    .update(acties)
    .set({ status: "genegeerd", afgerondOp: new Date() })
    .where(and(eq(acties.soort, "urenbon_opvragen"), inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"])))
    .returning({ id: acties.id });

  // Indexatie-acties van een vorig jaar (aanvraag of correctie) zijn na 1 maart van het jaar erna historie:
  // ze ontstaan bv. uit het verwerken van een oude bon en horen geen mail meer op te leveren.
  let gesloten = oudeUrenbonActies.length;
  const jaarNu = Number(today.slice(0, 4));
  const oudeIndexaties = await db.query.acties.findMany({
    where: and(inArray(acties.soort, ["indexatie_aanvragen", "indexatie_verwerken"]), inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"])),
    columns: { id: true, dedupeKey: true },
  });
  for (const a of oudeIndexaties) {
    const jaar = Number(a.dedupeKey?.match(/:(\d{4})$/)?.[1] ?? NaN);
    if (!Number.isFinite(jaar) || jaar >= jaarNu || today < `${jaar + 1}-03-01`) continue;
    await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, a.id));
    gesloten++;
  }

  // Close stale acties: inzet ended, or a verlenging-actie whose einddatum changed.
  // Ook verstuurde vragen (wacht op reactie) over de inzet zelf: na een beëindiging of nieuwe einddatum is er geen antwoord meer nodig (B-044).
  const open = (
    await db.query.acties.findMany({
      where: and(inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"])),
      with: { inzet: true },
    })
  ).filter((a) => a.status !== "verstuurd" || OPRUIMBAAR_NA_VERSTUREN.includes(a.soort));
  for (const a of open) {
    if (!a.inzet) continue;
    // De mail-actie van een einde-besluit blijft staan tot de mail verstuurd is (B-040).
    if (isBesluitMailActie(a) && a.status !== "verstuurd") continue;
    // Indexatie-acties horen bij het contract, niet bij hun ankerinzet: die sluiten via verwerkIndexatie en de jaargrens.
    if (a.soort === "indexatie_aanvragen" || a.soort === "indexatie_verwerken") continue;
    if (heeftEindbesluit(a.inzet.status)) {
      await db.update(acties).set({ status: "genegeerd", afgerondOp: new Date() }).where(eq(acties.id, a.id));
      gesloten++;
      continue;
    }
    // Verlenging- en einde-acties horen bij één einddatum: is die veranderd, dan is de actie achterhaald.
    if ((a.soort === "verlenging_uitvragen" || a.soort === "einde_beoordelen") && a.dedupeKey && !isBesluitMailActie(a) && a.inzet.einddatumType === "vast" && a.inzet.einddatum && !a.dedupeKey.endsWith(`:${a.inzet.einddatum}`)) {
      await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, a.id));
      gesloten++;
      continue;
    }
    // Tariefvoorstel is achterhaald zodra het tarief van de inzet daarna is gewijzigd.
    if (a.soort === "indexatie_voorstellen") {
      const sinds = standen.get(a.inzet.id)?.sinds ?? a.inzet.tariefGeldigVanaf;
      // Ook een tarief dat ná het voorstel is vastgelegd met een ingangsdatum in het verleden (bv. een werkopdracht die
      // later binnenkomt) maakt het voorstel achterhaald: kijk dus ook naar wanneer de historieregel is geschreven.
      const laatsteWijziging = a.createdAt
        ? await db.query.tarieven.findFirst({ where: and(eq(tarieven.inzetId, a.inzet.id), ne(tarieven.reden, "initieel"), gt(tarieven.createdAt, a.createdAt)), columns: { id: true } })
        : null;
      if ((sinds && a.createdAt && sinds > toIsoDate(a.createdAt)) || laatsteWijziging) {
        await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, a.id));
        gesloten++;
        continue;
      }
    }
    if (a.soort === "overeenkomst_opvragen" && a.inzet.contractId) {
      await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, a.id));
      gesloten++;
      continue;
    }
    // Een contract gekoppeld: de vraag is beantwoord (A2: de oude status "contract afwachten" houdt hem niet meer open).
    if (a.soort === "contract_opvragen" && a.inzet.contractId) {
      await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, a.id));
      gesloten++;
    }
  }

  // Periodieke controle: is het CBS-cijfer dat bij elk indexatiecontract hoort al gepubliceerd? (Legt de eerste waarneming vast.)
  let cbsBekend = 0;
  try {
    cbsBekend = (await indexatieMonitor(today, { registreer: true })).filter((r) => r.cijfer !== null).length;
  } catch (err) {
    console.error("Indexatie-bewaking mislukt", err);
  }

  // Klanttevredenheid: formulierdefinities verversen (vraag-ID's voor de links) en uitnodigingen klaarzetten/bijhouden.
  let tevredenheid: SyncResultaat | { fout: string } | null = null;
  try {
    const settings = await getSettings();
    await Promise.allSettled([formDefinitie("medewerker", settings, { vernieuw: true }), formDefinitie("jaarlijks", settings, { vernieuw: true })]);
    tevredenheid = await syncEnquetes(settings, {
      today,
      // Interne vraag aan de medewerker gaat vanuit de gedeelde mailbox (intern, mag de mailbox zelf versturen).
      stuurIntern: graphConfigured() ? (aan, onderwerp, body) => sendMail(sharedMailbox(), { to: [aan], subject: onderwerp, bodyText: body }) : undefined,
    });
  } catch (err) {
    console.error("Klanttevredenheid mislukt", err);
    tevredenheid = { fout: err instanceof Error ? err.message : String(err) };
  }

  return { voorstellen: voorstellen.length, aangemaakt, heropend, gesloten, tarievenGeactiveerd: geactiveerd.bijgewerkt.length, tariefBeginregels: beginregels.aangemaakt.length, tariefAfwijkingen: geactiveerd.afwijkingen.length, cbsBekend, tevredenheid };
}
