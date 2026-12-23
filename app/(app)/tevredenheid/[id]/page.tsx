import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/db";
import { enqueteReacties, enquetes } from "@/lib/db/schema";
import { Button, buttonVariants } from "@/components/ui/button";
import { koppelAanUitnodiging } from "../actions";
import { fmtDate, fmtGetal } from "@/lib/format";
import { ENQUETE_SOORT_LABELS, ENQUETE_STATUS_LABELS } from "@/lib/labels";

export const metadata = { title: "Reactie klanttevredenheid" };

export default async function ReactiePage({ params }: PageProps<"/tevredenheid/[id]">) {
  const { id } = await params;
  const r = await db.query.enqueteReacties.findFirst({
    where: eq(enqueteReacties.id, id),
    with: { medewerker: true, klant: true, enquete: true, inzet: { with: { project: true } } },
  });
  if (!r) notFound();
  // Losse reactie: openstaande uitnodigingen van dezelfde soort om hem handmatig aan te koppelen.
  const openUitnodigingen = r.enquete
    ? []
    : await db.query.enquetes.findMany({
        where: and(eq(enquetes.soort, r.soort), inArray(enquetes.status, ["klaar", "verstuurd", "andere_persoon"])),
        with: { medewerker: true, klant: true, inzet: { with: { project: true } } },
        orderBy: [desc(enquetes.ronde)],
      });
  const over = r.soort === "medewerker" ? `${r.medewerker?.naam ?? r.medewerkerTekst ?? "?"} bij ${r.klant?.naam ?? r.organisatie ?? "?"}` : (r.klant?.naam ?? r.organisatie ?? "?");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Klanttevredenheid ${over}`}
        description={`${ENQUETE_SOORT_LABELS[r.soort]}formulier · ingevuld ${r.ingediendOp ? fmtDate(r.ingediendOp, "d MMMM yyyy HH:mm") : "(datum onbekend)"} door ${[r.naam, r.functie].filter(Boolean).join(", ") || "onbekend"}`}
        actions={
          <Link href="/tevredenheid" className={buttonVariants({ variant: "outline" })}>
            Terug
          </Link>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Antwoorden</CardTitle>
          </CardHeader>
          <CardContent className="-my-2.5 divide-y text-sm">
            {r.antwoorden.map((a, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <div className="text-muted-foreground">{a.vraag}</div>
                <div className="font-medium break-words whitespace-pre-wrap">
                  {a.antwoord === null || a.antwoord === "" ? "—" : a.type === "Rating" ? `${"★".repeat(Number(a.antwoord))}${"☆".repeat(Math.max(0, 5 - Number(a.antwoord)))} (${a.antwoord})` : String(a.antwoord)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="lg:self-start">
          <CardHeader>
            <CardTitle>Koppeling</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div>Gemiddelde: {fmtGetal(r.gemiddelde, 1)} (1–5) · Aanbeveling: {r.nps === null || r.nps === undefined ? "—" : `${r.nps}/10`}</div>
            <div>
              Klant: {r.klant ? <Link href={`/klanten/${r.klant.id}`} className="underline underline-offset-4">{r.klant.naam}</Link> : <span className="text-muted-foreground">niet herkend ({r.organisatie ?? "leeg"})</span>}
            </div>
            {r.soort === "medewerker" ? (
              <div>
                Medewerker:{" "}
                {r.medewerker ? <Link href={`/medewerkers/${r.medewerker.id}`} className="underline underline-offset-4">{r.medewerker.naam}</Link> : <span className="text-muted-foreground">niet herkend ({r.medewerkerTekst ?? "leeg"})</span>}
              </div>
            ) : null}
            {r.inzet ? (
              <div>
                Inzet:{" "}
                <Link href={`/inzetten/${r.inzet.id}`} className="underline underline-offset-4">
                  {r.inzet.project?.naam ?? "bekijk"}
                </Link>
              </div>
            ) : null}
            <div>
              Uitnodiging:{" "}
              {r.enquete ? `${ENQUETE_STATUS_LABELS[r.enquete.status]}, ${r.enquete.ontvangerNaam ?? r.enquete.ontvangerEmail ? `aangeschreven: ${r.enquete.ontvangerNaam ?? r.enquete.ontvangerEmail}` : "ontvanger onbekend"}` : <span className="text-muted-foreground">geen (niet automatisch te koppelen, of handmatig verstuurd)</span>}
            </div>
            {!r.enquete && openUitnodigingen.length ? (
              <form action={koppelAanUitnodiging} className="space-y-2 pt-1">
                <input type="hidden" name="reactieId" value={r.id} />
                <select name="enqueteId" required defaultValue="" className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs">
                  <option value="" disabled>
                    Kies de uitnodiging…
                  </option>
                  {openUitnodigingen.map((u) => (
                    <option key={u.id} value={u.id}>
                      {[u.medewerker?.naam, u.klant?.naam, u.inzet?.project?.naam].filter(Boolean).join(" · ")} · ronde {fmtDate(u.ronde, "d MMM yyyy")} · {ENQUETE_STATUS_LABELS[u.status]}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" variant="outline">
                  Koppel aan uitnodiging
                </Button>
              </form>
            ) : null}
            <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">Bron: {r.bron === "flow" ? "Power Automate-mail" : "Excel-export"}</div>
            {r.enquete?.logboek.length ? (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {r.enquete.logboek.map((l, i) => (
                  <li key={i}>
                    {fmtDate(l.op, "d MMM yyyy")}: {l.tekst}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
