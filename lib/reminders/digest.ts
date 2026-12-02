import { and, inArray } from "drizzle-orm";
import { addDays, parseISO } from "date-fns";
import { db } from "@/lib/db";
import { acties } from "@/lib/db/schema";
import { getSettings, getSetting, setSetting } from "@/lib/settings";
import { fmtDateShort, todayIso, toIsoDate } from "@/lib/format";
import { ACTIE_SOORT_LABELS } from "@/lib/labels";
import { GROEP_LABELS, groepeerActies, splitsActies } from "@/lib/acties/groepen";
import { graphConfigured, sharedMailbox } from "@/lib/graph/client";
import { sendMail } from "@/lib/graph/mail";

interface ReminderState {
  lastSent: string;
}

/** Stand van de wekelijkse ronde: de digestdag waar het om gaat en of iedereen hem heeft gekregen. */
interface RondeState {
  dag: string;
  klaar: boolean;
}

const RONDE_SLEUTEL = "reminder:ronde";

/** Gebruikers die geen mail kunnen krijgen: hun acties gaan naar de beheerder(s) (B-048). */
function kanOntvangen(u: { actief: boolean; email: string }): boolean {
  return u.actief && !u.email.endsWith("@onbekend.local");
}

/** De meest recente digestdag (1 = maandag … 7 = zondag) op of vóór `today`. */
function laatsteDigestDag(today: string, weekdag: number): string {
  const vandaag = ((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7) + 1; // 1 = maandag
  const terug = (vandaag - weekdag + 7) % 7;
  return toIsoDate(addDays(parseISO(today), -terug));
}

/**
 * Sends one digest of open acties per week to every actiehouder, on the configured
 * weekday (default Monday). Overdue items are marked inside that digest; there are
 * no extra daily mails. Never twice on one day.
 *
 * - Een mislukte mail stopt de ronde niet: de fout staat in het resultaat (en zo in het cron-rapport) en die
 *   ontvanger krijgt hem de volgende dag alsnog (B-049).
 * - Is de digestdag gemist (cron viel uit), dan wordt de ronde de eerstvolgende dag ingehaald. De laatst afgeronde
 *   ronde staat in `instellingen` onder `reminder:ronde` (zoals `cbs:gezien:…`).
 * - Acties van een inactieve gebruiker of een placeholder-adres staan bij de beheerder(s) onder
 *   "Niet toegewezen / geen ontvanger", samen met de niet-toegewezen acties (B-048).
 */
export async function sendReminderDigests(opts: { today?: string; force?: boolean } = {}) {
  const today = opts.today ?? todayIso();
  const settings = await getSettings();
  const digestDag = laatsteDigestDag(today, settings.reminderWeekdag);
  const isDigestDay = digestDag === today;
  const ronde = await getSetting<RondeState>(RONDE_SLEUTEL);
  // Inhalen kan alleen als er al eens een ronde was; een nieuwe installatie begint op de eerstvolgende digestdag.
  const rondeLoopt = isDigestDay || (ronde !== null && (ronde.dag < digestDag || (ronde.dag === digestDag && !ronde.klaar)));

  const alleUsers = await db.query.users.findMany();
  const users = alleUsers.filter(kanOntvangen);
  const zonderOntvanger = new Set(alleUsers.filter((u) => !kanOntvangen(u)).map((u) => u.id));
  const open = (
    await db.query.acties.findMany({
      where: and(inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"])),
      with: { inzet: { with: { medewerker: true, klant: true } } },
    })
  ).filter((a) => a.status !== "verstuurd" || (a.opvolgenOp && a.opvolgenOp <= today));
  const unassigned = open.filter((a) => !a.toegewezenUserId || zonderOntvanger.has(a.toegewezenUserId));

  const results: Array<{ user: string; sent: boolean; reason: string }> = [];
  let mislukt = 0;
  for (const user of users) {
    const mine = open.filter((a) => a.toegewezenUserId === user.id);
    const extra = user.role === "admin" ? unassigned : [];
    const list = [...mine, ...extra];
    if (list.length === 0) {
      results.push({ user: user.email, sent: false, reason: "geen open acties" });
      continue;
    }
    const overdue = list.filter((a) => a.vervaldatum && a.vervaldatum < today);
    const state = await getSetting<ReminderState>(`reminder:${user.id}`);
    const alreadyToday = state?.lastSent === today;
    // Deze week al gehad (op of na de digestdag)? Dan niet nog eens bij het inhalen.
    const dezeWeekAl = Boolean(state?.lastSent && state.lastSent >= digestDag);
    const due = opts.force || (rondeLoopt && !dezeWeekAl);
    if (!due) {
      results.push({ user: user.email, sent: false, reason: alreadyToday || dezeWeekAl ? "deze week al verstuurd" : "niet aan de beurt" });
      continue;
    }
    if (!graphConfigured()) {
      results.push({ user: user.email, sent: false, reason: "Graph niet geconfigureerd" });
      continue;
    }

    const base = (process.env.APP_BASE_URL ?? "").replace(/\/$/, "");
    const lines: string[] = [];
    lines.push(`Hoi ${user.naam?.split(" ")[0] ?? ""},`, "");
    lines.push(`Er staan ${list.length} actie(s) open in Contractbeheer${overdue.length ? `, waarvan ${overdue.length} over tijd` : ""}.`, "");
    const regel = (a: (typeof list)[number]) => {
      const late = a.vervaldatum && a.vervaldatum < today ? " (over tijd)" : "";
      return `  - ${ACTIE_SOORT_LABELS[a.soort] ?? a.soort}: ${a.titel} — uiterlijk ${fmtDateShort(a.vervaldatum)}${late}`;
    };
    // Zelfde indeling als de Acties-pagina: eerst wat nu moet, dan wat binnenkort komt, dan wat wacht op een reactie.
    // Klanttevredenheid staat apart, onder een eigen kopje na de gewone acties (besluit Justin, 2 december).
    const eigen = splitsActies(mine);
    const nietToegewezen = splitsActies(extra);
    const groepen = groepeerActies(eigen.gewoon, today);
    for (const g of ["nu", "binnenkort", "wacht"] as const) {
      if (groepen[g].length === 0) continue;
      lines.push(g === "wacht" ? "Wacht op reactie (herinnering sturen?):" : `${GROEP_LABELS[g]}:`);
      for (const a of groepen[g]) lines.push(regel(a));
      lines.push("");
    }
    if (nietToegewezen.gewoon.length) {
      lines.push("Niet toegewezen / geen ontvanger (wijs ze toe aan een actieve collega):");
      for (const a of nietToegewezen.gewoon) lines.push(regel(a));
      lines.push("");
    }
    if (eigen.tevredenheid.length || nietToegewezen.tevredenheid.length) {
      lines.push("Klanttevredenheid:");
      const op = (a: { vervaldatum: string | null }) => a.vervaldatum ?? "9999-12-31";
      for (const a of [...eigen.tevredenheid].sort((x, y) => op(x).localeCompare(op(y)))) lines.push(regel(a));
      for (const a of [...nietToegewezen.tevredenheid].sort((x, y) => op(x).localeCompare(op(y)))) lines.push(`${regel(a)} (niet toegewezen)`);
      lines.push("");
    }
    if (base) lines.push(`Bekijk en verwerk ze hier: ${base}/acties`, "");
    lines.push("Deze herinnering is automatisch verstuurd door Contractbeheer.");

    try {
      await sendMail(sharedMailbox(), {
        to: [user.email],
        subject: `Contractbeheer: ${list.length} open actie(s)${overdue.length ? ` (${overdue.length} over tijd)` : ""}`,
        bodyText: lines.join("\n"),
      });
    } catch (err) {
      // Eén onbereikbare mailbox houdt de rest niet tegen; morgen wordt het opnieuw geprobeerd.
      mislukt++;
      const fout = err instanceof Error ? err.message : String(err);
      console.error(`Herinnering aan ${user.email} mislukt`, err);
      results.push({ user: user.email, sent: false, reason: `fout: ${fout}` });
      continue;
    }
    await setSetting(`reminder:${user.id}`, { lastSent: today } satisfies ReminderState);
    results.push({ user: user.email, sent: true, reason: `${list.length} acties` });
  }
  if (rondeLoopt && !opts.force && graphConfigured()) await setSetting(RONDE_SLEUTEL, { dag: digestDag, klaar: mislukt === 0 } satisfies RondeState);
  return { today, isDigestDay, results };
}
