import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { EnqueteStatusBadge } from "@/components/app/status-badge";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateShort, fmtGetal } from "@/lib/format";
import { Uitklapblok } from "@/components/app/uitklapblok";
import { ENQUETE_SOORT_LABELS } from "@/lib/labels";
import { enqueteOverzicht, formDefinitie, samenvattingMetNietHerkend } from "@/lib/tevredenheid/service";
import { FLOW_ONDERWERP } from "@/lib/tevredenheid/reacties";
import { zelfdePersoon } from "@/lib/tevredenheid/reacties";
import { cn } from "@/lib/utils";
import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailsUit } from "@/lib/db/schema";
import { ExcelUploadForm, OverslaanKnop, VernieuwFormulierenButton } from "./forms";
import { zetUitnodigingTerugAction } from "./actions";

export const metadata = { title: "Klanttevredenheid" };

const OPEN = ["klaar", "verstuurd", "andere_persoon"];
/** NPS met een paar reacties is altijd 100 of −100 en zegt niets: pas tonen vanaf dit aantal. */
const NPS_VANAF = 5;

function Score({ waarde, max = 5 }: { waarde: number | string | null; max?: number }) {
  if (waarde === null || waarde === undefined) return <span className="text-muted-foreground">—</span>;
  const n = Number(waarde);
  const kleur = max === 5 ? (n >= 4 ? "text-emerald-700" : n >= 3 ? "text-amber-700" : "text-red-700") : n >= 9 ? "text-emerald-700" : n >= 7 ? "text-amber-700" : "text-red-700";
  return <span className={cn("tabular-nums font-medium", kleur)}>{max === 5 ? fmtGetal(n, 1) : n}</span>;
}

