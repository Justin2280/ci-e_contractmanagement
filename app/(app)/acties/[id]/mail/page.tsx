import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { ActieStatusBadge } from "@/components/app/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/db";
import { acties, emailsUit } from "@/lib/db/schema";
import { ACTIE_SOORT_LABELS, eindeTekst, label } from "@/lib/labels";

const MAIL_UIT_STATUS: Record<string, string> = { concept: "Concept", in_outlook: "In Outlook", verstuurd: "Verstuurd" };
import { fmtDate, fmtDateShort, fmtMoney, todayIso } from "@/lib/format";
import { toelichtingVoorWeergave } from "@/lib/rules/tekst";
import { llmConfigured } from "@/lib/llm/client";
import { graphConfigured } from "@/lib/graph/client";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ConceptForm, GenerateForm } from "./forms";
import { MAIL_DOEL_INSTRUCTIE } from "@/lib/inzetten/einde";
import { getSettings } from "@/lib/settings";
import { formDefinitie } from "@/lib/tevredenheid/service";
import { prefillUitleg } from "@/lib/tevredenheid/mail";

export default async function ActieMailPage({ params, searchParams }: PageProps<"/acties/[id]/mail">) {
  const { id } = await params;
  const sp = await searchParams;
  const doel = typeof sp.doel === "string" && sp.doel in MAIL_DOEL_INSTRUCTIE ? (sp.doel as keyof typeof MAIL_DOEL_INSTRUCTIE) : null;
  const [actie, user] = await Promise.all([
    db.query.acties.findFirst({
      where: eq(acties.id, id),
      with: {
        inzet: { with: { medewerker: true, klant: { with: { contactpersonen: true } }, project: true, contract: true, contactpersoon: true } },
        contract: { with: { klant: { with: { contactpersonen: true } } } },
        klant: { with: { contactpersonen: true } },
      },
    }),
    getCurrentUser(),
  ]);
  if (!actie) notFound();
  const mails = await db.query.emailsUit.findMany({ where: eq(emailsUit.actieId, id), orderBy: [desc(emailsUit.createdAt)] });
  const latest = mails[0] ?? null;
  const klant = actie.inzet?.klant ?? actie.contract?.klant ?? actie.klant ?? null;
  const tevredenheid = actie.soort === "tevredenheid_medewerker" || actie.soort === "tevredenheid_jaarlijks";
  const contacten = klant?.contactpersonen ?? [];
  const formSoort = actie.soort === "tevredenheid_jaarlijks" ? "jaarlijks" : "medewerker";
  const prefillAan = tevredenheid ? (await formDefinitie(formSoort, await getSettings())).prefillAan : false;

  return (
    <div className="space-y-6">
      <PageHeader
        title={actie.titel}
        description={`${ACTIE_SOORT_LABELS[actie.soort]} · uiterlijk ${fmtDateShort(actie.vervaldatum)}`}
        actions={
          <div className="flex items-center gap-3">
            <ActieStatusBadge status={actie.status} />
            <Link href="/acties" className={buttonVariants({ variant: "outline" })}>
              Terug naar acties
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Context</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {actie.omschrijving ? <p className="text-muted-foreground">{toelichtingVoorWeergave(actie.omschrijving, todayIso())}</p> : null}
              {actie.inzet ? (
                <div className="space-y-1.5">
                  <Gegeven label="Medewerker:">
                    <Link href={`/inzetten/${actie.inzet.id}`} className="font-medium underline underline-offset-4">
                      {actie.inzet.medewerker.naam}
                    </Link>
                  </Gegeven>
                  <Gegeven label="Klant:">{actie.inzet.klant?.naam ?? "—"}</Gegeven>
                  <Gegeven label="Project:">{actie.inzet.project?.naam ?? "—"}</Gegeven>
                  <Gegeven label="Contract:">{actie.inzet.contract?.nummer ?? actie.inzet.contractnummerTekst ?? "—"}</Gegeven>
                  <Gegeven label="Looptijd:">
                    {fmtDateShort(actie.inzet.startdatum)} – {eindeTekst(actie.inzet.einddatumType, actie.inzet.einddatum, fmtDateShort)}
                  </Gegeven>
                  <Gegeven label="Tarief:">{fmtMoney(actie.inzet.tarief)}</Gegeven>
                </div>
              ) : null}
              {actie.contract && !actie.inzet ? <Gegeven label="Contract:">{actie.contract.nummer}</Gegeven> : null}
              {actie.klant && !actie.inzet ? (
                <Gegeven label="Klant:">
                  <Link href={`/klanten/${actie.klant.id}`} className="font-medium underline underline-offset-4">
                    {actie.klant.naam}
                  </Link>
                </Gegeven>
              ) : null}
              {tevredenheid ? (
                <div className="text-xs text-muted-foreground">
                  {prefillUitleg(formSoort, prefillAan)} Antwoorden op de mail gaan naar jou én de gedeelde mailbox, zodat “ik ben niet de juiste persoon” automatisch wordt
                  bijgehouden (zie <Link href="/tevredenheid" className="underline">Klanttevredenheid</Link>).
                </div>
              ) : null}
              <div className="border-t pt-3 text-xs break-words text-muted-foreground">
                Contactpersonen:{" "}
                {contacten.map((c) => `${c.naam}${c.email ? ` <${c.email}>` : ""}`).join("; ") ||
                  (klant ? (
                    <>
                      geen bekend —{" "}
                      <Link href={`/klanten/${klant.id}`} className="underline">
                        voeg toe bij de klant
                      </Link>
                    </>
                  ) : (
                    "geen bekend"
                  ))}
              </div>
              {actie.soort.startsWith("indexatie_") ? (
                <div className="text-xs text-muted-foreground">
                  Indexatiemails gaan naar de financiële contactpersoon van de klant (rol met “financieel”/“administratie”), anders naar degene die de vorige indexatieronde afhandelde volgens de mailbox.
                </div>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Concept genereren</CardTitle>
            </CardHeader>
            <CardContent>
              <GenerateForm actieId={actie.id} enabled={llmConfigured() || tevredenheid} hasDraft={Boolean(latest)} defaultInstructie={doel ? MAIL_DOEL_INSTRUCTIE[doel] : undefined} />
            </CardContent>
          </Card>
          {mails.length > 1 ? (
            <Card>
              <CardHeader>
                <CardTitle>Eerdere versies</CardTitle>
              </CardHeader>
              <CardContent className="divide-y text-xs text-muted-foreground *:py-2 *:first:pt-0 *:last:pb-0">
                {mails.slice(1).map((m) => (
                  <div key={m.id}>
                    {fmtDate(m.createdAt, "d MMM HH:mm")} · {label(MAIL_UIT_STATUS, m.status)} · {m.onderwerp}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="lg:col-span-2">
          {latest ? (
            <ConceptForm
              mail={{ id: latest.id, aan: latest.aan, cc: latest.cc, onderwerp: latest.onderwerp, body: latest.body, status: latest.status, outlookMailbox: latest.outlookMailbox }}
              actieId={actie.id}
              graph={graphConfigured()}
              mailbox={user?.mailboxUpn ?? user?.email ?? ""}
              sharedMailbox={process.env.GRAPH_SHARED_MAILBOX ?? "contracten@…"}
              suggesties={contacten.filter((c) => c.email).map((c) => ({ naam: c.naam, email: c.email! }))}
            />
          ) : (
            <Card>
              <CardContent className="text-sm text-muted-foreground">
                {llmConfigured() || tevredenheid
                  ? "Nog geen concept. Klik links op ‘Concept genereren’; daarna kun je de tekst hier aanpassen."
                  : "Nog geen concept. Automatisch schrijven is niet beschikbaar (zie links); schrijf deze mail zelf in Outlook."}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** Een gegeven in het blok Context: het label links, de waarde ernaast. */
function Gegeven({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2">
      <span className="text-muted-foreground">{label} </span>
      <span className="break-words">{children}</span>
    </div>
  );
}
