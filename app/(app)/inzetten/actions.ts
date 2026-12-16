"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { auditLog, contracten, inzetten, einddatumType, klanten, projecten } from "@/lib/db/schema";
import { and, inArray } from "drizzle-orm";
import { OUDE_STATUSSEN } from "@/lib/inzetten/fase";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/current-user";
import { gebruikersFout } from "@/lib/foutmelding";
import { fmtDateShort, fmtMoney, parseBedrag, todayIso } from "@/lib/format";
import { besluitEindeInzet, EindeBesluitSchema } from "@/lib/inzetten/einde";
import { verwijderInzet } from "@/lib/inzetten/verwijder";
import { matchMedewerker, vindOfMaakMedewerker } from "@/lib/review/medewerker";
import { legLooptijdVast } from "@/lib/inzetten/looptijd";
import { zetZonderToeslag } from "@/lib/inzetten/toeslag-db";
import { beginregelVolgtStart, legTariefVast, loopTariefNa, TariefVerlagingFout, trekTariefregelIn, verbeterTariefregel } from "@/lib/inzetten/tarieven";
import { bedragVeld, formulierMelding, waardenUit, type VeldLabels } from "@/lib/formulier-meldingen";

const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable());

const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable();

const optionalUuid = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .pipe(z.string().uuid().nullable());

/**
 * Geen tarief: dat wijzigt alleen via "Tarief wijzigen" (`wijzigTarief`), dus via de historie (B1). Een `tarief` of
 * `tariefGeldigVanaf` uit een oud, nog openstaand formulier wordt genegeerd.
 *
 * Geen status: die wordt uitgerekend uit de datums (A2). Een `status` uit een oud, nog openstaand formulier wordt
 * genegeerd; beëindigen gaat via "Einde of verlenging vastleggen".
 */
const InzetUpdateSchema = z.object({
  id: z.string().uuid(),
  startdatum: optionalDate,
  einddatum: optionalDate,
  einddatumType: z.enum(einddatumType.enumValues),
  functie: optionalText,
  inzetOmvang: optionalText,
  actiehouderUserId: optionalUuid,
  contactpersoonId: optionalUuid,
  enqueteContactpersoonId: optionalUuid.optional(),
  leidinggevende: optionalText,
  contractnummerTekst: optionalText,
  notities: optionalText,
  // Een niet-aangevinkt vakje ontbreekt in de formulierdata: het veld moet dus optioneel zijn.
  startdatumVoorlopig: z.literal("on").optional().transform((v) => v === "on"),
  tariefOpslag: z
    .string()
    .trim()
    .transform((v) => parseBedrag(v))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 10000), "Ongeldige opslag"),
  tariefOpslagToelichting: optionalText,
  klantId: optionalUuid.optional(),
  projectId: optionalUuid.optional(),
  nieuwProject: optionalText.optional(),
});

/** `waarden`: bij een fout de ingevulde invoer, zodat het formulier die terugzet in plaats van te legen (B-104). */
export type ActionState = { ok: boolean; message?: string; waarden?: Record<string, string> } | null;

/** Veldnamen zoals ze op het inzetformulier staan. */
const INZET_LABELS: VeldLabels = {
  startdatum: "Startdatum",
  einddatum: "Einddatum",
  einddatumType: "Soort einddatum",
  functie: "Functie",
  inzetOmvang: "Omvang",
  actiehouderUserId: "Actiehouder",
  contactpersoonId: "Contactpersoon klant",
  enqueteContactpersoonId: "Projectleider",
  leidinggevende: "Leidinggevende bij klant",
  contractnummerTekst: "Contractnummer (tekst)",
  notities: "Notities",
  tariefOpslag: { label: "Waarvan opslag", hint: "vul een bedrag in, bijvoorbeeld 4,50, of laat het leeg" },
  tariefOpslagToelichting: "Toelichting opslag",
  klantId: "Klant",
  projectId: "Project",
  nieuwProject: "Nieuw project",
};

