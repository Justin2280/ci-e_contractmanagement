"use server";

import { effectiveContract } from "@/lib/contracts/effective";

import { revalidatePath } from "next/cache";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { acties, auditLog, contactpersonen, emailsUit, stijlVoorbeelden } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { getSettings } from "@/lib/settings";
import { generateDraftEmail } from "@/lib/llm/draft-email";
import { createDraft, sendMail } from "@/lib/graph/mail";
import { graphConfigured } from "@/lib/graph/client";
import { fmtDateShort, todayIso } from "@/lib/format";
import { toelichtingVoorWeergave } from "@/lib/rules/tekst";
import { cbsIndexcijfer, cbsPercentage, cbsTekst, voorgesteldTarief } from "@/lib/indexatie/cbs";
import type { ActionState } from "../../../inzetten/actions";
import { defaultRecipient, INDEXATIE_SOORTEN, loadActieMetContext } from "@/lib/acties/context";
import { afzenderUitThread, eerdereCorrespondentie } from "@/lib/acties/correspondentie";
import { indexatieKwartaalVan, indexatieReferentieVoorActie } from "@/lib/indexatie/kwartaal";
import { dagdeel, effectieveStijl } from "@/lib/llm/default-stijl";
import { ververseIndexatieAanvraag } from "@/lib/rules/run";
import { enqueteNaVersturen, maakEnqueteConcept } from "@/lib/tevredenheid/service";
import { metHandtekening } from "@/lib/llm/default-stijl";
import { pasAanhefAan, prefillUitleg } from "@/lib/tevredenheid/mail";
import { verzendingVastleggen } from "@/lib/acties/verzending";
import { sharedMailbox } from "@/lib/graph/client";

const TEVREDENHEID = ["tevredenheid_medewerker", "tevredenheid_jaarlijks"];

type StijlSoort = "algemeen" | "verlenging" | "indexatie" | "contract_opvragen";

/** Welke stijlvoorbeelden bij een actiesoort horen. */
function stijlSoort(soort: string): StijlSoort {
  if (soort === "verlenging_uitvragen" || soort === "einde_beoordelen") return "verlenging";
  if (soort === "indexatie_aanvragen" || soort === "indexatie_voorstellen" || soort === "indexatie_verwerken") return "indexatie";
  if (soort === "contract_opvragen" || soort === "overeenkomst_opvragen") return "contract_opvragen";
  return "algemeen";
}

/** Eigen maildomein (van de gedeelde mailbox); adressen daarin worden nooit klantcontact. */
function internDomein(): string | null {
  return process.env.GRAPH_SHARED_MAILBOX?.split("@")[1] ?? null;
}

function revalidate(actieId: string) {
  revalidatePath(`/acties/${actieId}/mail`);
  revalidatePath("/acties");
}

