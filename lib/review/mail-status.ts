import { and, eq, inArray, ne, notInArray } from "drizzle-orm";
import { db as defaultDb, type db } from "@/lib/db";
import { emailsIn } from "@/lib/db/schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const AL_VERWERKT = "Deze mail is al verwerkt; nogmaals goedkeuren zou alles dubbel aanmaken.";
export const GENEGEERD = "Deze mail is genegeerd. Haal hem eerst terug (knop ‘Terughalen’) als je hem toch wilt verwerken.";

/**
 * Zet een mail binnen de transaction van het goedkeuren op "verwerkt", maar alleen als hij dat nog
 * niet is (B-066). Lezen en zetten gebeuren in één UPDATE in dezelfde transactie: bij twee klikken of
 * twee gebruikers wacht de tweede op de rijvergrendeling van de eerste en vindt daarna geen rij meer.
 * Een genegeerde mail is niet goed te keuren (B-114). Is dezelfde mail (zelfde internetMessageId) al
 * onder een andere rij verwerkt, dan wordt ook geweigerd.
 */
export async function claimMailVoorVerwerken(tx: Tx, emailId: string): Promise<void> {
  const rows = await tx
    .update(emailsIn)
    .set({ verwerkstatus: "verwerkt", fout: null })
    .where(and(eq(emailsIn.id, emailId), notInArray(emailsIn.verwerkstatus, ["verwerkt", "genegeerd"])))
    .returning({ id: emailsIn.id, internetMessageId: emailsIn.internetMessageId });
  if (!rows.length) {
    const mail = await tx.query.emailsIn.findFirst({ where: eq(emailsIn.id, emailId), columns: { verwerkstatus: true } });
    if (!mail) throw new Error("Deze mail bestaat niet (meer).");
    throw new Error(mail.verwerkstatus === "genegeerd" ? GENEGEERD : AL_VERWERKT);
  }
  const imid = rows[0].internetMessageId;
  if (imid) {
    const dubbel = await tx.query.emailsIn.findFirst({
      where: and(eq(emailsIn.internetMessageId, imid), ne(emailsIn.id, emailId), inArray(emailsIn.verwerkstatus, ["verwerkt"])),
      columns: { id: true },
    });
    if (dubbel) throw new Error("Dezelfde mail is al eerder binnengekomen en verwerkt; nogmaals goedkeuren zou alles dubbel aanmaken.");
  }
}

/** Zet een genegeerde mail terug op "te beoordelen" (B-114). Andere statussen blijven ongemoeid. */
export async function terughalenMail(emailId: string, database: Pick<typeof db, "update"> = defaultDb): Promise<boolean> {
  const rows = await database
    .update(emailsIn)
    .set({ verwerkstatus: "te_beoordelen", fout: null })
    .where(and(eq(emailsIn.id, emailId), eq(emailsIn.verwerkstatus, "genegeerd")))
    .returning({ id: emailsIn.id });
  return rows.length > 0;
}
