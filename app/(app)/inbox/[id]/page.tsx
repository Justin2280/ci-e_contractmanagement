import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { MailStatusBadge } from "@/components/app/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { emailsIn } from "@/lib/db/schema";
import { fmtDate } from "@/lib/format";
import { ignoreEmail, restoreEmail } from "../actions";
import { ReprocessButton } from "./reprocess-button";
import { ReviewPanel } from "./review-panel";
import { listKlanten, listMedewerkers, listContracten, listUsers } from "@/lib/queries/master";
import { buildReviewProposal } from "@/lib/review/proposal";
import { isStaleProcessing } from "@/lib/intake/process";
import { bijlageMeldingen } from "@/lib/intake/bijlage-melding";
import { isIndexatieExtraction, isInzetafspraakExtraction, isPlanningExtraction } from "@/lib/llm/schemas";
import { buildPlanningProposal } from "@/lib/review/planning-proposal";
import { PlanningPanel } from "./planning-panel";
import { buildIndexatieProposal } from "@/lib/review/indexatie-proposal";
import { IndexatiePanel } from "./indexatie-panel";
import { buildInzetafspraakProposal } from "@/lib/review/inzetafspraak-proposal";
import { InzetafspraakPanel } from "./inzetafspraak-panel";
import { laadResultaat, type MailResultaat } from "./resultaat";
import Link from "next/link";
import { ActieStatusBadge } from "@/components/app/status-badge";
import { fmtDateShort } from "@/lib/format";
import { ACTIE_SOORT_LABELS } from "@/lib/labels";
import { isoDatumsNaarNl, naamVoorAchter } from "@/lib/rules/tekst";

const CLASS_LABEL: Record<string, string> = {
  contract: "Contract",
  verlenging_of_tarievenbrief: "Verlenging / tarieven",
  opzegging: "Opzegging",
  planning_update: "Planning-update",
  indexatie_akkoord: "Indexatie-akkoord",
  inzetafspraak: "Inzetafspraak (contract volgt)",
  klanttevredenheid: "Klanttevredenheid",
  overig: "Overig",
};

