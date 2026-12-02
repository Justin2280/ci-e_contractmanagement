/**
 * Eindcontrole klanttevredenheid zonder mailkoppeling: bootst de twee mails na die normaal via de gedeelde mailbox
 * binnenkomen, op de testdatabase (server moet uit staan: PGlite laat één proces per map toe).
 *   1. het antwoord van de klant "ik ben niet de juiste persoon" (de uitkomst van het taalmodel staat hier vast);
 *   2. de mail van de Power Automate-flow met de formulierreactie (JSON), vanaf een eigen adres.
 * Gebruik: DATABASE_URL=pglite://<map> pnpm exec tsx docs/qa/harness/simuleer-tevredenheid.ts "<naam medewerker>"
 */
import { and, eq } from "drizzle-orm";

async function main() {
  const naam = process.argv[2] ?? "Boris Prins";
  const { db } = await import("@/lib/db");
  const { emailsIn, enquetes, medewerkers, enqueteReacties } = await import("@/lib/db/schema");
  const service = await import("@/lib/tevredenheid/service");
  const { STANDAARD_FORM_MEDEWERKER: M } = await import("@/lib/tevredenheid/standaard-formulieren");
  const settings = await service.settingsUit(db);
  const vraag = (t: string) => M.vragen.find((v) => v.titel.startsWith(t))!.id;

  const m = await db.query.medewerkers.findFirst({ where: eq(medewerkers.naam, naam) });
  if (!m) throw new Error(`Medewerker ${naam} niet gevonden`);
  const zoek = () => db.query.enquetes.findFirst({ where: and(eq(enquetes.medewerkerId, m.id), eq(enquetes.soort, "medewerker")), with: { actie: true, klant: true, inzet: { with: { project: true } } } });
  const e = await zoek();
  if (!e?.actie) throw new Error("Geen uitnodiging gevonden");
  const toon = async (kop: string) => {
    const x = (await zoek())!;
    console.log(`${kop}: uitnodiging=${x.status} ontvanger=${x.ontvangerNaam ?? "—"} <${x.ontvangerEmail ?? "—"}> actie=${x.actie?.status} ingevuldDoor=${x.ingevuldDoorNaam ?? "—"}`);
    const log = (x.logboek ?? []) as Array<{ op: string; tekst: string }>;
    for (const r of log.slice(-3)) console.log(`   logboek ${r.op}: ${r.tekst}`);
  };
  await toon("vóór");

  const uniek = Date.now();
  const onderwerp = `RE: ${e.actie.titel.startsWith("Klanttevredenheid") ? `Hoe bevalt ${naam}?${e.inzet?.project?.naam ? ` (${e.inzet.project.naam})` : ""}` : e.actie.titel}`;
  const [m1] = await db
    .insert(emailsIn)
    .values({ graphMessageId: `qa-re-${uniek}`, onderwerp, vanNaam: e.ontvangerNaam, vanEmail: e.ontvangerEmail, bodyText: "Hoi Justin, ik ben hier niet de juiste persoon voor. Sanne de Vries is de projectleider van Boris, haar adres is s.devries@vhbinfra.example. Groet, Erik" })
    .returning();
  const r1 = await service.verwerkEnqueteMail(m1, {
    settings,
    internDomein: "ci-engineers.com",
    classificeer: async () => ({ uitkomst: "andere_persoon" as const, naam: "Sanne de Vries", email: "s.devries@vhbinfra.example", functie: "Projectleider", toelichting: "De ontvanger verwijst naar Sanne de Vries." }),
  });
  console.log(`antwoord "niet de juiste persoon" (onderwerp "${onderwerp}") herkend: ${r1}`);
  await toon("na het antwoord");

  const json: Record<string, unknown> = {
    responseId: 9000 + (uniek % 1000),
    submitDate: new Date(Date.now() + 60_000).toISOString(),
    [vraag("Uw naam")]: "Sanne de Vries",
    [vraag("Uw functie")]: "Projectleider",
    [vraag("Uw organisatie")]: e.klant?.naam ?? "",
    [vraag("Medewerker die u beoordeelt")]: naam,
    [vraag("Projectnaam")]: e.inzet?.project?.naam ?? "",
    [vraag("Begrijpt")]: "5",
    [vraag("Komt de medewerker")]: "4",
    [vraag("Aanbeveling")]: "9",
    [vraag("Wat ging goed")]: "Pakt het snel op en denkt mee.",
  };
  const [m2] = await db
    .insert(emailsIn)
    .values({ graphMessageId: `qa-flow-${uniek}`, onderwerp: `Forms-reactie ${json.responseId}`, vanNaam: "Power Automate", vanEmail: "contracten@ci-engineers.com", bodyText: JSON.stringify(json) })
    .returning();
  const r2 = await service.verwerkEnqueteMail(m2, { settings, internDomein: "ci-engineers.com", classificeer: async () => { throw new Error("het taalmodel hoort hier niet nodig te zijn"); } });
  console.log(`flow-mail "Forms-reactie ${json.responseId}" herkend: ${r2}`);
  await toon("na de formulierreactie");
  const reacties = await db.query.enqueteReacties.findMany({ where: eq(enqueteReacties.enqueteId, e.id) });
  console.log(`reacties bij deze uitnodiging: ${reacties.length}${reacties[0] ? ` (door ${reacties[0].naam}, gemiddelde ${reacties[0].gemiddelde}, aanbeveling ${reacties[0].nps})` : ""}`);
  for (const mail of [m1, m2]) {
    const x = (await db.query.emailsIn.findFirst({ where: eq(emailsIn.id, mail.id) }))!;
    console.log(`inbox: "${x.onderwerp}" → soort=${x.classificatie} status=${x.verwerkstatus} | ${x.classificatieToelichting ?? ""}`);
  }
  process.exit(0);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
