"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { acties, actieSoort, auditLog, contracten, indexatieWijze } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { runDailyRules } from "@/lib/rules/run";
import { verwerkIndexatie } from "@/lib/indexatie/verwerk";
import { cbsJaarmutatie, CBS_STATLINE_URL, cbsTekst, gehanteerdPercentage } from "@/lib/indexatie/cbs";
import { volgActieStatus } from "@/lib/tevredenheid/service";
import type { ActionState } from "../inzetten/actions";

function revalidate() {
  revalidatePath("/acties");
  revalidatePath("/");
}

export async function setActieStatus(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id"));
  const status = String(formData.get("status")) as (typeof acties.$inferInsert)["status"];
  if (!["open", "afgerond", "genegeerd", "verstuurd", "conceptmail_klaar"].includes(status ?? "")) return;
  await db
    .update(acties)
    .set({ status, afgerondOp: status === "afgerond" || status === "genegeerd" ? new Date() : null })
    .where(eq(acties.id, id));
  await db.insert(auditLog).values({ userId: user.id, actie: `actie.${status}`, entiteit: "actie", entiteitId: id });
  // Tevredenheidsactie: de uitnodiging volgt (afgerond/genegeerd = overgeslagen, heropend = weer open).
  await volgActieStatus(id, status ?? "");
  revalidate();
  revalidatePath("/tevredenheid");
}

export async function assignActie(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id"));
  const userId = String(formData.get("userId") ?? "");
  await db.update(acties).set({ toegewezenUserId: userId || null }).where(eq(acties.id, id));
  revalidate();
}

const NieuweActieSchema = z.object({
  soort: z.enum(actieSoort.enumValues).default("handmatig"),
  titel: z.string().trim().min(1),
  omschrijving: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  vervaldatum: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()),
  toegewezenUserId: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().uuid().nullable()),
  inzetId: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().uuid().nullable()),
});

export async function createActie(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = NieuweActieSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  await db.insert(acties).values(parsed.data);
  revalidate();
  return { ok: true, message: "Actie toegevoegd" };
}

export async function runRulesNow(): Promise<ActionState> {
  await requireUser();
  try {
    const r = await runDailyRules();
    revalidate();
    const tv = r.tevredenheid && "aangemaakt" in r.tevredenheid ? `; ${r.tevredenheid.aangemaakt} tevredenheidsuitnodiging(en) klaargezet` : "";
    return { ok: true, message: `${r.aangemaakt} nieuwe actie(s), ${r.heropend} heropend, ${r.gesloten} gesloten; CBS-cijfer bekend voor ${r.cbsBekend} indexatiecontract(en)${tv}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function verwerkIndexatieAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const inzetIds = formData.getAll("inzetIds").map(String);
  const str = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : v;
  };
  try {
    const r = await verwerkIndexatie(
      {
        contractId: String(formData.get("contractId")),
        actieId: str("actieId"),
        percentage: Number(String(formData.get("percentage") ?? "").replace(",", ".")),
        ingangsdatum: String(formData.get("ingangsdatum")),
        afronding: (str("afronding") ?? "cent") as "cent" | "halve_euro" | "hele_euro",
        inzetIds,
        akkoordOp: str("akkoordOp"),
        toelichting: str("toelichting"),
        verlagingToestaan: formData.get("verlagingToestaan") === "on",
      },
      user.id,
    );
    revalidate();
    revalidatePath("/inzetten");
    revalidatePath(`/contracten/${r.contractId}`);
    const n = r.resultaat.filter((x) => x.naar !== null).length;
    // Wat niet is toegepast (al verwerkt, of het tarief zou omlaag gaan) staat met naam en reden in de melding.
    const overgeslagen = r.overgeslagen.length ? ` ${r.overgeslagen.length} overgeslagen: ${r.overgeslagen.map((o) => `${o.naam} (${o.reden})`).join("; ")}.` : "";
    const gedaan = n
      ? `Verwerkt: ${n} tarief(ven) geïndexeerd${r.correctieActieId ? "; correctie-actie voor de facturatie aangemaakt" : ""}.`
      : "Niets gewijzigd.";
    return { ok: n > 0 || r.overgeslagen.every((o) => o.reden.startsWith("al geïndexeerd")), message: `${gedaan}${overgeslagen}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function cbsPercentageAction(jaar: number, kwartaal: number): Promise<{ ok: boolean; percentage?: number; message: string; url: string }> {
  await requireUser();
  try {
    const r = await cbsJaarmutatie(jaar, kwartaal);
    const g = gehanteerdPercentage(r);
    if (!g) return { ok: false, message: `CBS heeft voor ${kwartaal}e kwartaal ${jaar} nog geen jaarmutatie gepubliceerd.`, url: CBS_STATLINE_URL };
    return { ok: true, percentage: g.percentage, message: `${cbsTekst(r)} (prijsindex ${r.prijsindex ?? "?"}). Het hoogste van jaarmutatie en indexverhouding is ingevuld. Cijfers kunnen later door CBS worden bijgesteld.`, url: CBS_STATLINE_URL };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err), url: CBS_STATLINE_URL };
  }
}

const IndexatieAfspraakSchema = z.object({
  contractId: z.string().uuid(),
  wijze: z.enum(indexatieWijze.enumValues),
  kwartaal: z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().int().min(1).max(4).nullable()),
});

/**
 * Stelt per contract de indexatiewijze (vooraf/achteraf) en het CBS-kwartaal in, vanuit de bewaking op Acties,
 * en voert daarna de regels uit zodat een aanvraag-actie meteen verschijnt als het cijfer bekend is.
 */
export async function updateIndexatieAfspraak(formData: FormData) {
  const user = await requireUser();
  const parsed = IndexatieAfspraakSchema.safeParse({ contractId: formData.get("contractId"), wijze: formData.get("wijze"), kwartaal: formData.get("kwartaal") });
  if (!parsed.success) return;
  const { contractId, wijze, kwartaal } = parsed.data;
  await db.update(contracten).set({ indexatieWijze: wijze, indexatieKwartaal: kwartaal }).where(eq(contracten.id, contractId));
  await db.insert(auditLog).values({ userId: user.id, actie: "contract.indexatie_afspraak", entiteit: "contract", entiteitId: contractId, details: { wijze, kwartaal } });
  try {
    await runDailyRules();
  } catch (err) {
    console.error("Regels uitvoeren na het instellen van de indexatie-afspraak mislukt", err);
  }
  revalidate();
  revalidatePath(`/contracten/${contractId}`);
}
