import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { InzetStatusBadge, INZET_STATUS_LABELS } from "@/components/app/status-badge";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { listInzetten, type InzetFilter } from "@/lib/queries/inzetten";
import { listKlanten, listMedewerkers, listProjecten } from "@/lib/queries/master";
import { fmtDateShort, fmtMoney, todayIso } from "@/lib/format";
import { aantal, eindeTekst } from "@/lib/labels";
import { NieuweInzet } from "./nieuwe-inzet";
import { parseSort, sorteerInzetten } from "@/lib/inzetten/sort";
import { SortHeader } from "@/components/app/sort-header";

export const metadata = { title: "Inzetten" };

export default async function InzettenPage({ searchParams }: PageProps<"/inzetten">) {
  const sp = await searchParams;
  const filter: InzetFilter = {
    status: (typeof sp.status === "string" ? sp.status : "lopend") as InzetFilter["status"],
    klantId: typeof sp.klant === "string" && sp.klant ? sp.klant : undefined,
    q: typeof sp.q === "string" && sp.q ? sp.q : undefined,
  };
  const sort = parseSort(sp);
  const nieuw = sp.nieuw === "1";
  const [gevonden, klanten, medewerkers, projecten] = await Promise.all([listInzetten(filter), listKlanten(), nieuw ? listMedewerkers() : [], nieuw ? listProjecten() : []]);
  const filtersActief = !!(filter.q || filter.klantId || (typeof sp.status === "string" && sp.status !== "lopend"));
  const today = todayIso();
  const rows = sorteerInzetten(gevonden, sort.kolom, sort.dir);
  // Filters die in de koppen en het formulier behouden blijven bij sorteren.
  const urlFilter = { status: typeof sp.status === "string" ? sp.status : undefined, klant: filter.klantId, q: filter.q };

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
          <select id="status" name="status" defaultValue={filter.status} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="lopend">Lopend</option>
            <option value="alle">Alle</option>
            {Object.entries(INZET_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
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
              <TableRow key={i.id}>
                <TableCell className="font-medium">
                  <Link href={`/inzetten/${i.id}`} className="hover:underline">
                    {i.medewerker.naam}
                  </Link>
                  {i.inzetOmvang ? <div className="text-xs text-muted-foreground">{i.inzetOmvang}</div> : null}
                </TableCell>
                <TableCell>
                  {i.klant ? (
                    <Link href={`/klanten/${i.klant.id}`} className="hover:underline">
                      {i.klant.naam}
                    </Link>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell>{i.project?.naam ?? "—"}</TableCell>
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
                  {i.einddatumType === "vast" && i.einddatum && i.einddatum < today && i.status !== "beeindigd" ? (
                    <span className="font-medium text-red-700" title="De einddatum is verstreken terwijl de inzet nog niet is beëindigd">
                      {fmtDateShort(i.einddatum)}
                      <span className="block text-xs font-normal">verstreken</span>
                    </span>
                  ) : (
                    eindeTekst(i.einddatumType, i.einddatum, fmtDateShort)
                  )}
                </TableCell>
                <TableCell>
                  <InzetStatusBadge status={i.status} />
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
    </div>
  );
}