export async function updateInzet(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const raw = Object.fromEntries(formData.entries());
  const parsed = InzetUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: formulierMelding(parsed.error, INZET_LABELS), waarden: waardenUit(formData) };
  }
  const data = parsed.data;
  // Einddatum vóór startdatum is geen geldige looptijd (B-081).
  if (data.einddatumType === "vast" && data.einddatum && data.startdatum && data.einddatum < data.startdatum) {
    return { ok: false, message: "De einddatum ligt vóór de startdatum.", waarden: waardenUit(formData) };
  }
  const current = await db.query.inzetten.findFirst({ where: eq(inzetten.id, data.id) });
  if (!current) return { ok: false, message: "Inzet niet gevonden" };

  await db.transaction(async (tx) => {
    const klantId = data.klantId === undefined ? current.klantId : data.klantId;
    let projectId = data.projectId === undefined ? current.projectId : data.projectId;
    if (data.nieuwProject && klantId) {
      const bestaand = (await tx.query.projecten.findMany({ where: eq(projecten.klantId, klantId) })).find((p) => p.naam.toLowerCase() === data.nieuwProject!.toLowerCase());
      projectId = bestaand?.id ?? (await tx.insert(projecten).values({ klantId, naam: data.nieuwProject }).returning())[0].id;
    } else if (projectId && klantId) {
      // Een project van een andere klant hoort niet bij deze inzet.
      const p = await tx.query.projecten.findFirst({ where: and(eq(projecten.id, projectId), eq(projecten.klantId, klantId)) });
      if (!p) projectId = null;
    }
    await tx
      .update(inzetten)
      .set({
        klantId,
        projectId,
        contactpersoonId: klantId === current.klantId ? data.contactpersoonId : null,
        enqueteContactpersoonId: klantId === current.klantId ? (data.enqueteContactpersoonId === undefined ? current.enqueteContactpersoonId : data.enqueteContactpersoonId) : null,
        startdatum: data.startdatum,
        startdatumVoorlopig: data.startdatumVoorlopig,
        tariefOpslag: data.tariefOpslag === null ? null : data.tariefOpslag.toFixed(2),
        tariefOpslagToelichting: data.tariefOpslagToelichting,
        einddatum: data.einddatumType === "vast" ? data.einddatum : null,
        einddatumType: data.einddatumType,
        functie: data.functie,
        inzetOmvang: data.inzetOmvang,
        actiehouderUserId: data.actiehouderUserId,
        leidinggevende: data.leidinggevende,
        contractnummerTekst: data.contractnummerTekst,
        notities: data.notities,
      })
      .where(eq(inzetten.id, data.id));
    // Startdatum vervroegd: de beginregel van het tarief schuift mee (het bedrag blijft).
    await beginregelVolgtStart(tx, data.id, current.startdatum);
    // Einddatum gewijzigd: de vorige looptijd blijft in de tijdlijn staan.
    await legLooptijdVast(tx, data.id, current, { bron: "Inzetformulier", userId: user.id });

    await tx.insert(auditLog).values({
      userId: user.id,
      actie: "inzet.update",
      entiteit: "inzet",
      entiteitId: data.id,
      details: { van: current, naar: data },
    });
  });

  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${data.id}`);
  revalidatePath("/medewerkers/[id]", "page");
  revalidatePath("/");
  // Andere klant gekozen terwijl het gekoppelde contract bij de vorige klant hoort: niet stil laten staan (B-101).
  const nieuweKlantId = data.klantId === undefined ? current.klantId : data.klantId;
  if (nieuweKlantId !== current.klantId && current.contractId) {
    const contract = await db.query.contracten.findFirst({ where: eq(contracten.id, current.contractId), with: { klant: true } });
    if (contract?.klantId && contract.klantId !== nieuweKlantId) {
      return { ok: true, message: `Opgeslagen. Let op: het gekoppelde contract ${contract.nummer ?? ""} hoort bij ${contract.klant?.naam ?? "een andere klant"}. Controleer of dat nog klopt; contactpersoon en projectleider zijn leeggemaakt.`.replace("  ", " ") };
    }
  }
  return { ok: true, message: "Opgeslagen" };
}

/**
 * "Klopt zo" bij een inzet die nog op een oude status ("In contact", "Verlengen") stond: de opgeslagen status wordt
 * actief, zodat de inzet uit de lijst "nalopen" verdwijnt. De fase blijft uit de datums volgen. Alleen als de inzet nog
 * op zo'n oude status staat (een intussen beëindigde inzet blijft zoals hij is).
 */
export async function bevestigOudeStatus(input: { id: string }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(input?.id).success) return { ok: false, message: "Onbekende inzet." };
  const huidig = await db.query.inzetten.findFirst({ where: eq(inzetten.id, input.id), columns: { id: true, status: true } });
  const [bijgewerkt] = await db
    .update(inzetten)
    .set({ status: "actief" })
    .where(and(eq(inzetten.id, input.id), inArray(inzetten.status, [...OUDE_STATUSSEN])))
    .returning({ id: inzetten.id });
  if (!bijgewerkt) return { ok: false, message: "Deze inzet staat niet (meer) op een oude status; er is niets gewijzigd." };
  await db.insert(auditLog).values({
    userId: user.id,
    actie: "inzet.oude_status_klopt",
    entiteit: "inzet",
    entiteitId: input.id,
    details: { van: huidig?.status ?? null, naar: "actief" },
  });
  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${input.id}`);
  return { ok: true, message: "Vastgelegd: klopt zo." };
}

