import Link from "next/link";
import type { ReactNode } from "react";
import { InzetFaseCel } from "@/components/app/status-badge";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { SortHeader } from "@/components/app/sort-header";
import { fmtDateShort, fmtMoney } from "@/lib/format";
import { eindeTekst } from "@/lib/labels";
import { inzetFase } from "@/lib/inzetten/fase";
import type { SortKolom, SortRichting } from "@/lib/inzetten/sort";
import type { InzetMetRelaties } from "@/lib/queries/inzetten";
import { SorteerKeuze } from "./sorteer-keuze";

type Sort = { kolom: SortKolom; dir: SortRichting };

/** Einddatum zoals in de lijsten; een verstreken einde staat rood. */
export function EindeCel({ inzet, today }: { inzet: InzetMetRelaties; today: string }) {
  if (inzetFase(inzet, today) === "einde_verstreken")
    return (
      <span className="font-medium text-red-700" title="De einddatum is verstreken en er is nog niet vastgelegd of de inzet stopt of wordt verlengd">
        {fmtDateShort(inzet.einddatum)}
      </span>
    );
  return <>{eindeTekst(inzet.einddatumType, inzet.einddatum, fmtDateShort)}</>;
}

export type GeplandeTarieven = Record<string, { bedrag: number; geldigVanaf: string }>;

/** Het tarief op de inzet (zoals altijd), met een klein teken als er een tarief gepland staat (B1). */
export function TariefCel({ tarief, gepland }: { tarief: string | number | null; gepland?: { bedrag: number; geldigVanaf: string } }) {
  return (
    <>
      {fmtMoney(tarief)}
      {gepland ? (
        <span className="ml-1 text-sky-700" title={`Gepland: ${fmtMoney(gepland.bedrag)} vanaf ${fmtDateShort(gepland.geldigVanaf)}`}>
          <span aria-hidden>↗</span>
          <span className="sr-only">
            {" "}
            (gepland: {fmtMoney(gepland.bedrag)} vanaf {fmtDateShort(gepland.geldigVanaf)})
          </span>
        </span>
      ) : null}
    </>
  );
}

/** "Klant · project" voor kaartjes en de weergave per medewerker. */
export function klantProject(i: InzetMetRelaties): string {
  return `${i.klant?.naam ?? "Geen klant"}${i.project ? ` · ${i.project.naam}` : ""}`;
}

/** Kolommen waarop op een smal scherm gesorteerd kan worden (de kaartjes hebben geen koppen). */
const SORTEER_SMAL: { kolom: SortKolom; label: string }[] = [
  { kolom: "medewerker", label: "Naam" },
  { kolom: "klant", label: "Klant" },
  { kolom: "start", label: "Start" },
  { kolom: "einde", label: "Einde" },
  { kolom: "status", label: "Status" },
  { kolom: "tarief", label: "Tarief" },
];

/**
 * De lijst per inzet. Brede schermen: de tabel zoals altijd. Smal scherm (onder `md`): kaartjes met naam, fase,
 * klant · project, einde en tarief, zodat de status niet buiten beeld valt en de pagina niet zijwaarts scrolt.
 */
export function LijstPerInzet({
  rows,
  today,
  sort,
  params,
  leeg,
  gepland = {},
}: {
  rows: InzetMetRelaties[];
  today: string;
  sort: Sort;
  params: Record<string, string | undefined>;
  leeg: ReactNode;
  gepland?: GeplandeTarieven;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <SortHeader kolom="medewerker" label="Medewerker" huidig={sort} params={params} titel="Sorteer op achternaam" />
              <SortHeader kolom="klant" label="Klant" huidig={sort} params={params} />
              <SortHeader kolom="project" label="Project" huidig={sort} params={params} />
              <SortHeader kolom="contract" label="Contract" huidig={sort} params={params} />
              <SortHeader kolom="tarief" label="Tarief" huidig={sort} params={params} className="text-right" />
              <SortHeader kolom="start" label="Start" huidig={sort} params={params} />
              <SortHeader kolom="einde" label="Einde" huidig={sort} params={params} />
              <SortHeader kolom="status" label="Status" huidig={sort} params={params} />
              <SortHeader kolom="contactpersoon" label="Contactpersoon" huidig={sort} params={params} />
              <SortHeader kolom="actiehouder" label="Actiehouder" huidig={sort} params={params} />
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
                <TableCell className="text-right tabular-nums"><TariefCel tarief={i.tarief} gepland={gepland[i.id]} /></TableCell>
                <TableCell className="tabular-nums">{fmtDateShort(i.startdatum)}</TableCell>
                <TableCell className="tabular-nums">
                  <EindeCel inzet={i} today={today} />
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
                  {leeg}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden">
        {rows.length > 1 ? <SorteerKeuze kolommen={SORTEER_SMAL} huidig={sort} params={params} /> : null}
        <ul className="space-y-2">
          {rows.map((i) => (
            <li key={i.id} className={`rounded-lg border p-3 ${inzetFase(i, today) === "einde_verstreken" ? "bg-red-50/40" : "bg-card"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/inzetten/${i.id}`} className="font-medium hover:underline">
                    {i.medewerker.naam}
                  </Link>
                  <div className="text-sm text-muted-foreground">{klantProject(i)}</div>
                </div>
                <div className="shrink-0">
                  <InzetFaseCel inzet={i} today={today} />
                </div>
              </div>
              <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <div>
                  <dt className="inline text-muted-foreground">Einde </dt>
                  <dd className="inline tabular-nums">
                    <EindeCel inzet={i} today={today} />
                  </dd>
                </div>
                <div>
                  <dt className="inline text-muted-foreground">Tarief </dt>
                  <dd className="inline tabular-nums"><TariefCel tarief={i.tarief} gepland={gepland[i.id]} /></dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <div className="rounded-lg border bg-card py-8 text-center text-muted-foreground">{leeg}</div> : null}
      </div>
    </>
  );
}
