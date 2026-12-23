import { asc, desc } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { stijlVoorbeelden, users } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { effectieveStijl } from "@/lib/llm/default-stijl";
import { graphConfigured } from "@/lib/graph/client";
import { llmConfigured, LLM_MODEL } from "@/lib/llm/client";
import { fmtDate, fmtDateShort } from "@/lib/format";
import { label } from "@/lib/labels";
import { SectieKop } from "@/components/app/sectie-kop";
import { Uitklapblok } from "@/components/app/uitklapblok";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/current-user";
import { tenantControle } from "@/lib/auth/allowlist";
import { RegelsForm, TevredenheidForm, StijlForm, VoorbeeldForm, UserForm, RenewButton, SentImport, MaandoverzichtButton } from "./forms";
import { bouwMaandoverzicht, laadOverzichtInput } from "@/lib/reminders/maandoverzicht";
import { deleteVoorbeeld, toggleVoorbeeld } from "./actions";

export const metadata = { title: "Instellingen" };

const STIJL_SOORT_LABELS: Record<string, string> = { algemeen: "Algemeen", verlenging: "Verlenging", indexatie: "Indexatie", contract_opvragen: "Contract opvragen" };
const STIJL_BRON_LABELS: Record<string, string> = { handmatig: "Zelf toegevoegd", sent_items: "Uit Verzonden items", bewerkt_concept: "Uit een conceptmail" };

