import Link from "next/link";
import { eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { StatusLabel } from "@/components/app/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/lib/db";
import { facturatiePeriodes } from "@/lib/db/schema";
import { fmtDateShort } from "@/lib/format";
import { buren, openInEerderePeriodes } from "@/lib/facturatie/scherm";
import { togglePeriode } from "./actions";
import { IedereenGefactureerdKnop, Opmerking, Vinkje } from "./forms";
import { cn } from "@/lib/utils";

/** Op smal scherm is een regel een raster: medewerker | urenbon | gefactureerd, en daaronder de opmerking over de hele breedte. */
const SMAL_RIJ = "max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem]";

/** Een th in dat raster is geen tabelcel meer: zo staat de tekst toch in het midden van de kopregel. */
const SMAL_KOP = "max-lg:flex max-lg:items-center";

/** Vorige of volgende periode bestaat niet: zelfde plek en maat als de knop, maar grijs. */
const BLADEREN_UIT = cn(buttonVariants({ variant: "ghost", size: "lg" }), "pointer-events-none text-muted-foreground/60");

type PeriodeKort = { id: string; jaar: number; nummer: number; startdatum: string; einddatum: string; weken: string | null; status: string; regels: Array<{ gefactureerd: boolean }> };

/** Alle periodes met alleen het vinkje "gefactureerd" per regel: voor bladeren en de melding over eerdere periodes. */
export async function allePeriodesKort(): Promise<PeriodeKort[]> {
  return db.query.facturatiePeriodes.findMany({
    columns: { id: true, jaar: true, nummer: true, startdatum: true, einddatum: true, weken: true, status: true },
    with: { regels: { columns: { gefactureerd: true } } },
  });
}

const periodeNaam = (p: { jaar: number; nummer: number }) => `${p.jaar} · Periode ${p.nummer}`;
const wekenTekst = (w: string | null) => (w ? ` (weken ${w.replace("-", "–")})` : "");

/** De afvinklijst van één periode, met bladeren naar vorige/volgende en een seintje over eerdere periodes. */
export async function PeriodeWeergave({ id, periodes }: { id: string; periodes: PeriodeKort[] }) {
  const p = await db.query.facturatiePeriodes.findFirst({
    where: eq(facturatiePeriodes.id, id),
    with: { regels: { with: { inzet: { with: { medewerker: true, klant: true, project: true } } } } },
  });
  if (!p) return null;
  const regels = [...p.regels].sort((a, b) => a.inzet.medewerker.naam.localeCompare(b.inzet.medewerker.naam));
  const { vorige, volgende } = buren(periodes, p.id);
  const eerderOpen = openInEerderePeriodes(periodes, p.startdatum);
  const aantalGefactureerd = regels.filter((r) => r.gefactureerd).length;
  const afgerond = p.status === "afgerond";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Facturatie"
        actions={
          <Link href="/facturatie/overzicht" className={buttonVariants({ variant: "outline" })}>
            Alle periodes
          </Link>
        }
      />

      <nav aria-label="Periode kiezen" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-2.5">
        {vorige ? (
          <Link href={`/facturatie/${vorige.id}`} className={buttonVariants({ variant: "ghost", size: "lg" })} title={periodeNaam(vorige)}>
            <ChevronLeft className="size-4" aria-hidden /> vorige periode
          </Link>
        ) : (
          <span className={BLADEREN_UIT}>
            <ChevronLeft className="size-4" aria-hidden /> vorige periode
          </span>
        )}
        <div className="order-first w-full min-w-0 text-center sm:order-none sm:w-auto sm:flex-1">
          <div className="font-semibold">
            {periodeNaam(p)}
            <span className="font-normal text-muted-foreground">{wekenTekst(p.weken)}</span>
            {afgerond ? (
              <StatusLabel toon="goed" className="ml-2 align-text-bottom">
                Afgerond
              </StatusLabel>
            ) : null}
          </div>
          <div className="text-xs text-muted-foreground">
            {fmtDateShort(p.startdatum)} t/m {fmtDateShort(p.einddatum)} · {aantalGefactureerd} van {regels.length} gefactureerd
          </div>
        </div>
        {volgende ? (
          <Link href={`/facturatie/${volgende.id}`} className={buttonVariants({ variant: "ghost", size: "lg" })} title={periodeNaam(volgende)}>
            volgende <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : (
          <span className={BLADEREN_UIT}>
            volgende <ChevronRight className="size-4" aria-hidden />
          </span>
        )}
      </nav>

      {eerderOpen.length > 0 ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <Link href={`/facturatie/${eerderOpen[0].id}`} className="font-medium underline-offset-2 hover:underline">
            In periode {eerderOpen[0].nummer}
            {eerderOpen[0].jaar !== p.jaar ? ` van ${eerderOpen[0].jaar}` : ""} {eerderOpen[0].open === 1 ? "staat nog 1 persoon open" : `staan nog ${eerderOpen[0].open} mensen open`} →
          </Link>
          {eerderOpen.length > 1 ? (
            <span>
              {" "}
              Ook nog open:{" "}
              {eerderOpen.slice(1, 3).map((e, i) => (
                <span key={e.id}>
                  {i > 0 ? ", " : null}
                  <Link href={`/facturatie/${e.id}`} className="underline-offset-2 hover:underline">
                    periode {e.nummer}
                    {e.jaar !== p.jaar ? ` van ${e.jaar}` : ""} ({e.open})
                  </Link>
                </span>
              ))}
              {eerderOpen.length > 3 ? (
                <>
                  {" en "}
                  <Link href="/facturatie/overzicht" className="underline-offset-2 hover:underline">
                    {eerderOpen.length - 3} {eerderOpen.length - 3 === 1 ? "eerdere periode" : "eerdere periodes"}
                  </Link>
                </>
              ) : null}
              .
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border">
        {/* Smal scherm: elke regel als raster met de opmerking op een eigen regel onder de vinkjes, zodat alles in beeld is. */}
        <Table className="max-lg:block">
          <TableHeader className="max-lg:block">
            <TableRow className={SMAL_RIJ}>
              <TableHead className={SMAL_KOP}>Medewerker</TableHead>
              <TableHead className="hidden lg:table-cell">Klant / project</TableHead>
              <TableHead className={cn(SMAL_KOP, "text-center max-lg:justify-center max-lg:px-1")}>
                <span className="lg:hidden">Urenbon</span>
                <span className="hidden lg:inline">Urenbon ontvangen</span>
              </TableHead>
              <TableHead className={cn(SMAL_KOP, "text-center max-lg:justify-center max-lg:px-1")}>
                <span className="lg:hidden">Gefact.</span>
                <span className="hidden lg:inline">Gefactureerd</span>
              </TableHead>
              <TableHead className="hidden lg:table-cell xl:w-88">Opmerking</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-lg:block">
            {regels.map((r) => {
              const klant = r.inzet.klant;
              const eisen = [klant?.portal ? (/^portal/i.test(klant.portal) ? klant.portal : `Portal: ${klant.portal}`) : null, klant?.factuurEisen?.trim() || null].filter(Boolean).join(" · ");
              const klantProject = (
                <>
                  {klant?.naam ?? "—"}
                  {r.inzet.project ? <span className="text-muted-foreground"> · {r.inzet.project.naam}</span> : null}
                  {eisen ? (
                    <div className="line-clamp-2 max-w-md text-xs text-muted-foreground" title={eisen}>
                      {eisen}
                    </div>
                  ) : null}
                </>
              );
              return (
                <TableRow key={r.id} className={cn(SMAL_RIJ, r.gefactureerd ? "bg-emerald-50/50" : !r.urenbonOntvangen ? "bg-amber-50/40" : "")}>
                  <TableCell className="whitespace-normal font-medium lg:min-w-36 xl:whitespace-nowrap">
                    <Link href={`/inzetten/${r.inzetId}`} className="hover:underline">
                      {r.inzet.medewerker.naam}
                    </Link>
                    <div className="whitespace-normal text-sm font-normal lg:hidden">{klantProject}</div>
                  </TableCell>
                  <TableCell className="hidden whitespace-normal text-sm lg:table-cell">{klantProject}</TableCell>
                  <TableCell className="text-center max-lg:px-1 max-lg:pt-1.5">
                    <Vinkje id={r.id} veld="urenbonOntvangen" waarde={r.urenbonOntvangen} label={`Urenbon ontvangen van ${r.inzet.medewerker.naam}`} />
                  </TableCell>
                  <TableCell className="text-center max-lg:px-1 max-lg:pt-1.5">
                    <Vinkje id={r.id} veld="gefactureerd" waarde={r.gefactureerd} label={`${r.inzet.medewerker.naam} gefactureerd`} />
                  </TableCell>
                  <TableCell className="max-lg:col-span-3 max-lg:pt-0">
                    <Opmerking id={r.id} waarde={r.opmerking ?? ""} />
                  </TableCell>
                </TableRow>
              );
            })}
            {regels.length === 0 ? (
              <TableRow className="max-lg:block">
                <TableCell colSpan={5} className="py-6 text-center whitespace-normal max-lg:block text-muted-foreground">
                  Nog niemand aan het werk in deze periode.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <IedereenGefactureerdKnop periodeId={p.id} open={regels.length - aantalGefactureerd} />
        <form action={togglePeriode} className="space-y-1 sm:ml-auto sm:text-right">
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="status" value={afgerond ? "open" : "afgerond"} />
          <Button type="submit" variant="outline" size="sm">
            {afgerond ? "Heropenen" : "Periode afronden"}
          </Button>
          <p className="max-w-xs text-xs text-muted-foreground">
            {afgerond
              ? "Deze periode is afgerond en telt niet mee in de melding over openstaande periodes."
              : "Afronden betekent: klaar met deze periode. Hij telt dan niet meer mee in de melding over openstaande periodes."}
          </p>
        </form>
      </div>
    </div>
  );
}
