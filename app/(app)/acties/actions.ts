"use server";

import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { acties, auditLog, contracten, indexatieWijze, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/current-user";
import { runDailyRules } from "@/lib/rules/run";
import { verwerkIndexatie } from "@/lib/indexatie/verwerk";
import { cbsJaarmutatie, CBS_STATLINE_URL, cbsTekst, gehanteerdPercentage } from "@/lib/indexatie/cbs";
import { volgActieStatus } from "@/lib/tevredenheid/service";
import { HANDMATIGE_SOORTEN } from "@/lib/acties/groepen";
import type { ActionState } from "../inzetten/actions";

function revalidate() {
  revalidatePath("/acties");
  revalidatePath("/");
}

const STATUS_MELDING: Record<string, string> = {
  afgerond: "Afgerond",
  genegeerd: "Genegeerd",
  open: "Weer open",
  conceptmail_klaar: "Weer open",
  verstuurd: "Weer op wacht op reactie",
};

/** Zet de status van een actie (Afgerond, Genegeerd, Heropenen) en zegt wat er gebeurde (B-116). */
export async function zetActieStatus(input: { id: string; status: string }): Promise<ActionState> {
  const user = await requireUser();
  const { id } = input;
  const status = input.status as (typeof acties.$inferInsert)["status"];
  if (!status || !(status in STATUS_MELDING)) return { ok: false, message: "Onbekende status." };
  const [bijgewerkt] = await db
    .update(acties)
    .set({ status, afgerondOp: status === "afgerond" || status === "genegeerd" ? new Date() : null })
    .where(eq(acties.id, id))
    .returning({ titel: acties.titel });
  if (!bijgewerkt) return { ok: false, message: "Deze actie bestaat niet meer. Herlaad de pagina." };
  await db.insert(auditLog).values({ userId: user.id, actie: `actie.${status}`, entiteit: "actie", entiteitId: id });
  // Tevredenheidsactie: de uitnodiging volgt (afgerond/genegeerd = overgeslagen, heropend = weer open).
  await volgActieStatus(id, status);
  revalidate();
  revalidatePath("/tevredenheid");
  return { ok: true, message: `${STATUS_MELDING[status]}: ${bijgewerkt.titel}` };
}

/**
 * Wijst de acties van één kaart toe (of aan niemand) zodra de keuzelijst verandert; geen aparte knop (B-116, 3D-M3).
 */
export async function wijsActieToe(input: { ids: string[]; userId: string }): Promise<ActionState> {
  await requireUser();
  const userId = input.userId.trim() || null;
  let naam = "niemand";
  if (userId) {
    const u = z.guid().safeParse(userId).success ? await db.query.users.findFirst({ where: eq(users.id, userId) }) : undefined;
    if (!u) return { ok: false, message: "Kies een collega uit de lijst." };
    naam = u.naam ?? u.email;
  }
  const ids = input.ids.filter((id) => z.guid().safeParse(id).success);
  if (ids.length === 0) return { ok: false, message: "Geen actie gekozen." };
  const [bijgewerkt] = await db.update(acties).set({ toegewezenUserId: userId }).where(inArray(acties.id, ids)).returning({ id: acties.id });
  if (!bijgewerkt) return { ok: false, message: "Deze actie bestaat niet meer. Herlaad de pagina." };
  revalidate();
  return { ok: true, message: `Toegewezen aan ${naam}` };
}

/**
 * Een leeg óf ontbrekend formulierveld wordt null. Zod 4 behandelt een ontbrekend veld niet als "", dus elk
 * optioneel veld moet `undefined` accepteren (B-111; zelfde oorzaak als B-086 bij het opslaan van een inzet).
 */
const leegIsNull = z
  .string()
  .optional()
  .transform((v) => {
    const t = (v ?? "").trim();
    return t === "" ? null : t;
  });

const NieuweActieSchema = z.object({
  soort: z
    .string()
    .optional()
    .transform((v) => v || "handmatig")
    .pipe(z.enum(HANDMATIGE_SOORTEN, { error: "Kies een soort uit de lijst." })),
  titel: z.string({ error: "Vul een titel in." }).trim().min(1, "Vul een titel in.").max(300, "De titel is te lang (hooguit 300 tekens)."),
  omschrijving: leegIsNull,
  vervaldatum: leegIsNull.pipe(z.iso.date({ error: "Vul een geldige datum in." }).nullable()),
  toegewezenUserId: leegIsNull.pipe(z.guid({ error: "Kies een collega uit de lijst." }).nullable()),
});

export async function createActie(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = NieuweActieSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, message: [...new Set(parsed.error.issues.map((i) => i.message))].join(" ") };
  if (parsed.data.toegewezenUserId && !(await db.query.users.findFirst({ where: eq(users.id, parsed.data.toegewezenUserId) }))) {
    return { ok: false, message: "Kies een collega uit de lijst." };
  }
  await db.insert(acties).values(parsed.data);
  revalidate();
  return { ok: true, message: `Actie "${parsed.data.titel}" toegevoegd.` };
}

/** Werkt de takenlijst nu bij (dezelfde stap als elke nacht) en zegt in gewone woorden wat er veranderde (W3). */
export async function runRulesNow(): Promise<ActionState> {
  await requireUser();
  try {
    const r = await runDailyRules();
    revalidate();
    const tv = r.tevredenheid && "aangemaakt" in r.tevredenheid && r.tevredenheid.aangemaakt ? ` ${r.tevredenheid.aangemaakt} uitnodiging(en) voor klanttevredenheid klaargezet.` : "";
    const veranderd = r.aangemaakt + r.heropend + r.gesloten;
    const wat = veranderd
      ? `${r.aangemaakt} nieuw, ${r.heropend} weer open, ${r.gesloten} vanzelf afgerond.`
      : "Er was niets te veranderen.";
    return { ok: true, message: `Acties bijgewerkt (gebeurt ook elke nacht vanzelf): ${wat}${tv}` };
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
    // Gepland (ingangsdatum later), begrensd op de startdatum, of niet op de inzet gezet omdat die al afweek (B1).
    const meldingen = r.meldingen.length ? ` ${r.meldingen.join("; ")}.` : "";
    return { ok: n > 0 || r.overgeslagen.every((o) => o.reden.startsWith("al geïndexeerd")), message: `${gedaan}${overgeslagen}${meldingen}` };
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