export default async function InboxDetailPage({ params }: PageProps<"/inbox/[id]">) {
  const { id } = await params;
  const email = await db.query.emailsIn.findFirst({ where: eq(emailsIn.id, id), with: { bijlagen: true, contracten: true } });
  if (!email) notFound();

  const [klanten, medewerkers, contracten, users] = await Promise.all([listKlanten(), listMedewerkers({ inclusiefUitDienst: true }), listContracten(), listUsers()]);
  const isPlanning = isPlanningExtraction(email.extractieJson);
  const isIndexatie = isIndexatieExtraction(email.extractieJson);
  const isAfspraak = isInzetafspraakExtraction(email.extractieJson);
  const proposal = email.extractieJson && !isPlanning && !isIndexatie && !isAfspraak ? await buildReviewProposal(email, { klanten, medewerkers, contracten }) : null;
  const planning = isPlanning ? await buildPlanningProposal(email, { klanten, medewerkers }) : null;
  const indexatie = isIndexatie ? await buildIndexatieProposal(email, { klanten, medewerkers }) : null;
  const afspraak = isAfspraak ? await buildInzetafspraakProposal(email, { klanten, medewerkers }) : null;
  const staleProcessing = isStaleProcessing(email);
  // Word-bestanden en te grote PDF's leest het taalmodel niet (B-076).
  const bijlageWaarschuwingen = bijlageMeldingen(email.bijlagen);
  // Verwerkt of genegeerd: het voorstel is niet (meer) goed te keuren (B-066, B-114).
  const afgehandeld = email.verwerkstatus === "verwerkt" || email.verwerkstatus === "genegeerd";
  const resultaat = afgehandeld ? await laadResultaat(email.id) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={email.onderwerp ?? "(geen onderwerp)"}
        description={`${naamVoorAchter(email.vanNaam) ?? ""} <${email.vanEmail ?? ""}> · ${fmtDate(email.ontvangenOp, "dd-MM-yyyy HH:mm")}`}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <MailStatusBadge status={email.verwerkstatus} />
            {/* Een verwerkte mail opnieuw laten lezen kan niet (zou alles dubbel aanmaken); een genegeerde eerst terughalen. */}
            {!afgehandeld ? <ReprocessButton id={email.id} /> : null}
            {!afgehandeld ? (
              <form action={ignoreEmail}>
                <input type="hidden" name="id" value={email.id} />
                <Button type="submit" variant="ghost">
                  Negeren
                </Button>
              </form>
            ) : null}
          </div>
        }
      />
      {bijlageWaarschuwingen.length ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Niet alle bijlagen zijn uitgelezen.</strong>
          <ul className="list-disc pl-5">
            {bijlageWaarschuwingen.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {resultaat ? <ResultaatBlok email={email} resultaat={resultaat} /> : null}

      {email.fout ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <strong>Fout bij verwerken:</strong> {email.fout}
        </div>
      ) : null}
      {staleProcessing ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Dit duurt langer dan verwacht.</strong> Het lezen van de mail is waarschijnlijk afgebroken. Klik op ‘Opnieuw laten lezen’;
          een eventuele fout verschijnt dan hier.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>Bijlagen</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {email.bijlagen.length === 0 ? <p className="text-muted-foreground">Geen bijlagen.</p> : null}
              {email.bijlagen.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-2">
                  <a href={`/api/files/${b.id}`} target="_blank" rel="noreferrer" className="truncate hover:underline">
                    {b.naam}
                  </a>
                  <span className="text-xs text-muted-foreground">{b.grootte ? `${Math.round(b.grootte / 1024)} kB` : ""}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Bericht</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap font-sans text-sm text-muted-foreground">{email.bodyText ?? "(leeg)"}</pre>
            </CardContent>
          </Card>
          {email.classificatieToelichting ? (
            <Card>
              <CardHeader>
                <CardTitle>Soort mail</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <div className="font-medium">{CLASS_LABEL[email.classificatie ?? ""] ?? email.classificatie}</div>
                <p className="text-muted-foreground">{email.classificatieToelichting}</p>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="min-w-0 lg:col-span-2">
          {afspraak ? (
            <InzetafspraakPanel
              emailId={email.id}
              proposal={afspraak}
              alreadyApplied={afgehandeld}
              options={{
                klanten: klanten.map((k) => ({ id: k.id, label: k.naam })),
                medewerkers: medewerkers.map((m) => ({ id: m.id, label: m.actief ? m.naam : `${m.naam} (uit dienst)` })),
                users: users.map((u) => ({ id: u.id, label: u.naam ?? u.email })),
              }}
            />
          ) : indexatie ? (
            <IndexatiePanel
              emailId={email.id}
              proposal={indexatie}
              alreadyApplied={afgehandeld}
              options={{
                klanten: klanten.map((k) => ({ id: k.id, label: k.naam })),
                medewerkers: medewerkers.map((m) => ({ id: m.id, label: m.actief ? m.naam : `${m.naam} (uit dienst)` })),
              }}
            />
          ) : planning ? (
            <PlanningPanel
              emailId={email.id}
              proposal={planning}
              alreadyApplied={afgehandeld}
              options={{
                klanten: klanten.map((k) => ({ id: k.id, label: k.naam })),
                medewerkers: medewerkers.map((m) => ({ id: m.id, label: m.actief ? m.naam : `${m.naam} (uit dienst)` })),
              }}
            />
          ) : proposal ? (
            <ReviewPanel
              emailId={email.id}
              proposal={proposal}
              alreadyApproved={afgehandeld}
              options={{
                klanten: klanten.map((k) => ({ id: k.id, label: k.naam })),
                medewerkers: medewerkers.map((m) => ({ id: m.id, label: m.actief ? m.naam : `${m.naam} (uit dienst)` })),
                contracten: contracten.map((c) => ({ id: c.id, label: `${c.nummer}${c.klant ? ` (${c.klant.naam})` : ""}` })),
                users: users.map((u) => ({ id: u.id, label: u.naam ?? u.email })),
                bijlagen: email.bijlagen.map((b) => ({ id: b.id, label: b.naam })),
              }}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Voorstel</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {staleProcessing
                  ? "Het lezen van de mail lijkt te zijn afgebroken. Klik op ‘Opnieuw laten lezen’."
                  : email.verwerkstatus === "nieuw" || email.verwerkstatus === "verwerken"
                  ? "Deze mail wordt nog gelezen (meestal één tot drie minuten)."
                  : email.verwerkstatus === "genegeerd"
                    ? "Deze mail is genegeerd; er is geen voorstel om goed te keuren."
                    : email.verwerkstatus === "verwerkt"
                      ? "Deze mail is verwerkt; zie hierboven wat eruit voortkwam."
                      : "Er is nog geen voorstel. Klik op ‘Opnieuw laten lezen’."}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Bovenaan een afgehandelde mail: wie hem verwerkte of negeerde en wanneer, met links naar wat eruit voortkwam
 * (3D-R10, W7). Een genegeerde mail haal je hier terug.
 */
function ResultaatBlok({ email, resultaat: r }: { email: { id: string; verwerkstatus: string; classificatieToelichting: string | null; updatedAt: Date }; resultaat: MailResultaat }) {
  const wanneer = (x: { op: Date; door: string | null } | null) => (x ? ` op ${fmtDateShort(x.op)}${x.door ? ` door ${x.door}` : ""}` : "");
  if (email.verwerkstatus === "genegeerd") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
        <div>
          <strong>Genegeerd{r.genegeerd ? wanneer(r.genegeerd) : ` op ${fmtDateShort(email.updatedAt)}`}.</strong>{" "}
          {!r.genegeerd && email.classificatieToelichting ? <span>{email.classificatieToelichting} </span> : null}
          Zo kan de mail niet worden goedgekeurd. Wil je hem toch beoordelen, haal hem dan terug.
        </div>
        <form action={restoreEmail}>
          <input type="hidden" name="id" value={email.id} />
          <Button type="submit" variant="outline">
            Terughalen
          </Button>
        </form>
      </div>
    );
  }
  const niets = !r.contracten.length && !r.inzetten.length && !r.acties.length;
  return (
    <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-emerald-950">
      <strong>Verwerkt{r.verwerkt ? wanneer(r.verwerkt) : ""}.</strong>
      {niets ? (
        <p>
          {r.verwerkt
            ? "Er is niets aangemaakt of bijgewerkt."
            : email.classificatieToelichting ?? "Wat eruit voortkwam is niet vastgelegd (verwerkt vóór deze registratie, of automatisch afgehandeld)."}
        </p>
      ) : (
        <ul className="space-y-1">
          {r.contracten.map((c) => (
            <li key={c.id}>
              Contract{" "}
              <Link href={`/contracten/${c.id}`} className="font-medium underline underline-offset-2">
                {c.nummer}
              </Link>
            </li>
          ))}
          {r.inzetten.map((i) => (
            <li key={i.id}>
              Inzet{" "}
              <Link href={`/inzetten/${i.id}`} className="font-medium underline underline-offset-2">
                {i.medewerker} bij {i.klant ?? "?"}
                {i.project ? ` (${i.project})` : ""}
              </Link>{" "}
              · medewerker{" "}
              <Link href={`/medewerkers/${i.medewerkerId}`} className="underline underline-offset-2">
                {i.medewerker}
              </Link>
            </li>
          ))}
          {r.acties.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Actie</span>
              <Link href={`/acties?view=alle&focus=${a.id}#${a.id}`} className="font-medium underline underline-offset-2">
                {a.titel || ACTIE_SOORT_LABELS[a.soort] || a.soort}
              </Link>
              <ActieStatusBadge status={a.status} />
            </li>
          ))}
        </ul>
      )}
      {r.overgeslagen.length ? <p className="text-xs text-emerald-900">Overgeslagen: {isoDatumsNaarNl(r.overgeslagen.join("; "))}.</p> : null}
    </div>
  );
}