export default async function InstellingenPage() {
  const [settings, voorbeelden, userRows, subs, delta, me, overzichtInput] = await Promise.all([
    getSettings(),
    db.query.stijlVoorbeelden.findMany({ orderBy: [desc(stijlVoorbeelden.createdAt)] }),
    db.query.users.findMany({ orderBy: [asc(users.naam)] }),
    db.query.graphSubscriptions.findMany(),
    db.query.deltaLinks.findMany(),
    getCurrentUser(),
    laadOverzichtInput(),
  ]);
  const maandoverzicht = bouwMaandoverzicht(overzichtInput);
  const isAdmin = me?.role === "admin";

  const mailbox = graphConfigured();
  const claude = llmConfigured();
  const NIET_INGESTELD = "Niet ingesteld — vraag de beheerder";

  return (
    <div className="space-y-6">
      <PageHeader title="Instellingen" description="Bovenaan wat je af en toe aanpast; daaronder, ingeklapt, voorbeelden, gebruikers en de koppelingen." />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Bewakingsregels</CardTitle>
            <p className="text-sm text-muted-foreground">Wanneer de app een actie klaarzet en wanneer de herinneringsmail gaat.</p>
          </CardHeader>
          <CardContent>
            <RegelsForm settings={settings} isAdmin={isAdmin} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Klanttevredenheid</CardTitle>
            <p className="text-sm text-muted-foreground">
              Een week vóór de ronde staat bij Acties een uitnodiging klaar; jij verstuurt hem. Hoe antwoorden en ingevulde formulieren binnenkomen (Forms en Power Automate) staat
              op de pagina{" "}
              <Link href="/tevredenheid#koppeling" className="underline">
                Klanttevredenheid
              </Link>
              .
            </p>
          </CardHeader>
          <CardContent>
            <TevredenheidForm settings={settings} isAdmin={isAdmin} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Schrijfstijl en handtekening</CardTitle>
          <p className="text-sm text-muted-foreground">Hoe de conceptmails klinken en waarmee ze eindigen.</p>
        </CardHeader>
        <CardContent>
          <StijlForm settings={{ ...settings, ...effectieveStijl(settings) }} isAdmin={isAdmin} />
        </CardContent>
      </Card>

      <div className="space-y-3">
        <SectieKop titel="Zelden nodig" />

        <Uitklapblok
          titel="Voorbeeld van het maandoverzicht"
          samenvatting={`Op dag ${settings.maandoverzichtDag} van de maand naar ${settings.maandoverzichtOntvangers || "(geen ontvangers)"}${settings.maandoverzichtActief ? "" : " — nu uitgeschakeld"}. Ontvangers en dag stel je in bij Bewakingsregels.`}
        >
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Zo ziet het overzicht van lopende en toekomstige inzetten er vandaag uit:</p>
            <div className="max-h-[32rem] overflow-auto rounded-md border bg-white p-3 text-black">
              <p className="mb-2 text-xs text-muted-foreground">Onderwerp: {maandoverzicht.onderwerp}</p>
              {/* Eigen, ge-escapete HTML uit bouwMaandoverzicht; dit is wat de directie in de mail ziet. */}
              <div dangerouslySetInnerHTML={{ __html: maandoverzicht.html }} />
            </div>
            <MaandoverzichtButton enabled={mailbox} ontvangers={settings.maandoverzichtOntvangers} isAdmin={isAdmin} />
          </div>
        </Uitklapblok>

        <Uitklapblok titel={`Voorbeeldmails (${voorbeelden.length})`} samenvatting="Mails die als toonvoorbeeld meegaan bij het schrijven van concepten.">
          <p className="mb-3 text-xs text-muted-foreground">
            Voeg eigen mails toe, haal ze op uit je Verzonden items, of vink bij een conceptmail ‘bewaar als stijlvoorbeeld’ aan.
          </p>
          <div className="space-y-2">
            {voorbeelden.map((v) => (
              <details key={v.id} className={`rounded-md border px-3 py-2 text-sm ${v.actief ? "" : "opacity-60"}`}>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span>
                    <span className="font-medium">{v.titel ?? "(zonder titel)"}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {label(STIJL_SOORT_LABELS, v.soort)} · {label(STIJL_BRON_LABELS, v.bron)} · {fmtDateShort(v.createdAt)}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <form action={toggleVoorbeeld}>
                      <input type="hidden" name="id" value={v.id} />
                      <input type="hidden" name="actief" value={v.actief ? "false" : "true"} />
                      <Button type="submit" size="sm" variant="ghost" className="h-7 px-2 text-xs">
                        {v.actief ? "Uitzetten" : "Aanzetten"}
                      </Button>
                    </form>
                    <form action={deleteVoorbeeld}>
                      <input type="hidden" name="id" value={v.id} />
                      <Button type="submit" size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive">
                        Verwijder
                      </Button>
                    </form>
                  </span>
                </summary>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-muted-foreground">{v.tekst}</pre>
              </details>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            <VoorbeeldForm />
            <SentImport enabled={mailbox} />
          </div>
        </Uitklapblok>

        <Uitklapblok titel={`Gebruikers (${userRows.length})`} samenvatting="Wie kan inloggen, met welke rol en welke eigen mailbox.">
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Een gebruiker verschijnt hier na de eerste keer inloggen (wie mag inloggen, stelt de beheerder in). Actiehouders uit de oude Excel-lijst hebben soms nog een tijdelijk
              adres; zet het juiste e-mailadres zodat herinneringen en Outlook-concepten goed terechtkomen.
            </p>
            {userRows.map((u) => (
              <UserForm key={u.id} user={u} canEdit={isAdmin} />
            ))}
          </div>
        </Uitklapblok>

        <Uitklapblok
          titel="Koppelingen en beheer"
          samenvatting={`Koppeling met de mailbox: ${mailbox ? "ingesteld" : "niet ingesteld"} · Automatisch schrijven en uitlezen: ${claude ? "ingesteld" : "niet ingesteld"}`}
        >
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium">
                Koppeling met de mailbox <span className="text-xs font-normal text-muted-foreground">Microsoft Graph</span>
              </div>
              <div className="text-muted-foreground">
                {mailbox
                  ? `Ingesteld · gedeelde mailbox ${process.env.GRAPH_SHARED_MAILBOX}: leest contracten in en stuurt interne herinneringen. Mails aan klanten gaan vanuit je eigen mailbox.`
                  : `${NIET_INGESTELD}. Zonder deze koppeling komen er geen nieuwe mails binnen en kun je niet vanuit de app versturen.`}
              </div>
            </div>
            <div>
              <div className="font-medium">
                Nieuwe mails direct ontvangen <span className="text-xs font-normal text-muted-foreground">webhook</span>
              </div>
              {subs.map((sub) => (
                <div key={sub.id} className="text-muted-foreground">
                  Actief tot {fmtDate(sub.expiration, "dd-MM-yyyy HH:mm")}
                </div>
              ))}
              {subs.length === 0 ? <div className="text-muted-foreground">Niet actief; de dagelijkse controle zet het aan zodra de mailbox gekoppeld is.</div> : null}
              {delta.length ? <div className="text-xs text-muted-foreground">Mailbox bijgehouden sinds {fmtDate(delta[0].updatedAt, "dd-MM-yyyy HH:mm")}</div> : null}
              <div className="mt-2">
                <RenewButton enabled={mailbox} isAdmin={isAdmin} />
              </div>
            </div>
            <div>
              <div className="font-medium">
                Automatisch schrijven en uitlezen <span className="text-xs font-normal text-muted-foreground">Claude</span>
              </div>
              <div className="text-muted-foreground">
                {claude ? `Ingesteld (model ${LLM_MODEL}).` : `${NIET_INGESTELD}. Zonder deze koppeling worden mails niet automatisch uitgelezen en schrijft de app geen concepten.`}
              </div>
            </div>
            <div>
              <div className="font-medium">
                Automatische dagelijkse controle <span className="text-xs font-normal text-muted-foreground">cron</span>
              </div>
              <div className="text-muted-foreground">Elke dag haalt de app nieuwe mails op, werkt de acties bij, maakt facturatieperiodes aan en stuurt de herinneringen.</div>
            </div>
            {isAdmin ? <TenantRegel t={tenantControle()} /> : null}
          </div>
        </Uitklapblok>
      </div>
    </div>
  );
}

/** Of inloggen alleen vanuit de eigen Microsoft-omgeving kan (lib/auth/allowlist.ts); zonder de tenant-id prijs te geven. */
function TenantRegel({ t }: { t: ReturnType<typeof tenantControle> }) {
  return (
    <div>
      <div className="font-medium">
        Inloggen alleen vanuit de eigen Microsoft-omgeving: {t.aan ? "aan" : "uit"} <span className="text-xs font-normal text-muted-foreground">tenantcontrole</span>
      </div>
      {t.aan ? (
        <div className="text-muted-foreground">
          Ingesteld via {t.bron === "AZURE_TENANT_ID" ? "AZURE_TENANT_ID" : "de inlog-URL (issuer)"} · omgeving eindigt op …{t.laatste4}.
        </div>
      ) : (
        <div className="text-amber-800">Zet AZURE_TENANT_ID op Vercel (zelfde waarde als GRAPH_TENANT_ID) en deploy opnieuw.</div>
      )}
    </div>
  );
}