export default async function TevredenheidPage() {
  const settings = await getSettings();
  const [{ uitnodigingen, reacties }, defM, defJ] = await Promise.all([
    enqueteOverzicht(),
    formDefinitie("medewerker", settings),
    formDefinitie("jaarlijks", settings),
  ]);
  const open = uitnodigingen.filter((u) => OPEN.includes(u.status));
  const historie = uitnodigingen.filter((u) => !OPEN.includes(u.status));
  // Voor de linktekst: heeft de actie al een conceptmail ("Concept openen") of nog niet ("Concept maken")? Zelfde regel als op Acties.
  const actieIds = open.flatMap((u) => (u.actie ? [u.actie.id] : []));
  const metConcept = new Set(
    actieIds.length ? (await db.select({ actieId: emailsUit.actieId }).from(emailsUit).where(inArray(emailsUit.actieId, actieIds))).map((m) => m.actieId) : [],
  );
  const medewerkerReacties = reacties.filter((r) => r.soort === "medewerker");
  const jaarlijkseReacties = reacties.filter((r) => r.soort === "jaarlijks");
  // Alleen herkende medewerkers/klanten in de groepen; de rest als één regel "Niet herkend".
  const perMedewerker = samenvattingMetNietHerkend(medewerkerReacties, (r) => r.medewerker?.naam ?? null);
  const perKlant = samenvattingMetNietHerkend(reacties, (r) => r.klant?.naam ?? null);
  const mailbox = process.env.GRAPH_SHARED_MAILBOX ?? "de gedeelde mailbox";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Klanttevredenheid"
        description={`Medewerkerformulier een maand na de start van een inzet en daarna jaarlijks; algemeen formulier elk jaar op ${fmtDate(`2001-${settings.tevredenheidJaarlijksDatum}`, "d MMMM")}. ${settings.tevredenheidActief ? "" : "Staat uit (Instellingen)."}`}
      />

      {!defM.prefillAan ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          In het medewerkerformulier staat “vooraf ingevulde antwoorden” uit: de ontvanger moet de medewerker zelf kiezen.{" "}
          <a href="#koppeling" className="underline">
            Zie Koppeling met Microsoft Forms
          </a>
          .
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Reacties ({reacties.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ingevuld</TableHead>
                <TableHead>Soort</TableHead>
                <TableHead>Over</TableHead>
                <TableHead>Ingevuld door</TableHead>
                <TableHead className="text-right">Gem. (1–5)</TableHead>
                <TableHead className="text-right" title="Zou u CI-Engineers aanbevelen? 0 tot en met 10">
                  Aanbeveling
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reacties.map((r) => {
                const ander = r.enquete?.ontvangerNaam && r.naam && !zelfdePersoon(r.naam, r.enquete.ontvangerNaam);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums">
                      <Link href={`/tevredenheid/${r.id}`} className="hover:underline">
                        {r.ingediendOp ? fmtDateShort(r.ingediendOp) : "—"}
                      </Link>
                    </TableCell>
                    <TableCell>{ENQUETE_SOORT_LABELS[r.soort]}</TableCell>
                    <TableCell className="whitespace-normal">
                      <Link href={`/tevredenheid/${r.id}`} className="hover:underline">
                        {r.soort === "medewerker" ? `${r.medewerker?.naam ?? r.medewerkerTekst ?? "?"} · ` : ""}
                        {r.klant?.naam ?? r.organisatie ?? "?"}
                        {r.inzet?.project ? ` · ${r.inzet.project.naam}` : r.projectTekst ? ` · ${r.projectTekst}` : ""}
                      </Link>
                      {!r.enqueteId ? <span className="ml-2 text-xs text-muted-foreground max-xl:ml-0 max-xl:block">(zonder uitnodiging)</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm">
                      {[r.naam, r.functie].filter(Boolean).join(", ") || "—"}
                      {ander ? <div className="text-xs text-amber-700">aangeschreven: {r.enquete!.ontvangerNaam}</div> : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <Score waarde={r.gemiddelde} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Score waarde={r.nps} max={10} />
                    </TableCell>
                  </TableRow>
                );
              })}
              {reacties.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center whitespace-normal text-muted-foreground">
                    Nog geen reacties. Oude reacties lees je in via “Koppeling met Microsoft Forms” onderaan.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Per medewerker</CardTitle>
          </CardHeader>
          <CardContent>
            <Samenvatting {...perMedewerker} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Per klant</CardTitle>
          </CardHeader>
          <CardContent>
            <Samenvatting {...perKlant} />
            <p className="mt-2 text-xs text-muted-foreground">Medewerker- en jaarlijkse formulieren samen ({medewerkerReacties.length} + {jaarlijkseReacties.length}).</p>
          </CardContent>
        </Card>
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        NPS = het percentage dat een 9 of 10 geeft voor aanbevelen, min het percentage dat 0 tot en met 6 geeft (van −100 tot 100). Pas zinvol vanaf {NPS_VANAF} reacties; bij minder
        staat er —.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Openstaande uitnodigingen ({open.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Over</TableHead>
                <TableHead>Ontvanger</TableHead>
                <TableHead>Ronde</TableHead>
                <TableHead>Status en laatste stap</TableHead>
                <TableHead className="text-right">Doen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {open.map((u) => {
                const laatste = u.logboek[u.logboek.length - 1];
                return (
                  <TableRow key={u.id}>
                    <TableCell className="whitespace-normal">
                      {u.inzet ? (
                        <Link href={`/inzetten/${u.inzet.id}`} className="hover:underline">
                          {u.medewerker?.naam ?? "?"} · {u.klant?.naam ?? "?"}
                          {u.inzet.project ? ` · ${u.inzet.project.naam}` : ""}
                        </Link>
                      ) : (
                        <Link href={`/klanten/${u.klantId}`} className="hover:underline">
                          {u.klant?.naam ?? "?"}
                        </Link>
                      )}
                      <div className="text-xs text-muted-foreground">{u.soort === "jaarlijks" ? "Jaarlijks formulier" : "Medewerkerformulier"}</div>
                    </TableCell>
                    <TableCell className="text-sm">{u.ontvangerActueel?.naam ?? u.ontvangerActueel?.email ?? <span className="text-amber-700">nog onbekend</span>}</TableCell>
                    <TableCell className="tabular-nums">{fmtDateShort(u.ronde)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <EnqueteStatusBadge status={u.status} />
                      {laatste ? (
                        <div className="mt-1 max-w-sm text-xs text-muted-foreground">
                          {fmtDateShort(laatste.op)}: {laatste.tekst}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1 max-lg:flex-wrap">
                        {u.actie ? (
                          <Link href={`/acties/${u.actie.id}/mail`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                            {metConcept.has(u.actie.id) ? "Concept openen" : "Concept maken"}
                          </Link>
                        ) : null}
                        {u.status === "klaar" ? <OverslaanKnop id={u.id} wie={u.medewerker?.naam ?? u.klant?.naam ?? "deze uitnodiging"} /> : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {open.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center whitespace-normal text-muted-foreground">
                    Geen openstaande uitnodigingen. Nieuwe verschijnen een week vóór de ronde bij Acties.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {historie.length ? (
        <Uitklapblok titel={`Afgeronde uitnodigingen (${historie.length})`} samenvatting="Ingevuld, zonder reactie of overgeslagen; met wat er per uitnodiging gebeurde.">
          <div className="space-y-1 text-sm">
            {historie.map((u) => (
              <details key={u.id} className="rounded-md border px-3 py-1.5">
                <summary className="cursor-pointer">
                  {fmtDateShort(u.ronde)} · {ENQUETE_SOORT_LABELS[u.soort]} · {u.medewerker ? `${u.medewerker.naam} · ` : ""}
                  {u.klant?.naam ?? "?"} · <EnqueteStatusBadge status={u.status} />
                  {u.ingevuldDoorNaam ? <span className="text-muted-foreground"> door {[u.ingevuldDoorNaam, u.ingevuldDoorFunctie].filter(Boolean).join(", ")}</span> : null}
                </summary>
                {u.status === "overgeslagen" ? (
                  <form action={zetUitnodigingTerugAction} className="pt-1">
                    <input type="hidden" name="id" value={u.id} />
                    <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">
                      Terugzetten
                    </Button>
                  </form>
                ) : null}
                <ul className="mt-1 space-y-0.5 pb-1 text-xs text-muted-foreground">
                  {u.logboek.map((l, i) => (
                    <li key={i}>
                      {fmtDate(l.op, "d MMM yyyy HH:mm")}: {l.tekst}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </Uitklapblok>
      ) : null}

      <Uitklapblok
        id="koppeling"
        titel="Koppeling met Microsoft Forms"
        samenvatting="Welke formulieren, hoe reacties automatisch binnenkomen (Power Automate) en oude reacties inlezen."
      >
        <div className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            De links naar de formulieren, de datum van de jaarlijkse ronde en aan/uit stel je in bij{" "}
            <Link href="/instellingen" className="underline">
              Instellingen → Klanttevredenheid
            </Link>
            .
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            {[defM, defJ].map((d, i) => (
              <div key={d.id} className="rounded-md border p-3">
                <div className="font-medium">{i === 0 ? "Medewerkerformulier" : "Jaarlijks formulier"}</div>
                <div className="text-xs text-muted-foreground">
                  <a href={d.url} target="_blank" rel="noreferrer" className="underline">
                    {d.titel || d.id.slice(0, 16) + "…"}
                  </a>{" "}
                  · {d.vragen.length} vragen · {d.bron === "forms" ? "net opgehaald" : d.bron === "cache" ? "opgeslagen versie" : "ingebouwde versie"}
                </div>
                {i === 0 && !d.prefillAan ? (
                  <div className="mt-1 text-xs text-amber-700">
                    “Vooraf ingevulde antwoorden” staat uit in Forms: de link vult organisatie, medewerker en project dan niet in. Zet het aan via ··· → Instellingen in het formulier en klik
                    daarna op “Formulieren opnieuw ophalen”.
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <VernieuwFormulierenButton />

          <details className="rounded-md border p-3">
            <summary className="cursor-pointer font-medium">Power Automate: reacties automatisch naar de mailbox (eenmalig, per formulier)</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 wrap-anywhere text-muted-foreground">
              <li>
                Je moet eigenaar of mede-eigenaar van het formulier zijn (in Forms: <em>Delen → Samenwerken</em>), anders ziet Power Automate het niet. Of maak een kopie onder je eigen
                account en zet de nieuwe link bij Instellingen.
              </li>
              <li>
                Power Automate → <em>Maken → Geautomatiseerde cloudstroom</em>. Trigger: Microsoft Forms <em>Wanneer een nieuw antwoord wordt verzonden</em> (When a new response is
                submitted), kies het formulier.
              </li>
              <li>
                Stap: Microsoft Forms <em>Reactiedetails ophalen</em> (Get response details), zelfde formulier, Antwoord-id = <em>Antwoord-id</em> uit de trigger.
              </li>
              <li>
                Stap: Office 365 Outlook <em>Een e-mail verzenden (V2)</em>. Aan: <code>{mailbox}</code>. Onderwerp: <code>{FLOW_ONDERWERP} </code> gevolgd door <em>Antwoord-id</em>.
                Hoofdtekst: via <em>Expressie</em> <code>string(body(&apos;Reactiedetails_ophalen&apos;))</code> (de naam tussen de quotes is de titel van stap 3, spaties worden
                underscores; in het Engels <code>Get_response_details</code>).
              </li>
              <li>Opslaan en één keer testen: de reactie verschijnt hier binnen een paar minuten (de mailbox leest de mail en koppelt hem aan de uitnodiging).</li>
            </ol>
          </details>

          <div>
            <div className="mb-1 font-medium">Oude reacties inlezen (Excel-export uit Forms)</div>
            <p className="mb-2 text-xs text-muted-foreground">
              In Forms: <em>Antwoorden → Openen in Excel / Antwoorden downloaden</em>. Voor de reacties van vóór de koppeling, of als terugval. Dubbele reacties worden herkend.
            </p>
            <ExcelUploadForm />
          </div>
        </div>
      </Uitklapblok>

    </div>
  );
}

function Samenvatting({ rijen, nietHerkend }: { rijen: Array<{ naam: string; aantal: number; gemiddelde: number | null; nps: number | null }>; nietHerkend: number }) {
  if (!rijen.length && !nietHerkend) return <p className="text-sm text-muted-foreground">Nog geen reacties.</p>;
  return (
    <Table className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
      <TableHeader>
        <TableRow>
          <TableHead>Naam</TableHead>
          <TableHead className="text-right">Reacties</TableHead>
          <TableHead className="text-right">Gem. (1–5)</TableHead>
          <TableHead className="text-right">NPS</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rijen.map((r) => (
          <TableRow key={r.naam}>
            <TableCell className="whitespace-normal">{r.naam}</TableCell>
            <TableCell className="text-right tabular-nums">{r.aantal}</TableCell>
            <TableCell className="text-right">
              <Score waarde={r.gemiddelde} />
            </TableCell>
            <TableCell className="text-right tabular-nums" title={r.aantal < NPS_VANAF ? `Pas vanaf ${NPS_VANAF} reacties` : undefined}>
              {r.aantal >= NPS_VANAF && r.nps !== null ? r.nps : "—"}
            </TableCell>
          </TableRow>
        ))}
        {nietHerkend ? (
          <TableRow>
            <TableCell colSpan={4} className="whitespace-normal text-muted-foreground">
              Niet herkend ({nietHerkend}): telt niet mee; koppel ze via de reactie.
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  );
}
