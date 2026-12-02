import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { InzetFaseCel } from "@/components/app/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { aantalNaTeLopen, INZET_FILTER_LABELS, listInzetten, parseInzetFilter, type InzetFilter, type InzetMetRelaties } from "@/lib/queries/inzetten";
import { listKlanten, listMedewerkers, listProjecten } from "@/lib/queries/master";
import { fmtDateShort, fmtMoney, todayIso } from "@/lib/format";
import { aantal, eindeTekst } from "@/lib/labels";
import { inzetFase, oudeStatusNalopen } from "@/lib/inzetten/fase";
import { NieuweInzet } from "./nieuwe-inzet";
import { KloptZoKnop } from "./klopt-zo-knop";
import { parseSort, sorteerInzetten } from "@/lib/inzetten/sort";
import { SortHeader } from "@/components/app/sort-header";

export const metadata = { title: "Inzetten" };

export default async function InzettenPage({ searchParams }: PageProps<"/inzetten">) {
  const sp = await searchParams;
  const { status, doorverwijzen } = parseInzetFilter(sp.status);
  // Oude waarden (?status=lopend, ?status=contract_wachten, …) gaan naar het filter dat er nu bij hoort.
  if (doorverwijzen) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "status") qs.set(k, v);
    if (status !== "actueel") qs.set("status", status);
    redirect(qs.size ? `/inzetten?${qs}` : "/inzetten");
  }
  const today = todayIso();
  const filter: InzetFilter = {
    status,
    klantId: typeof sp.klant === "string" && sp.klant ? sp.klant : undefined,
    q: typeof sp.q === "string" && sp.q ? sp.q : undefined,
    today,
  };
  const sort = parseSort(sp);
  const nieuw = sp.nieuw === "1";
  const [gevonden, klanten, medewerkers, projecten, naTeLopen] = await Promise.all([
    listInzetten(filter),
    listKlanten({ today }),
    nieuw ? listMedewerkers({ today }) : [],
    nieuw ? listProjecten() : [],
    aantalNaTeLopen(),
  ]);
  const filtersActief = !!(filter.q || filter.klantId || status !== "actueel");
  const rows = sorteerInzetten(gevonden, sort.kolom, sort.dir, today);
  // Filters die in de koppen en het formulier behouden blijven bij sorteren.
  const urlFilter = { status: status === "actueel" ? undefined : status, klant: filter.klantId, q: filter.q };

  return (
    <div>
      <PageHeader
        title="Inzetten"
        description="Wie zit waar, op welk contract en tegen welk tarief."
        actions={
          nieuw ? null : (
            <Link href="/inzetten?nieuw=1" className={buttonVariants()}>
              <Plus className="size-4" aria-hidden /> Nieuwe inzet
            </Link>
          )
        }
      />

      {nieuw ? (
        <NieuweInzet
          medewerkers={medewerkers.map((m) => m.naam)}
          klanten={klanten.map((k) => ({ id: k.id, label: k.naam }))}
          projecten={projecten.map((p) => ({ id: p.id, label: p.naam, klantId: p.klantId }))}
        />
      ) : null}

      {naTeLopen > 0 && status !== "nalopen" ? (
        <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {naTeLopen === 1 ? "1 inzet stond" : `${naTeLopen} inzetten stonden`} op ‘In contact’ of ‘Verlengen’. Die statussen bestaan niet meer: loop na of het klopt.{" "}
          <Link href="/inzetten?status=nalopen" className="font-medium underline underline-offset-4">
            Nalopen
          </Link>
        </p>
      ) : null}

      <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="sort" value={sort.kolom} />
        <input type="hidden" name="dir" value={sort.dir} />
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="q">
            Zoeken
          </label>
          <Input id="q" name="q" placeholder="Naam, klant, project, contractnummer…" defaultValue={filter.q ?? ""} className="w-72 max-w-full" />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="status">
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className="h-9 rounded-md border bg-background px-2 text-sm">
            {Object.entries(INZET_FILTER_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
            {status === "nalopen" ? <option value="nalopen">Na te lopen (oude status)</option> : null}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground" htmlFor="klant">
            Klant
          </label>
          <select id="klant" name="klant" defaultValue={filter.klantId ?? ""} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="">Alle klanten</option>
            {klanten.map((k) => (
              <option key={k.id} value={k.id}>
                {k.naam}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        {filtersActief ? (
          <Link href="/inzetten" className={buttonVariants({ variant: "ghost" })}>
            Filters wissen
          </Link>
        ) : null}
        <span className="text-sm text-muted-foreground">{aantal(rows.length, "inzet", "inzetten")}</span>
      </form>

      {status === "nalopen" ? (
        <NalopenLijst rows={rows} today={today} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHeader kolom="medewerker" label="Medewerker" huidig={sort} params={urlFilter} titel="Sorteer op achternaam" />
                <SortHeader kolom="klant" label="Klant" huidig={sort} params={urlFilter} />
                <SortHeader kolom="project" label="Project" huidig={sort} params={urlFilter} />
                <SortHeader kolom="contract" label="Contract" huidig={sort} params={urlFilter} />
                <SortHeader kolom="tarief" label="Tarief" huidig={sort} params={urlFilter} className="text-right" />
                <SortHeader kolom="start" label="Start" huidig={sort} params={urlFilter} />
                <SortHeader kolom="einde" label="Einde" huidig={sort} params={urlFilter} />
                <SortHeader kolom="status" label="Status" huidig={sort} params={urlFilter} />
                <SortHeader kolom="contactpersoon" label="Contactpersoon" huidig={sort} params={urlFilter} />
                <SortHeader kolom="actiehouder" label="Actiehouder" huidig={sort} params={urlFilter} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((i) => (
                <TableRow key={i.id} className={inzetFase(i, today) === "einde_verstreken" ? "bg-red-50/40" : undefined}>
                  <TableCell className="min-w-36 font-medium whitespace-normal">
                    <Link href={`/inzetten/${i.id}`} className="hover:underline">
                      {i.medewerker.naam}
                    </Link>
                    {i.inzetOmvang ? <div className="text-xs text-muted-foreground">{i.inzetOmvang}</div> : null}
                  </TableCell>
                  <TableCell className="min-w-36 whitespace-normal">
                    {i.klant ? (
                      <Link href={`/klanten/${i.klant.id}`} className="hover:underline">
                        {i.klant.naam}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="min-w-28 whitespace-normal">{i.project?.naam ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {i.contract ? (
                      <Link href={`/contracten/${i.contract.id}`} className="hover:underline">
                        {i.contract.nummer}
                      </Link>
                    ) : (
                      (i.contractnummerTekst ?? "—")
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(i.tarief)}</TableCell>
                  <TableCell className="tabular-nums">{fmtDateShort(i.startdatum)}</TableCell>
                  <TableCell className="tabular-nums">
                    {inzetFase(i, today) === "einde_verstreken" ? (
                      <span className="font-medium text-red-700" title="De einddatum is verstreken en er is nog niet vastgelegd of de inzet stopt of wordt verlengd">
                        {fmtDateShort(i.einddatum)}
                      </span>
                    ) : (
                      eindeTekst(i.einddatumType, i.einddatum, fmtDateShort)
                    )}
                  </TableCell>
                  <TableCell>
                    <InzetFaseCel inzet={i} today={today} detail />
                  </TableCell>
                  <TableCell>{i.contactpersoon?.naam ?? "—"}</TableCell>
                  <TableCell>{i.actiehouder?.naam ?? "—"}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                    <p>Geen inzetten gevonden.</p>
                    <div className="mt-3 flex justify-center gap-2">
                      {filtersActief ? (
                        <Link href="/inzetten" className={buttonVariants({ variant: "outline", size: "sm" })}>
                          Filters wissen
                        </Link>
                      ) : null}
                      <Link href="/inzetten?nieuw=1" className={buttonVariants({ variant: filtersActief ? "ghost" : "outline", size: "sm" })}>
                        Nieuwe inzet
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/**
 * Inzetten die nog op een oude status ("In contact", "Verlengen") staan. De enige plek waar die oude status nog
 * te zien is: per inzet "Klopt zo" (de uitgerekende status klopt) of naar de inzet om te beëindigen of de datums te verbeteren.
 */
function NalopenLijst({ rows, today }: { rows: InzetMetRelaties[]; today: string }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Deze inzetten stonden op een status die niet meer bestaat. De status is nu uitgerekend uit de datums. Klopt hij, kies <span className="font-medium text-foreground">Klopt zo</span>; anders open de inzet om
        hem te beëindigen of de datums te verbeteren.
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Medewerker</TableHead>
              <TableHead>Klant</TableHead>
              <TableHead>Start</TableHead>
              <TableHead>Einde</TableHead>
              <TableHead>Stond op</TableHead>
              <TableHead>Status nu</TableHead>
              <TableHead>
                <span className="sr-only">Nalopen</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-medium">{i.medewerker.naam}</TableCell>
                <TableCell>{i.klant?.naam ?? "—"}</TableCell>
                <TableCell className="tabular-nums">{fmtDateShort(i.startdatum)}</TableCell>
                <TableCell className="tabular-nums">{eindeTekst(i.einddatumType, i.einddatum, fmtDateShort)}</TableCell>
                <TableCell className="text-muted-foreground">{oudeStatusNalopen(i.status) ?? "—"}</TableCell>
                <TableCell>
                  <InzetFaseCel inzet={i} today={today} detail />
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <KloptZoKnop id={i.id} wie={`${i.medewerker.naam} bij ${i.klant?.naam ?? "?"}`} />
                    <Link href={`/inzetten/${i.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                      Beëindigen of datums verbeteren
                    </Link>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  Niets meer na te lopen.{" "}
                  <Link href="/inzetten" className="underline underline-offset-4">
                    Terug naar de inzetten
                  </Link>
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
