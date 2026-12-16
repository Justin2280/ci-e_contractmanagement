import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { InzetFaseCel } from "@/components/app/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Plus, Search } from "lucide-react";
import {
  aantalNaTeLopen,
  listTariefAfwijkingen,
  INZET_FILTER_LABELS,
  inzettenDoorverwijzing,
  listInzetten,
  parseInzetFilter,
  parseWeergave,
  type InzetFilter,
  type InzetMetRelaties,
} from "@/lib/queries/inzetten";
import { aantalZonderInzet, listInzettenPerMedewerker, listKlanten, listMedewerkers, listProjecten } from "@/lib/queries/master";
import { fmtDateShort, todayIso } from "@/lib/format";
import { aantal, eindeTekst } from "@/lib/labels";
import { oudeStatusNalopen } from "@/lib/inzetten/fase";
import { NieuweInzet } from "./nieuwe-inzet";
import { KloptZoKnop } from "./klopt-zo-knop";
import { TariefNalopenKnoppen } from "./tarief-nalopen-knoppen";
import { tariefStanden } from "@/lib/inzetten/tarieven";
import { fmtMoney } from "@/lib/format";
import { TARIEF_REDEN_LABELS, label } from "@/lib/labels";
import { parseSort, sorteerInzetten, sorteerPerMedewerker, STANDAARD_SORT, STANDAARD_SORT_PER_MEDEWERKER } from "@/lib/inzetten/sort";
import { WeergaveSchakelaar } from "./weergave-schakelaar";
import { LijstPerInzet } from "./lijst-per-inzet";
import { LijstPerMedewerker } from "./lijst-per-medewerker";
import { inzettenHref } from "./lijst-url";

export const metadata = { title: "Inzetten" };

