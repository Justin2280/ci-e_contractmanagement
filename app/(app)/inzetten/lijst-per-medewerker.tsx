import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { InzetFaseCel } from "@/components/app/status-badge";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { SortHeader } from "@/components/app/sort-header";
import { fmtDateShort } from "@/lib/format";
import { inzetFase } from "@/lib/inzetten/fase";
import type { SortKolom, SortRichting } from "@/lib/inzetten/sort";
import type { MedewerkerRegel } from "@/lib/queries/master";
import { cn } from "@/lib/utils";
import { EindeCel, klantProject, TariefCel, type GeplandeTarieven } from "./lijst-per-inzet";
import { SorteerKeuze } from "./sorteer-keuze";

type Sort = { kolom: SortKolom; dir: SortRichting };

const SORTEER_SMAL: { kolom: SortKolom; label: string }[] = [
  { kolom: "medewerker", label: "Naam" },
  { kolom: "klant", label: "Klant" },
  { kolom: "einde", label: "Einde" },
  { kolom: "status", label: "Status" },
  { kolom: "tarief", label: "Tarief" },
];

/** Naam (naar de medewerkerpagina), functie en, als hij uit dienst is, een label met de datum. */
function Wie({ m }: { m: MedewerkerRegel["medewerker"] }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Link href={`/medewerkers/${m.id}`} className={cn("font-medium hover:underline", !m.actief && "text-muted-foreground")}>
          {m.naam}
        </Link>
        {!m.actief ? (
          <Badge variant="outline" className="bg-slate-100 font-normal text-slate-700">
            uit dienst{m.uitDienstOp ? ` per ${fmtDateShort(m.uitDienstOp)}` : ""}
          </Badge>
        ) : null}
      </div>
      {m.functie ? <div className="text-xs text-muted-foreground">{m.functie}</div> : null}
    </div>
  );
}

/** Wat er staat als er voor deze medewerker geen inzet door het filter komt: zijn laatste inzet, of nog nooit ingezet. */
function GeenInzet({ regel, tekst }: { regel: MedewerkerRegel; tekst: string }) {
  const l = regel.laatste;
  return (
    <span className="text-sm text-muted-foreground">
      {tekst}
      {l ? (
        <>
          {" · laatste: "}
          <Link href={`/inzetten/${l.inzetId}`} className="text-foreground hover:underline">
            {l.klant ?? "Geen klant"}
            {l.project ? ` · ${l.project}` : ""}
          </Link>
          {l.einddatum ? ` (tot ${fmtDateShort(l.einddatum)})` : l.startdatum ? ` (vanaf ${fmtDateShort(l.startdatum)})` : ""}
        </>
      ) : regel.medewerker.actief ? (
        " · nog nooit ingezet"
      ) : null}
    </span>
  );
}

/**
 * Inzetten per medewerker (A3): één blok per medewerker met de inzetten die door het filter komen (klant · project,
 * fase, einde, tarief). Brede schermen: een tabel met de naam over de regels van zijn inzetten heen; smal scherm:
 * kaartjes.
 */
export function LijstPerMedewerker({
  regels,
  today,
  sort,
  params,
  geenInzetTekst,
  leeg,
  gepland = {},
}: {
  regels: MedewerkerRegel[];
  today: string;
  sort: Sort;
  params: Record<string, string | undefined>;
  /** Tekst bij een medewerker zonder inzet in dit filter, bv. "Geen actuele inzet". */
  geenInzetTekst: string;
  leeg: ReactNode;
  /** Inzetten met een gepland tarief: een klein teken in de kolom Tarief. */
  gepland?: GeplandeTarieven;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <SortHeader kolom="medewerker" label="Medewerker" huidig={sort} params={params} titel="Sorteer op achternaam" />
              <SortHeader kolom="klant" label="Klant · project" huidig={sort} params={params} />
              <SortHeader kolom="status" label="Status" huidig={sort} params={params} />
              <SortHeader kolom="einde" label="Einde" huidig={sort} params={params} />
              <SortHeader kolom="tarief" label="Tarief" huidig={sort} params={params} className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {regels.map((r) => {
              const n = Math.max(1, r.inzetten.length);
              const wie = (
                <TableCell rowSpan={n} className="w-64 min-w-48 align-top whitespace-normal">
                  <Wie m={r.medewerker} />
                </TableCell>
              );
              if (r.inzetten.length === 0)
                return (
                  <TableRow key={r.medewerker.id} className="hover:bg-transparent">
                    {wie}
                    <TableCell colSpan={4} className="whitespace-normal">
                      <GeenInzet regel={r} tekst={geenInzetTekst} />
                    </TableCell>
                  </TableRow>
                );
              return (
                <Fragment key={r.medewerker.id}>
                  {r.inzetten.map((i, k) => (
                    <TableRow
                      key={i.id}
                      className={cn("hover:bg-transparent", k < r.inzetten.length - 1 && "border-b-0", inzetFase(i, today) === "einde_verstreken" && "bg-red-50/40 hover:bg-red-50/40")}
                    >
                      {k === 0 ? wie : null}
                      <TableCell className="min-w-56 whitespace-normal">
                        <Link href={`/inzetten/${i.id}`} className="hover:underline">
                          {i.klant?.naam ?? "Geen klant"}
                        </Link>
                        {i.project ? <span className="text-muted-foreground"> · {i.project.naam}</span> : null}
                      </TableCell>
                      <TableCell>
                        <InzetFaseCel inzet={i} today={today} detail />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <EindeCel inzet={i} today={today} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums"><TariefCel tarief={i.tarief} gepland={gepland[i.id]} /></TableCell>
                    </TableRow>
                  ))}
                </Fragment>
              );
            })}
            {regels.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  {leeg}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <div className="md:hidden">
        {regels.length > 1 && regels.some((r) => r.inzetten.length) ? <SorteerKeuze kolommen={SORTEER_SMAL} huidig={sort} params={params} /> : null}
        <ul className="space-y-2">
          {regels.map((r) => (
            <li key={r.medewerker.id} className="rounded-lg border bg-card p-3">
              <Wie m={r.medewerker} />
              {r.inzetten.length ? (
                <ul className="mt-2 divide-y border-t">
                  {r.inzetten.map((i) => (
                    <li key={i.id} className={cn("py-2 last:pb-0", inzetFase(i, today) === "einde_verstreken" && "-mx-1.5 rounded-md bg-red-50/60 px-1.5 last:pb-2")}>
                      <div className="flex items-start justify-between gap-3">
                        <Link href={`/inzetten/${i.id}`} className="min-w-0 text-sm hover:underline">
                          {klantProject(i)}
                        </Link>
                        <div className="shrink-0">
                          <InzetFaseCel inzet={i} today={today} />
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-5 text-sm">
                        <span>
                          <span className="text-muted-foreground">Einde </span>
                          <span className="tabular-nums">
                            <EindeCel inzet={i} today={today} />
                          </span>
                        </span>
                        <span>
                          <span className="text-muted-foreground">Tarief </span>
                          <span className="tabular-nums"><TariefCel tarief={i.tarief} gepland={gepland[i.id]} /></span>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-2 border-t pt-2">
                  <GeenInzet regel={r} tekst={geenInzetTekst} />
                </div>
              )}
            </li>
          ))}
        </ul>
        {regels.length === 0 ? <div className="rounded-lg border bg-card py-8 text-center text-muted-foreground">{leeg}</div> : null}
      </div>
    </>
  );
}
