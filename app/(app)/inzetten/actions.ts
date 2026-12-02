"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { auditLog, contracten, inzetten, einddatumType, klanten, projecten, tarieven } from "@/lib/db/schema";
import { and, inArray } from "drizzle-orm";
import { OUDE_STATUSSEN } from "@/lib/inzetten/fase";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/current-user";
import { gebruikersFout } from "@/lib/foutmelding";
import { parseBedrag, todayIso } from "@/lib/format";
import { besluitEindeInzet, EindeBesluitSchema } from "@/lib/inzetten/einde";
import { verwijderInzet } from "@/lib/inzetten/verwijder";
import { matchMedewerker, vindOfMaakMedewerker } from "@/lib/review/medewerker";
import { zorgVoorBeginregel } from "@/lib/inzetten/tarieven";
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
  tarief: z
    .string()
    .trim()
    .transform((v) => parseBedrag(v))
    // Een tarief van 0 of minder is geen tarief (B-100).
    .refine((v) => v === null || (Number.isFinite(v) && v > 0 && v < 10000), "Vul een tarief groter dan 0 in (of laat het leeg)"),
  tariefGeldigVanaf: optionalDate,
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
  tarief: { label: "Uurtarief", hint: "vul een bedrag in, bijvoorbeeld 95,50" },
  tariefGeldigVanaf: "Tarief geldig vanaf",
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

  const nieuwTarief = data.tarief === null ? null : data.tarief.toFixed(2);
  const tariefGewijzigd = Boolean(nieuwTarief && nieuwTarief !== current.tarief);
  await db.transaction(async (tx) => {
    // Het oorspronkelijke tarief hoort in de historie voordat het wordt overschreven (B-100).
    if (tariefGewijzigd) await zorgVoorBeginregel(tx, data.id);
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
        tarief: nieuwTarief,
        tariefGeldigVanaf: data.tariefGeldigVanaf ?? current.tariefGeldigVanaf,
        actiehouderUserId: data.actiehouderUserId,
        leidinggevende: data.leidinggevende,
        contractnummerTekst: data.contractnummerTekst,
        notities: data.notities,
      })
      .where(eq(inzetten.id, data.id));

    if (tariefGewijzigd && nieuwTarief) {
      const geldigVanaf = data.tariefGeldigVanaf ?? todayIso();
      const bron = `Gewijzigd door ${user.naam ?? user.email}`;
      // Dezelfde ingangsdatum als een bestaande regel (het formulier vult die datum zelf in): die regel verbeteren, niet
      // een tweede regel op dezelfde datum ernaast zetten (B-100). De reden blijft; de bron zegt wie het verbeterde.
      const zelfde = await tx.query.tarieven.findFirst({ where: and(eq(tarieven.inzetId, data.id), eq(tarieven.geldigVanaf, geldigVanaf)) });
      if (zelfde) {
        const basis = (zelfde.bron ?? "").replace(/; verbeterd door .*$/, "");
        const door = `verbeterd door ${user.naam ?? user.email}`;
        await tx.update(tarieven).set({ bedrag: nieuwTarief, bron: zelfde.reden === "handmatig" ? bron : basis ? `${basis}; ${door}` : door }).where(eq(tarieven.id, zelfde.id));
      } else await tx.insert(tarieven).values({ inzetId: data.id, bedrag: nieuwTarief, geldigVanaf, reden: "handmatig", bron });
    }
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
  revalidatePath("/medewerkers");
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
  revalidatePath("/medewerkers");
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
    .refine((v) => (v === null ? !verplicht : /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), { message: "Vul een geldige datum in." });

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
      const tarief = d.tarief!.toFixed(2);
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
          tarief,
          tariefGeldigVanaf: d.startdatum,
          status: "actief",
        })
        .returning();
      await tx.insert(tarieven).values({ inzetId: inzet.id, bedrag: tarief, geldigVanaf: d.startdatum!, reden: "initieel", bron: `Nieuwe inzet door ${user.naam ?? user.email}` });
      await tx.insert(auditLog).values({ userId: user.id, actie: "inzet.create", entiteit: "inzet", entiteitId: inzet.id, details: { ...d, medewerkerId: medewerker.id, nieuweMedewerker: medewerker.nieuw } });
      return inzet.id;
    });
  } catch (err) {
    return { ok: false, message: gebruikersFout(err, "Nieuwe inzet mislukt"), waarden };
  }
  revalidatePath("/inzetten");
  revalidatePath("/medewerkers");
  revalidatePath("/");
  redirect(`/inzetten/${inzetId}`);
}