export default async function InzettenPage({ searchParams }: PageProps<"/inzetten">) {
  const sp = await searchParams;
  // Oude waarden (?status=lopend, …) en een weergave die niet bij het filter past (Geen inzet → per medewerker).
  const naar = inzettenDoorverwijzing(sp);
  if (naar) redirect(naar);
  const { status } = parseInzetFilter(sp.status);
  const weergave = parseWeergave(sp.weergave, status);
  const perMedewerker = weergave === "medewerker";
  const today = todayIso();
  const filter: InzetFilter = {
    status,
    // "Geen inzet" gaat over medewerkers zonder inzet: een klant kiezen heeft daar geen betekenis.
    klantId: typeof sp.klant === "string" && sp.klant && status !== "geen_inzet" ? sp.klant : undefined,
    q: typeof sp.q === "string" && sp.q ? sp.q : undefined,
    today,
  };
  const sort = parseSort(sp, perMedewerker ? STANDAARD_SORT_PER_MEDEWERKER : STANDAARD_SORT);
  const nieuw = sp.nieuw === "1";
  const toonBank = perMedewerker && status === "actueel" && !filter.q && !filter.klantId;
  const [gevonden, regelsPerMedewerker, klanten, medewerkers, projecten, naTeLopen, opDeBank, afwijkingen] = await Promise.all([
    perMedewerker ? [] : listInzetten(filter),
    perMedewerker ? listInzettenPerMedewerker(filter) : [],
    listKlanten({ today }),
    nieuw ? listMedewerkers({ today }) : [],
    nieuw ? listProjecten() : [],
    aantalNaTeLopen(),
    toonBank ? aantalZonderInzet(today) : 0,
    listTariefAfwijkingen(today),
  ]);
  // Een gepland tarief (ingangsdatum na vandaag) krijgt in de kolom Tarief een klein teken.
  const zichtbaar = perMedewerker ? regelsPerMedewerker.flatMap((r) => r.inzetten.map((i) => i.id)) : gevonden.map((i) => i.id);
  const gepland = Object.fromEntries(
    [...(await tariefStanden(zichtbaar, today))].filter(([, st]) => st.gepland && st.huidig !== null).map(([id, st]) => [id, st.gepland!]),
  );
  const filtersActief = !!(filter.q || filter.klantId || status !== "actueel");
  const rows = sorteerInzetten(gevonden, sort.kolom, sort.dir, today);
  const regels = sorteerPerMedewerker(regelsPerMedewerker, sort.kolom, sort.dir, today);
  // Filters die in de koppen, de schakelaar en het formulier behouden blijven.
  const urlFilter = { weergave: perMedewerker ? "medewerker" : undefined, status: status === "actueel" ? undefined : status, klant: filter.klantId, q: filter.q };
  const basis = perMedewerker ? "/inzetten?weergave=medewerker" : "/inzetten";
  const perInzetHref = inzettenHref({ ...urlFilter, weergave: undefined, status: status === "geen_inzet" ? undefined : urlFilter.status });
  const perMedewerkerHref = inzettenHref({ ...urlFilter, weergave: "medewerker", status: status === "nalopen" ? undefined : urlFilter.status });
  const geenInzetTekst = status === "actueel" || status === "geen_inzet" ? "Geen actuele inzet" : "Geen inzet in dit filter";

  const leeg = (wat: string) => (
    <>
      <p>{wat}</p>
      <div className="mt-3 flex justify-center gap-2">
        {filtersActief ? (
          <Link href={basis} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Filters wissen
          </Link>
        ) : null}
        <Link href="/inzetten?nieuw=1" className={buttonVariants({ variant: filtersActief ? "ghost" : "outline", size: "sm" })}>
          Nieuwe inzet
        </Link>
      </div>
    </>
  );

  return (
    <div>
      <PageHeader
        title="Inzetten"
        description={perMedewerker ? "Per medewerker: waar iemand zit, en wie nu geen inzet heeft." : "Wie zit waar, op welk contract en tegen welk tarief."}
        actions={
          nieuw ? null : (
            <Link href="/inzetten?nieuw=1" className={buttonVariants()}>
              <Plus className="size-4" aria-hidden /> Nieuwe inzet
            </Link>
          )
        }
        tabs={<WeergaveSchakelaar huidig={weergave} perInzet={perInzetHref} perMedewerker={perMedewerkerHref} />}
      />

      {nieuw ? (
        <NieuweInzet
          medewerkers={medewerkers.map((m) => m.naam)}
          klanten={klanten.map((k) => ({ id: k.id, label: k.naam }))}
          projecten={projecten.map((p) => ({ id: p.id, label: p.naam, klantId: p.klantId }))}
        />
      ) : null}

      {afwijkingen.length > 0 && status !== "tarief" ? (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="melding-tarief-afwijkingen">
          {afwijkingen.length === 1 ? "1 inzet heeft" : `${afwijkingen.length} inzetten hebben`} een tarief dat niet klopt met de historie: loop na welke klopt.{" "}
          <Link href="/inzetten?status=tarief" className="font-medium underline underline-offset-4">
            Tarieven nalopen
          </Link>
        </p>
      ) : null}

      {naTeLopen > 0 && status !== "nalopen" ? (
        <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {naTeLopen === 1 ? "1 inzet stond" : `${naTeLopen} inzetten stonden`} op ‘In contact’ of ‘Verlengen’. Die statussen bestaan niet meer: loop na of het klopt.{" "}
          <Link href="/inzetten?status=nalopen" className="font-medium underline underline-offset-4">
            Nalopen
          </Link>
        </p>
      ) : null}

      {/* Werkbalk boven de lijst: zoeken en filters in één wit vlak. */}
      <form className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2.5" method="get" data-testid="werkbalk">
        {perMedewerker ? <input type="hidden" name="weergave" value="medewerker" /> : null}
        {typeof sp.sort === "string" ? (
          <>
            <input type="hidden" name="sort" value={sort.kolom} />
            <input type="hidden" name="dir" value={sort.dir} />
          </>
        ) : null}
        <div className="relative w-80 max-w-full">
          <label className="sr-only" htmlFor="q">
            Zoeken
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input id="q" name="q" placeholder={perMedewerker ? "Naam, klant, project…" : "Naam, klant, project, contractnummer…"} defaultValue={filter.q ?? ""} className="h-9 w-full pl-8" />
        </div>
        <div className="flex h-9 max-w-full items-center gap-2 rounded-md border border-input bg-background pl-2.5 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <label className="text-xs text-muted-foreground" htmlFor="status">
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className="h-full max-w-full rounded-r-md bg-transparent pr-2 text-sm outline-none">
            {Object.entries(INZET_FILTER_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {perMedewerker && k === "geen_inzet" ? "Geen inzet" : v}
              </option>
            ))}
            {status === "nalopen" ? <option value="nalopen">Na te lopen (oude status)</option> : null}
            {status === "tarief" ? <option value="tarief">Tarief nalopen</option> : null}
          </select>
        </div>
        {status !== "geen_inzet" ? (
          <div className="flex h-9 max-w-full items-center gap-2 rounded-md border border-input bg-background pl-2.5 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
            <label className="text-xs text-muted-foreground" htmlFor="klant">
              Klant
            </label>
            <select id="klant" name="klant" defaultValue={filter.klantId ?? ""} className="h-full w-full max-w-56 rounded-r-md bg-transparent pr-2 text-sm outline-none">
              <option value="">Alle klanten</option>
              {klanten.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.naam}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <Button type="submit" variant="secondary" size="lg">
          Filter
        </Button>
        {filtersActief ? (
          <Link href={basis} className={buttonVariants({ variant: "ghost", size: "lg" })}>
            Filters wissen
          </Link>
        ) : null}
        <span className="ml-auto px-1 text-sm text-muted-foreground">
          {status === "tarief"
            ? aantal(afwijkingen.length, "inzet", "inzetten")
            : perMedewerker
              ? `${aantal(regels.length, "medewerker", "medewerkers")}${status === "geen_inzet" ? "" : ` · ${aantal(regels.reduce((n, r) => n + r.inzetten.length, 0), "inzet", "inzetten")}`}`
              : aantal(rows.length, "inzet", "inzetten")}
        </span>
      </form>

      {toonBank && opDeBank > 0 ? (
        <p className="mb-4 text-sm text-muted-foreground">
          {opDeBank === 1 ? "1 medewerker in dienst heeft" : `${opDeBank} medewerkers in dienst hebben`} nu geen actuele inzet.{" "}
          <Link href="/inzetten?weergave=medewerker&status=geen_inzet" className="font-medium text-foreground underline underline-offset-4">
            Toon wie
          </Link>
        </p>
      ) : null}

      {status === "tarief" ? (
        <TariefAfwijkingenLijst lijst={afwijkingen} />
      ) : status === "nalopen" ? (
        <NalopenLijst rows={rows} today={today} />
      ) : perMedewerker ? (
        <LijstPerMedewerker
          regels={regels}
          today={today}
          sort={sort}
          params={urlFilter}
          geenInzetTekst={geenInzetTekst}
          gepland={gepland}
          leeg={leeg(status === "geen_inzet" && !filter.q ? "Iedereen in dienst heeft een actuele inzet." : "Geen medewerkers gevonden.")}
        />
      ) : (
        <LijstPerInzet rows={rows} today={today} sort={sort} params={urlFilter} gepland={gepland} leeg={leeg("Geen inzetten gevonden.")} />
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

/**
 * Inzetten waarvan het tarief op de inzet niet klopt met de tariefhistorie (B1). Niets wordt automatisch gelijkgetrokken:
 * per inzet kiest de gebruiker "Tarief op de inzet klopt" of "Historie klopt".
 */
function TariefAfwijkingenLijst({ lijst }: { lijst: Awaited<ReturnType<typeof listTariefAfwijkingen>> }) {
  return (
    <div className="space-y-3" data-testid="lijst-tarief-afwijkingen">
      <p className="text-sm text-muted-foreground">
        Bij deze inzetten staat op de inzet een ander tarief dan de tariefhistorie zegt. Lijsten, het maandoverzicht en de facturatie gebruiken het tarief op de inzet. Er verandert niets tot je
        per inzet kiest welke klopt.
      </p>
      {lijst.length === 0 ? (
        <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">
          Niets meer na te lopen.{" "}
          <Link href="/inzetten" className="underline underline-offset-4">
            Terug naar de inzetten
          </Link>
        </p>
      ) : null}
      <ul className="space-y-3">
        {lijst.map((a) => (
          <li key={a.inzetId} className="space-y-3 rounded-lg border p-3 text-sm" data-testid="tarief-afwijking-regel">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/inzetten/${a.inzetId}`} className="font-medium hover:underline">
                {a.medewerker} · {a.klant ?? "—"}
              </Link>
              {a.beeindigd ? <span className="text-xs text-muted-foreground">beëindigd</span> : null}
            </div>
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Tarief op de inzet</dt>
                <dd className="tabular-nums">
                  {a.kopie.bedrag === null ? "geen tarief" : fmtMoney(a.kopie.bedrag)}
                  {a.kopie.geldigVanaf ? <span className="text-muted-foreground"> sinds {fmtDateShort(a.kopie.geldigVanaf)}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Volgens de historie</dt>
                <dd className="tabular-nums">
                  {a.verwacht ? (
                    <>
                      {fmtMoney(a.verwacht.bedrag)} <span className="text-muted-foreground">sinds {fmtDateShort(a.verwacht.geldigVanaf)}</span>
                    </>
                  ) : (
                    "geen historie (geen startdatum of ingangsdatum bekend)"
                  )}
                </dd>
                {a.regels.length ? (
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {a.regels.map((r) => (
                      <li key={r.id} className="tabular-nums">
                        {fmtDateShort(r.geldigVanaf)}: {fmtMoney(r.bedrag)} · {label(TARIEF_REDEN_LABELS, r.reden)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </dl>
            <TariefNalopenKnoppen inzetId={a.inzetId} wie={`${a.medewerker} bij ${a.klant ?? "?"}`} kopie={a.kopie} verwacht={a.verwacht} kopieKloptPer={a.kopieKloptPer} />
          </li>
        ))}
      </ul>
    </div>
  );
}