export async function generateConcept(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const actieId = String(formData.get("actieId"));
  const extraInstructie = String(formData.get("instructie") ?? "").trim() || null;
  try {
    // Klanttevredenheid: vaste tekst met de (vooraf ingevulde) formulierlink, geen LLM nodig.
    const soortActie = await db.query.acties.findFirst({ where: eq(acties.id, actieId), columns: { soort: true } });
    if (soortActie && TEVREDENHEID.includes(soortActie.soort)) {
      const settings = await getSettings();
      const eerder = await db.query.emailsUit.findFirst({ where: and(eq(emailsUit.actieId, actieId), eq(emailsUit.status, "verstuurd")), columns: { id: true } });
      const concept = await maakEnqueteConcept(actieId, { settings, dagdeel: dagdeel(), herinnering: Boolean(eerder) });
      await db.insert(emailsUit).values({
        actieId,
        inzetId: (await db.query.acties.findFirst({ where: eq(acties.id, actieId), columns: { inzetId: true } }))?.inzetId ?? null,
        aan: concept.aan,
        cc: null,
        onderwerp: concept.onderwerp,
        body: metHandtekening(concept.body, effectieveStijl(settings).handtekening),
        status: "concept",
        aangemaaktDoorUserId: user.id,
      });
      await db.update(acties).set({ status: "conceptmail_klaar" }).where(and(eq(acties.id, actieId), eq(acties.status, "open")));
      revalidate(actieId);
      const soort = soortActie.soort === "tevredenheid_jaarlijks" ? "jaarlijks" : "medewerker";
      const zonderOntvanger = concept.aan ? "" : " Er is nog geen ontvanger bekend: vul het e-mailadres van de projectleider in.";
      return { ok: true, message: `Concept klaargezet.${zonderOntvanger} ${prefillUitleg(soort, concept.prefillAan)}` };
    }
    // Een indexatieverzoek noemt de medewerkers uit de omschrijving van de actie. Die wordt dagelijks ververst, maar kan
    // tot de volgende run verouderd zijn (bv. net na een deploy): ververs hem eerst, zodat er niemand in staat die niet meer werkt.
    const eerste = await loadActieMetContext(actieId);
    if (eerste.soort === "indexatie_aanvragen") await ververseIndexatieAanvraag(actieId);
    const actie = eerste.soort === "indexatie_aanvragen" ? await loadActieMetContext(actieId) : eerste;
    // Een indexatie-actie van een vorig jaar is historie (bv. ontstaan uit het verwerken van een oude bon):
    // daar hoort geen mail meer bij. Sluit hem en verwijs naar de aanvraag van dit jaar.
    const actieJaar = Number(actie.dedupeKey?.match(/:(\d{4})$/)?.[1] ?? NaN);
    const ditJaar = Number(todayIso().slice(0, 4));
    if (INDEXATIE_SOORTEN.includes(actie.soort) && Number.isFinite(actieJaar) && actieJaar < ditJaar) {
      await db.update(acties).set({ status: "afgerond", afgerondOp: new Date() }).where(eq(acties.id, actieId));
      revalidate(actieId);
      return {
        ok: false,
        message: `Deze actie hoort bij de indexatie ${actieJaar}, die al is afgehandeld; hij is nu afgerond. Voor ${ditJaar} gebruik je de actie "Indexatie ${ditJaar} aanvragen" (verschijnt na "Acties bijwerken" zodra de tarieven nog op het oude prijspeil staan).`,
      };
    }
    const settings = await getSettings();
    const stijl = effectieveStijl(settings);
    const soortKey = stijlSoort(actie.soort);
    const voorbeelden = await db.query.stijlVoorbeelden.findMany({
      where: and(eq(stijlVoorbeelden.actief, true), inArray(stijlVoorbeelden.soort, [soortKey, "algemeen"])),
      orderBy: [desc(stijlVoorbeelden.createdAt)],
      limit: 8,
    });
    const rawContract = actie.inzet?.contract ?? actie.contract ?? null;
    const contract = rawContract ? effectiveContract(rawContract) : null;
    const medewerkers = actie.inzet ? [actie.inzet.medewerker.naam] : Array.from(new Set(actie.contract?.inzetten.map((i) => i.medewerker.naam) ?? []));
    // Hangt er een mail achter de actie (bv. de indexatiebon), dan is de laatste externe afzender
    // in die thread de meest logische ontvanger; anders de contactpersoon van inzet/klant.
    const uitThread = actie.emailIn ? afzenderUitThread(actie.emailIn.bodyText) : null;
    const klantVoorCorrespondentie = actie.inzet?.klant ?? actie.contract?.klant ?? null;
    const correspondentie = await eerdereCorrespondentie(actie, klantVoorCorrespondentie, rawContract?.bronEmailId ?? null, db, {
      voorkeurOnderwerp: INDEXATIE_SOORTEN.includes(actie.soort) ? /index(atie|ering|ex)|inflatie|tarie(f|ven)/i : undefined,
    });
    const ontvanger = uitThread
      ? { naam: uitThread.naam, email: uitThread.email, rol: null }
      : defaultRecipient(actie, { financieel: INDEXATIE_SOORTEN.includes(actie.soort), fallback: correspondentie.laatsteAfzender });
    // Bij tarief-/indexatievragen het actuele CBS-cijfer (reeks 7112) meegeven als onderbouwing.
    const wilCbs = ["indexatie_aanvragen", "indexatie_voorstellen", "verlenging_uitvragen", "einde_beoordelen"].includes(actie.soort);
    // Het jaar van de actie (uit de dedupe-sleutel) en het CBS-kwartaal dat het contract voorschrijft.
    // Het jaar komt uit de sleutel van de aanvraag: vooraf het jaar vóór het indexatiemoment, ook als de mail pas na dat
    // moment wordt opgesteld (B-051); achteraf het jaar van de aanvraag.
    const referentie = contract ? indexatieReferentieVoorActie(contract, actie.dedupeKey, todayIso()) : null;
    const cbsJaar = actie.soort === "indexatie_aanvragen" && referentie ? referentie.jaar : Number(actie.dedupeKey?.match(/:(\d{4})(?::|$)/)?.[1] ?? todayIso().slice(0, 4));
    const kwartaal = indexatieKwartaalVan(contract);
    const cbsCijfer = wilCbs ? await cbsIndexcijfer(cbsJaar, kwartaal) : null;
    if (actie.soort === "indexatie_aanvragen" && contract?.indexatieWijze === "achteraf_correctie" && !cbsCijfer) {
      return {
        ok: false,
        message: `Het CBS-cijfer voor ${cbsJaar} (reeks 7112, ${kwartaal}e kwartaal) is nog niet gepubliceerd of niet bereikbaar. Het indexatieverzoek kan pas worden opgesteld als dat cijfer beschikbaar is; probeer het later opnieuw.`,
      };
    }
    const huidigTarief = actie.inzet?.tarief !== null && actie.inzet?.tarief !== undefined ? Number(actie.inzet.tarief) : null;
    const nieuwTarief = actie.soort === "indexatie_voorstellen" ? voorgesteldTarief(huidigTarief, cbsPercentage(cbsCijfer)) : null;
    const draft = await generateDraftEmail(
      {
        soort: actie.soort,
        actieTitel: actie.titel,
        actieOmschrijving: toelichtingVoorWeergave(actie.omschrijving, todayIso()),
        afzender: { naam: user.naam ?? user.email, email: user.email },
        ontvanger,
        klant: actie.inzet?.klant?.naam ?? actie.contract?.klant?.naam ?? null,
        project: actie.inzet?.project?.naam ?? null,
        medewerkers,
        functie: actie.inzet?.functie ?? null,
        contractnummer: contract?.nummer ?? actie.inzet?.contractnummerTekst ?? null,
        startdatum: actie.inzet?.startdatum ? fmtDateShort(actie.inzet.startdatum) : null,
        einddatum: actie.inzet?.einddatum ? fmtDateShort(actie.inzet.einddatum) : null,
        einddatumType: actie.inzet?.einddatumType ?? null,
        tarief: actie.inzet?.tarief ?? null,
        opzegtermijnDagen: contract?.opzegtermijnDagen ?? null,
        indexatie: contract?.indexatie ?? null,
        indexatieMoment: contract?.indexatieMoment ?? null,
        indexatieToelichting: contract?.indexatieToelichting ?? null,
        verlengingAfspraak: contract?.verlengingAfspraak ?? null,
        extraInstructie,
        cbs: cbsTekst(cbsCijfer),
        tariefVoorstel: nieuwTarief !== null ? `€ ${nieuwTarief.toFixed(2)} per uur (nu € ${huidigTarief!.toFixed(2)})` : null,
        correspondentie: correspondentie.tekst,
        dagdeel: dagdeel(),
      },
      { instructies: stijl.stijlInstructies, handtekening: stijl.handtekening, voorbeelden: voorbeelden.map((v) => ({ titel: v.titel, tekst: v.tekst })) },
    );
    await db.insert(emailsUit).values({
      actieId,
      inzetId: actie.inzetId,
      aan: ontvanger?.email ?? "",
      cc: settings.standaardCc || null,
      onderwerp: draft.onderwerp,
      body: draft.body,
      status: "concept",
      aangemaaktDoorUserId: user.id,
    });
    await db.update(acties).set({ status: "conceptmail_klaar" }).where(and(eq(acties.id, actieId), eq(acties.status, "open")));
    revalidate(actieId);
    return { ok: true, message: "Concept gegenereerd" };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

const SaveSchema = z.object({
  id: z.string().uuid(),
  actieId: z.string().uuid(),
  aan: z.string().trim(),
  cc: z.string().trim(),
  onderwerp: z.string().trim().min(1),
  body: z.string().min(1),
  bewaarStijl: z.string().optional(),
  mode: z.enum(["save", "outlook", "send"]),
});

const AL_VERSTUURD = "Deze mail is al verstuurd en wordt niet nog eens verstuurd. Maak zo nodig een nieuw concept (bijvoorbeeld een herinnering).";

function splitAddresses(s: string): string[] {
  return s
    .split(/[,;\s]+/)
    .map((a) => a.trim())
    .filter((a) => a.includes("@"));
}

export async function saveConcept(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = SaveSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const d = parsed.data;
  const mail = await db.query.emailsUit.findFirst({ where: eq(emailsUit.id, d.id) });
  if (!mail) return { ok: false, message: "Concept niet gevonden" };
  // Een verstuurde mail is geen concept meer: niet bewerken en zeker niet nog eens versturen (dubbelklik, terugknop; B-050).
  if (mail.status === "verstuurd") return { ok: false, message: AL_VERSTUURD };

  // Andere ontvanger gekozen (een bekend contact): de aanhef wisselt mee als die nog de vorige naam heeft.
  const aanhef = await aanhefVoorNieuweOntvanger(d.actieId, mail.aan, d.aan, d.body);
  d.body = aanhef.body;
  await db.update(emailsUit).set({ aan: d.aan, cc: d.cc || null, onderwerp: d.onderwerp, body: d.body }).where(eq(emailsUit.id, d.id));

  if (d.bewaarStijl === "on") {
    const actie = await db.query.acties.findFirst({ where: eq(acties.id, d.actieId) });
    const soort = actie ? stijlSoort(actie.soort) : "algemeen";
    await db.insert(stijlVoorbeelden).values({ titel: d.onderwerp, tekst: d.body, soort, bron: "bewerkt_concept" });
  }

  if (d.mode === "save") {
    revalidate(d.actieId);
    return { ok: true, message: aanhef.aangepast ? `Opgeslagen (aanhef aangepast: ${aanhef.aangepast})` : "Opgeslagen" };
  }

  if (!graphConfigured()) return { ok: false, message: "Microsoft Graph is niet geconfigureerd; concept is wel opgeslagen." };
  const to = splitAddresses(d.aan);
  if (to.length === 0) return { ok: false, message: "Vul een ontvanger in" };
  const mailbox = user.mailboxUpn ?? user.email;
  // Tevredenheidsuitnodiging: antwoorden ("ik ben niet de juiste persoon") gaan naar de afzender én de gedeelde
  // mailbox, zodat de mailbox ze kan lezen en bijhouden; de communicatie zelf blijft bij de afzender.
  const actieSoort = (await db.query.acties.findFirst({ where: eq(acties.id, d.actieId), columns: { soort: true } }))?.soort ?? "";
  const isTevredenheid = TEVREDENHEID.includes(actieSoort);
  const replyTo = isTevredenheid && process.env.GRAPH_SHARED_MAILBOX ? [mailbox, sharedMailbox()] : undefined;
  try {
    if (d.mode === "outlook") {
      const draft = await createDraft(mailbox, { to, cc: splitAddresses(d.cc), subject: d.onderwerp, bodyText: d.body, replyTo });
      if (isTevredenheid) await enqueteNaVersturen(d.actieId, { aan: to, onderwerp: d.onderwerp, verstuurd: false, internDomein: internDomein() });
      await db.update(emailsUit).set({ status: "in_outlook", outlookDraftId: draft.id, outlookMailbox: mailbox, definitieveBody: d.body }).where(eq(emailsUit.id, d.id));
      await db.insert(auditLog).values({ userId: user.id, actie: "mail.outlook_concept", entiteit: "email_uit", entiteitId: d.id, details: { mailbox } });
      revalidate(d.actieId);
      return { ok: true, message: `Concept staat in de map Concepten van ${mailbox}` };
    }
    // Eerst het concept "claimen" (in één voorwaardelijke update), dan pas versturen: van twee gelijktijdige klikken
    // verstuurt er maar één (B-050). Mislukt het versturen, dan wordt het weer een concept.
    const geclaimd = await db
      .update(emailsUit)
      .set({ status: "verstuurd" })
      .where(and(eq(emailsUit.id, d.id), inArray(emailsUit.status, ["concept", "in_outlook"])))
      .returning({ id: emailsUit.id });
    if (geclaimd.length === 0) return { ok: false, message: AL_VERSTUURD };
    try {
      await sendMail(mailbox, { to, cc: splitAddresses(d.cc), subject: d.onderwerp, bodyText: d.body, replyTo });
    } catch (err) {
      await db.update(emailsUit).set({ status: mail.status }).where(eq(emailsUit.id, d.id));
      throw err;
    }
    // Opvolging: zonder reactie binnen N dagen komt de actie terug als "op te volgen".
    const settings = await getSettings();
    await verzendingVastleggen({ actieId: d.actieId, mailId: d.id, aan: to, onderwerp: d.onderwerp, opvolgenNaDagen: settings.opvolgenNaDagen, mailbox, body: d.body, internDomein: internDomein() });
    await db.insert(auditLog).values({ userId: user.id, actie: "mail.verstuurd", entiteit: "email_uit", entiteitId: d.id, details: { to, mailbox } });
    revalidate(d.actieId);
    return { ok: true, message: `Verstuurd vanuit ${mailbox}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * De gebruiker heeft de mail zelf vanuit Outlook verstuurd: na "Als concept in mijn Outlook", of (zonder mailkoppeling)
 * na opslaan en de tekst kopiëren. Legt dat vast zoals bij direct versturen (concept en actie op verstuurd,
 * opvolgdatum; bij een tevredenheidsactie ook de uitnodiging). Zonder deze stap zou de app de mail nooit opvolgen.
 */
export async function markeerVerstuurdVanuitOutlook(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const mailId = String(formData.get("id") ?? "");
  const mail = mailId ? await db.query.emailsUit.findFirst({ where: eq(emailsUit.id, mailId) }) : null;
  if (!mail || !mail.actieId) return { ok: false, message: "Concept niet gevonden" };
  if (mail.status !== "in_outlook" && mail.status !== "concept") return { ok: false, message: "Deze mail is al als verstuurd vastgelegd" };
  const to = splitAddresses(mail.aan);
  if (to.length === 0) return { ok: false, message: "Het concept heeft geen ontvanger" };
  const settings = await getSettings();
  await verzendingVastleggen({
    actieId: mail.actieId,
    mailId: mail.id,
    aan: to,
    onderwerp: mail.onderwerp,
    opvolgenNaDagen: settings.opvolgenNaDagen,
    body: mail.definitieveBody ?? mail.body,
    internDomein: internDomein(),
  });
  await db.insert(auditLog).values({ userId: user.id, actie: "mail.verstuurd_via_outlook", entiteit: "email_uit", entiteitId: mail.id, details: { to, mailbox: mail.outlookMailbox } });
  revalidate(mail.actieId);
  revalidatePath("/tevredenheid");
  return { ok: true, message: "Vastgelegd als verstuurd" };
}

/** Aanhef aanpassen als het Aan-adres naar een ander bekend contact van de klant is gewijzigd. */
async function aanhefVoorNieuweOntvanger(actieId: string, oudAan: string, nieuwAan: string, body: string): Promise<{ body: string; aangepast: string | null }> {
  const oud = splitAddresses(oudAan)[0]?.toLowerCase();
  const nieuw = splitAddresses(nieuwAan)[0]?.toLowerCase();
  if (!oud || !nieuw || oud === nieuw) return { body, aangepast: null };
  const actie = await db.query.acties.findFirst({
    where: eq(acties.id, actieId),
    columns: { klantId: true },
    with: { inzet: { columns: { klantId: true } }, contract: { columns: { klantId: true } } },
  });
  const klantId = actie?.inzet?.klantId ?? actie?.contract?.klantId ?? actie?.klantId ?? null;
  if (!klantId) return { body, aangepast: null };
  const contacten = await db.query.contactpersonen.findMany({ where: eq(contactpersonen.klantId, klantId) });
  const vorige = contacten.find((c) => c.email?.toLowerCase() === oud);
  const volgende = contacten.find((c) => c.email?.toLowerCase() === nieuw);
  if (!vorige || !volgende) return { body, aangepast: null };
  const aangepast = pasAanhefAan(body, vorige.naam, volgende.naam);
  return aangepast === body ? { body, aangepast: null } : { body: aangepast, aangepast: aangepast.split("\n")[0] };
}