/** Besluit over het einde van een inzet (beëindigen/verlengen), optioneel gevolgd door een conceptmail. */
export async function besluitEinde(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const raw = {
    inzetId: formData.get("inzetId"),
    besluit: formData.get("besluit"),
    datum: String(formData.get("datum") ?? "").trim() || null,
    einddatumType: String(formData.get("einddatumType") ?? "").trim() || undefined,
    mail: String(formData.get("mail") ?? "geen"),
    actieId: String(formData.get("actieId") ?? "").trim() || null,
  };
  const parsed = EindeBesluitSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join(" ") };
  let result: Awaited<ReturnType<typeof besluitEindeInzet>>;
  try {
    result = await besluitEindeInzet(parsed.data, user.id);
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inzet-actie mislukt") };
  }
  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${result.inzetId}`);
  revalidatePath("/acties");
  revalidatePath("/");
  if (result.mailActieId) redirect(`/acties/${result.mailActieId}/mail?doel=${parsed.data.mail}`);
  return { ok: true, message: "Besluit vastgelegd." };
}

/** Verwijdert een inzet definitief (bv. een per ongeluk dubbel aangemaakte) en gaat terug naar de medewerker. */
export async function deleteInzet(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return { ok: false, message: "Onbekende inzet." };
  let medewerkerId: string;
  try {
    const r = await verwijderInzet(id, user.id, db, { projectOpruimen: formData.get("projectOpruimen") === "on" });
    medewerkerId = r.medewerkerId;
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Inzet-actie mislukt") };
  }
  revalidatePath("/inzetten");
  revalidatePath(`/medewerkers/${medewerkerId}`);
  revalidatePath("/acties");
  revalidatePath("/facturatie");
  revalidatePath("/");
  redirect(`/medewerkers/${medewerkerId}`);
}

const isoDatum = (verplicht: boolean) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => (v === null ? !verplicht : bestaandeDatum(v)), { message: "Vul een geldige datum in." });

/** Een datum die echt bestaat (30 februari niet) en binnen een redelijk bereik ligt. */
function bestaandeDatum(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < "1990-01-01" || v > "2100-12-31") return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const NieuweInzetSchema = z
  .object({
    medewerker: z.string().trim().min(1).max(200),
    klantId: z.string().trim().uuid(),
    startdatum: isoDatum(true),
    tarief: bedragVeld({ verplicht: true, min: 0.01 }),
    einddatumType: z.enum(einddatumType.enumValues),
    einddatum: isoDatum(false),
    functie: optionalText.optional(),
    projectId: optionalUuid.optional(),
    nieuwProject: optionalText.optional(),
  })
  .superRefine((d, ctx) => {
    if (d.einddatumType === "vast" && !d.einddatum) ctx.addIssue({ code: "custom", path: ["einddatum"], message: "Vul de einddatum in, of kies 'Tot einde opdracht' of 'N.t.b.'." });
    if (d.einddatumType === "vast" && d.einddatum && d.startdatum && d.einddatum < d.startdatum) ctx.addIssue({ code: "custom", path: ["einddatum"], message: "De einddatum ligt vóór de startdatum." });
  });

const NIEUWE_INZET_LABELS: VeldLabels = {
  medewerker: "Medewerker",
  klantId: "Klant",
  startdatum: "Startdatum",
  tarief: { label: "Uurtarief", hint: "vul een bedrag in, bijvoorbeeld 95,50" },
  einddatumType: "Einde",
  einddatum: "Einddatum",
  functie: "Functie",
  projectId: "Project",
  nieuwProject: "Nieuw project",
};

export type NieuweInzetState = ActionState;

/** Nieuwe inzet zonder mail (R11): maakt zo nodig de medewerker en het project aan en schrijft het begintarief in de historie. */
export async function createInzet(_prev: NieuweInzetState, formData: FormData): Promise<NieuweInzetState> {
  const user = await requireUser();
  const waarden = waardenUit(formData);
  const parsed = NieuweInzetSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, NIEUWE_INZET_LABELS), waarden };
  const d = parsed.data;
  const klant = await db.query.klanten.findFirst({ where: eq(klanten.id, d.klantId) });
  if (!klant) return { ok: false, message: "Klant: deze klant bestaat niet (meer); kies een klant uit de lijst.", waarden };

  let inzetId: string;
  try {
    inzetId = await db.transaction(async (tx) => {
      // Zelfde regels als bij goedkeuren in de Inbox (B-065, B-070): alleen een sterke, eenduidige treffer
      // ("W. Terpstra" = "Walter Terpstra") is dezelfde persoon; anders dezelfde volledige naam of een nieuwe medewerker.
      const match = matchMedewerker(d.medewerker, await tx.query.medewerkers.findMany({ columns: { id: true, naam: true, actief: true } }));
      const medewerker = match.medewerkerId ? { id: match.medewerkerId, nieuw: false } : await vindOfMaakMedewerker(tx, d.medewerker, { functie: d.functie ?? null });
      let projectId: string | null = null;
      if (d.nieuwProject) {
        const bestaand = (await tx.query.projecten.findMany({ where: eq(projecten.klantId, klant.id) })).find((p) => p.naam.toLowerCase() === d.nieuwProject!.toLowerCase());
        projectId = bestaand?.id ?? (await tx.insert(projecten).values({ klantId: klant.id, naam: d.nieuwProject }).returning())[0].id;
      } else if (d.projectId) {
        const p = await tx.query.projecten.findFirst({ where: and(eq(projecten.id, d.projectId), eq(projecten.klantId, klant.id)) });
        projectId = p?.id ?? null;
      }
      const [inzet] = await tx
        .insert(inzetten)
        .values({
          medewerkerId: medewerker.id,
          klantId: klant.id,
          projectId,
          functie: d.functie ?? null,
          startdatum: d.startdatum,
          einddatumType: d.einddatumType,
          einddatum: d.einddatumType === "vast" ? d.einddatum : null,
          status: "actief",
        })
        .returning();
      await legLooptijdVast(tx, inzet.id, null, { bron: "Nieuwe inzet", userId: user.id });
      // Het begintarief wordt de beginregel van de historie; het tarief op de inzet volgt daaruit (B1).
      await legTariefVast(tx, {
        inzetId: inzet.id,
        bedrag: d.tarief!,
        geldigVanaf: d.startdatum!,
        reden: "initieel",
        bron: `Nieuwe inzet door ${user.naam ?? user.email}`,
        functie: d.functie ?? null,
        today: todayIso(),
        verlagingAkkoord: true,
      });
      await tx.insert(auditLog).values({ userId: user.id, actie: "inzet.create", entiteit: "inzet", entiteitId: inzet.id, details: { ...d, medewerkerId: medewerker.id, nieuweMedewerker: medewerker.nieuw } });
      return inzet.id;
    });
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Nieuwe inzet mislukt"), waarden };
  }
  revalidatePath("/inzetten");
  revalidatePath("/medewerkers/[id]", "page");
  revalidatePath("/");
  redirect(`/inzetten/${inzetId}`);
}

// ---------------------------------------------------------------------------
// Tarief via de historie (B1): de enige weg om het tarief van een inzet te wijzigen.
// ---------------------------------------------------------------------------

/** Redenen in gewone woorden (zie het venster); opgeslagen als de bestaande waarden van `tarief_reden`. */
const TARIEF_REDENEN = ["indexatie", "verlenging", "handmatig"] as const;

const TariefWijzigenSchema = z.object({
  inzetId: z.string().uuid(),
  bedrag: bedragVeld({ verplicht: true, min: 0.01 }),
  geldigVanaf: isoDatum(true),
  reden: z.enum(TARIEF_REDENEN),
  toelichting: optionalText.optional(),
  verlagingAkkoord: z.literal("on").optional().transform((v) => v === "on"),
});

const TARIEF_LABELS: VeldLabels = {
  bedrag: { label: "Nieuw tarief", hint: "vul een bedrag groter dan 0 en kleiner dan 10.000 in, bijvoorbeeld 95,50" },
  geldigVanaf: "Ingangsdatum",
  reden: "Reden",
  toelichting: "Toelichting",
};

/** `verlaging`: het tarief zou omlaag gaan zonder vinkje; het venster toont dan het vinkje. */
export type TariefActieState = (ActionState & { verlaging?: boolean }) | null;

function tariefPaden(inzetId: string) {
  revalidatePath("/inzetten");
  revalidatePath(`/inzetten/${inzetId}`);
  revalidatePath("/medewerkers/[id]", "page");
  revalidatePath("/facturatie");
  revalidatePath("/");
}

/**
 * "Tarief wijzigen" op de inzetpagina: nieuw bedrag, ingangsdatum, reden en toelichting. Via `legTariefVast`: een datum
 * in de toekomst is gepland, een datum vóór de start wordt begrensd, dezelfde datum als een bestaande regel verbetert
 * die regel, en een lager tarief dan op die datum gold alleen met het vinkje (de server weigert het anders).
 */
export async function wijzigTarief(_prev: TariefActieState, formData: FormData): Promise<TariefActieState> {
  const user = await requireUser();
  const waarden = waardenUit(formData);
  const parsed = TariefWijzigenSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, TARIEF_LABELS), waarden };
  const d = parsed.data;
  const today = todayIso();
  const door = user.naam ?? user.email;
  let r: Awaited<ReturnType<typeof legTariefVast>>;
  try {
    r = await db.transaction(async (tx) => {
      const inzet = await tx.query.inzetten.findFirst({ where: eq(inzetten.id, d.inzetId), columns: { id: true, functie: true, tarief: true, tariefGeldigVanaf: true } });
      if (!inzet) throw new Error("Deze inzet bestaat niet (meer).");
      const res = await legTariefVast(tx, {
        inzetId: d.inzetId,
        bedrag: d.bedrag!,
        geldigVanaf: d.geldigVanaf!,
        reden: d.reden,
        bron: `Gewijzigd door ${door}${d.toelichting ? `: ${d.toelichting}` : ""}`,
        functie: inzet.functie,
        today,
        verlagingAkkoord: d.verlagingAkkoord,
        zelfdeDatum: "verbeter",
        door: d.toelichting ? `${door} (${d.toelichting})` : door,
      });
      await tx.insert(auditLog).values({
        userId: user.id,
        actie: "tarief.gewijzigd",
        entiteit: "inzet",
        entiteitId: d.inzetId,
        details: {
          bedrag: d.bedrag!.toFixed(2),
          gevraagdPer: d.geldigVanaf,
          geldigVanaf: res.geldigVanaf,
          reden: d.reden,
          toelichting: d.toelichting ?? null,
          resultaat: res.resultaat,
          verbeterd: res.vervangen,
          begrensdOpStart: res.begrensdOpStart,
          verlagingAkkoord: d.verlagingAkkoord,
          tariefOpInzetVoor: { bedrag: inzet.tarief, geldigVanaf: inzet.tariefGeldigVanaf },
        },
      });
      return res;
    });
  } catch (err) {
    if (err instanceof TariefVerlagingFout) return { ok: false, message: err.message, waarden, verlaging: true };
    return { ok: false, message: gebruikersFout(err, "Tarief wijzigen mislukt"), waarden };
  }
  tariefPaden(d.inzetId);
  const bedrag = fmtMoney(d.bedrag!);
  const delen = [
    r.resultaat === "gepland"
      ? `Gepland: ${bedrag} vanaf ${fmtDateShort(r.geldigVanaf)}. Tot dan blijft het huidige tarief gelden.`
      : r.resultaat === "historie"
        ? `${bedrag} per ${fmtDateShort(r.geldigVanaf)} staat in de historie. Er geldt al een nieuwer tarief, dus het huidige tarief blijft.`
        : r.resultaat === "ongewijzigd"
          ? `${bedrag} per ${fmtDateShort(r.geldigVanaf)} stond er al; er is niets gewijzigd.`
          : `Vastgelegd: ${bedrag} per uur vanaf ${fmtDateShort(r.geldigVanaf)}.`,
    r.verbeterd ? `De regel van ${fmtDateShort(r.geldigVanaf)} is verbeterd (was ${fmtMoney(r.vervangen!.bedrag)}).` : null,
    r.begrensdOpStart ? `De ingangsdatum lag vóór de start van de inzet en is ${fmtDateShort(r.geldigVanaf)} geworden.` : null,
    r.afwijking ? "Let op: het tarief op de inzet klopte al niet met de historie en is niet aangepast. Kies bij het tarief welke klopt." : null,
  ];
  return { ok: true, message: delen.filter(Boolean).join(" ") };
}

const RegelVerbeterenSchema = z.object({
  inzetId: z.string().uuid(),
  regelId: z.string().uuid(),
  bedrag: bedragVeld({ verplicht: true, min: 0.01 }),
  geldigVanaf: isoDatum(true),
  verlagingAkkoord: z.literal("on").optional().transform((v) => v === "on"),
});

const REGEL_LABELS: VeldLabels = {
  bedrag: { label: "Bedrag", hint: "vul een bedrag groter dan 0 en kleiner dan 10.000 in, bijvoorbeeld 95,50" },
  geldigVanaf: "Datum",
};

/** "Verbeteren" bij een regel in de tariefhistorie: bedrag en/of datum herstellen (typefout). Met audit-log. */
export async function verbeterTarief(_prev: TariefActieState, formData: FormData): Promise<TariefActieState> {
  const user = await requireUser();
  const waarden = waardenUit(formData);
  const parsed = RegelVerbeterenSchema.safeParse(waarden);
  if (!parsed.success) return { ok: false, message: formulierMelding(parsed.error, REGEL_LABELS), waarden };
  const d = parsed.data;
  let r: Awaited<ReturnType<typeof verbeterTariefregel>>;
  try {
    r = await db.transaction(async (tx) => {
      const res = await verbeterTariefregel(tx, {
        regelId: d.regelId,
        inzetId: d.inzetId,
        bedrag: d.bedrag!,
        geldigVanaf: d.geldigVanaf!,
        today: todayIso(),
        verlagingAkkoord: d.verlagingAkkoord,
        door: user.naam ?? user.email,
      });
      if (res.van.bedrag !== res.naar.bedrag || res.van.geldigVanaf !== res.naar.geldigVanaf) {
        await tx.insert(auditLog).values({ userId: user.id, actie: "tarief.regel_verbeterd", entiteit: "inzet", entiteitId: d.inzetId, details: { regelId: d.regelId, van: res.van, naar: res.naar, verlagingAkkoord: d.verlagingAkkoord } });
      }
      return res;
    });
  } catch (err) {
    if (err instanceof TariefVerlagingFout) return { ok: false, message: err.message, waarden, verlaging: true };
    return { ok: false, message: gebruikersFout(err, "Verbeteren mislukt"), waarden };
  }
  tariefPaden(d.inzetId);
  if (r.van.bedrag === r.naar.bedrag && r.van.geldigVanaf === r.naar.geldigVanaf) return { ok: true, message: "Niets gewijzigd." };
  return {
    ok: true,
    message: [
      `Verbeterd: ${fmtMoney(r.van.bedrag)} per ${fmtDateShort(r.van.geldigVanaf)} is nu ${fmtMoney(r.naar.bedrag)} per ${fmtDateShort(r.naar.geldigVanaf)}.`,
      r.begrensdOpStart ? "De datum lag vóór de start van de inzet en is begrensd op de startdatum." : null,
      r.afwijking ? "Let op: het tarief op de inzet klopte al niet met de historie en is niet aangepast." : null,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** "Intrekken" bij een gepland tarief (ingangsdatum na vandaag). Met audit-log. */
export async function trekTariefIn(input: { inzetId: string; regelId: string }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(input?.inzetId).success || !z.string().uuid().safeParse(input?.regelId).success) return { ok: false, message: "Onbekende tariefregel." };
  try {
    const r = await db.transaction(async (tx) => {
      const res = await trekTariefregelIn(tx, { regelId: input.regelId, inzetId: input.inzetId, today: todayIso() });
      await tx.insert(auditLog).values({ userId: user.id, actie: "tarief.regel_ingetrokken", entiteit: "inzet", entiteitId: input.inzetId, details: { regelId: input.regelId, ...res.ingetrokken } });
      return res;
    });
    tariefPaden(input.inzetId);
    return { ok: true, message: `Ingetrokken: ${fmtMoney(r.ingetrokken.bedrag)} vanaf ${fmtDateShort(r.ingetrokken.geldigVanaf)} gaat niet in.` };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Intrekken mislukt") };
  }
}

/**
 * Vinkje "Zonder ICT-toeslag (geen apparatuur)" op de inzetpagina. Het tarief gaat per de gekozen datum met de toeslag
 * omlaag of weer omhoog, via de tariefhistorie; al geplande tarieven gaan mee. Met audit-log.
 */
export async function zetToeslag(input: { inzetId: string; zonder: boolean; per: string }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(input?.inzetId).success || typeof input?.zonder !== "boolean") return { ok: false, message: "Onbekende inzet." };
  if (typeof input.per !== "string" || !bestaandeDatum(input.per)) return { ok: false, message: "Vul een geldige datum in." };
  // Niet vooruit: de inzet zou dan al "zonder toeslag" heten terwijl het tarief nog het tarief met toeslag is.
  if (input.per > todayIso()) return { ok: false, message: "Kies vandaag of een eerdere datum. Gaat het pas later in, leg het dan op die dag vast." };
  const door = user.naam ?? user.email;
  try {
    const r = await db.transaction(async (tx) => {
      const res = await zetZonderToeslag(tx, { inzetId: input.inzetId, zonder: input.zonder, per: input.per, today: todayIso(), door });
      if (res.gewijzigd) {
        await tx.insert(auditLog).values({
          userId: user.id,
          actie: "tarief.toeslag",
          entiteit: "inzet",
          entiteitId: input.inzetId,
          details: { zonderToeslag: input.zonder, toeslag: res.toeslag.toFixed(2), van: res.van, naar: res.naar, per: res.per, gepland: res.gepland },
        });
      }
      return res;
    });
    tariefPaden(input.inzetId);
    if (!r.gewijzigd) return { ok: true, message: "Dat stond al zo; er is niets gewijzigd." };
    const delen = [
      r.naar === null
        ? `Vastgelegd: ${input.zonder ? "zonder" : "met"} ${r.naam}.`
        : `Vastgelegd: ${input.zonder ? "zonder" : "met"} ${r.naam}. Het tarief is ${fmtMoney(r.naar)} per uur vanaf ${fmtDateShort(r.per)} (was ${fmtMoney(r.van!)}).`,
      ...r.gepland.map((g) => `Het tarief per ${fmtDateShort(g.geldigVanaf)} is meegegaan naar ${fmtMoney(g.naar)}.`),
      r.afwijking ? "Let op: het tarief op de inzet klopte al niet met de historie en is niet aangepast. Kies bij het tarief welke klopt." : null,
    ];
    return { ok: true, message: delen.filter(Boolean).join(" ") };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Toeslag wijzigen mislukt") };
  }
}

/**
 * Lijst afwijkingen: "Tarief op de inzet klopt" (`kopie`) of "Historie klopt" (`historie`). `tarief` is het tarief op
 * de inzet zoals de gebruiker het zag; is het intussen gewijzigd, dan gebeurt er niets. Met audit-log.
 */
export async function loopTariefNaActie(input: { inzetId: string; keuze: "kopie" | "historie"; tarief: string | null }): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  if (!z.string().uuid().safeParse(input?.inzetId).success || !["kopie", "historie"].includes(input?.keuze)) return { ok: false, message: "Onbekende inzet." };
  try {
    const r = await db.transaction(async (tx) => {
      const res = await loopTariefNa(tx, { inzetId: input.inzetId, keuze: input.keuze, gezienTarief: input.tarief, today: todayIso(), door: user.naam ?? user.email });
      await tx.insert(auditLog).values({
        userId: user.id,
        actie: input.keuze === "kopie" ? "tarief.nagelopen_inzet_klopt" : "tarief.nagelopen_historie_klopt",
        entiteit: "inzet",
        entiteitId: input.inzetId,
        details: { van: res.van, naar: res.naar, vastgelegdPer: res.vastgelegdPer ?? null },
      });
      return res;
    });
    tariefPaden(input.inzetId);
    return {
      ok: true,
      message:
        input.keuze === "kopie"
          ? `Vastgelegd in de historie: ${fmtMoney(r.naar.bedrag)} per ${fmtDateShort(r.vastgelegdPer!)}.`
          : `Het tarief op de inzet is nu ${fmtMoney(r.naar.bedrag)} (sinds ${fmtDateShort(r.naar.geldigVanaf)}), zoals de historie zegt.`,
    };
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Nalopen mislukt") };
  }
}
