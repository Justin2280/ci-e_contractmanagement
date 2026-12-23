import Link from "next/link";
import { Paperclip } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Werkbalk, WerkbalkTelling, ZoekVeld } from "@/components/app/werkbalk";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { listContracten } from "@/lib/queries/master";
import { zoekContracten } from "@/lib/queries/contracten-zoeken";
import { fmtDateShort } from "@/lib/format";
import { aantal, CONTRACT_SOORT_LABELS, eindeTekst, INDEXATIE_LABELS } from "@/lib/labels";
import { ContractStatus } from "@/components/app/contract-status";

export const metadata = { title: "Contracten" };

type Contract = Awaited<ReturnType<typeof listContracten>>[number];

const looptijd = (c: Contract) => (c.startdatum || c.einddatum ? `${fmtDateShort(c.startdatum)} – ${eindeTekst(c.einddatumType, c.einddatum, fmtDateShort)}` : "—");
const opzegtermijn = (c: Contract) => (c.opzegtermijnDagen ? `${c.opzegtermijnDagen} dagen opzeggen` : "opzegtermijn onbekend");
const medewerkersVan = (c: Contract) => Array.from(new Set(c.inzetten.map((i) => i.medewerker.naam))).join(", ") || "—";

/** Rustig teken bij een gekoppeld getekend document; niets als er (nog) geen is. */
function DocumentTeken({ c }: { c: Contract }) {
  if (!c.pdfBijlage) return null;
  return <Paperclip className="inline size-3.5 shrink-0 text-muted-foreground" aria-label="Getekend document gekoppeld" />;
}

function Nummer({ c }: { c: Contract }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Link href={`/contracten/${c.id}`} className="font-mono text-xs font-medium break-all hover:underline">
        {c.nummer}
      </Link>
      <DocumentTeken c={c} />
    </span>
  );
}

export default async function ContractenPage({ searchParams }: PageProps<"/contracten">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : undefined;
  const alle = await listContracten();
  const rows = zoekContracten(alle, q);
  return (
    <div>
      <PageHeader title="Contracten" description="Alle contractdocumenten, met looptijd, opzegtermijn en indexatieafspraak." />

      {/* Werkbalk boven de lijst: zoeken in één wit vlak, het aantal en de legenda rechts. */}
      <Werkbalk>
        <ZoekVeld placeholder="Nummer, titel of klant…" defaultValue={q ?? ""} />
        <Button type="submit" variant="secondary" size="lg">
          Zoeken
        </Button>
        {q ? (
          <Link href="/contracten" className={buttonVariants({ variant: "ghost", size: "lg" })}>
            Wissen
          </Link>
        ) : null}
        <WerkbalkTelling>
          {aantal(rows.length, "contract", "contracten")}
          {rows.some((c) => c.pdfBijlage) ? (
            <span className="ml-3 inline-flex items-baseline gap-1 text-xs">
              <Paperclip className="size-3.5 self-center" aria-hidden /> = getekend document gekoppeld
            </span>
          ) : null}
        </WerkbalkTelling>
      </Werkbalk>

      {rows.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{q ? `Geen contracten gevonden voor “${q}”.` : "Nog geen contracten."}</p>
      ) : (
        <>
          {/* Smal scherm: één kaartje per contract, niets valt buiten beeld. */}
          <ul className="space-y-2 lg:hidden">
            {rows.map((c) => (
              <li key={c.id} className="rounded-lg border bg-card p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <Nummer c={c} />
                  <ContractStatus contract={c} className="shrink-0" />
                </div>
                {c.titel ? <div className="mt-1 break-words">{c.titel}</div> : null}
                <div className="mt-1 text-xs text-muted-foreground">
                  {[CONTRACT_SOORT_LABELS[c.soort], c.klant?.naam, c.project?.naam].filter(Boolean).join(" · ")}
                </div>
                <div className="mt-1 text-xs tabular-nums">{looptijd(c)}</div>
                <div className="text-xs text-muted-foreground">
                  {opzegtermijn(c)} · indexatie: {INDEXATIE_LABELS[c.indexatie]}
                </div>
                {c.inzetten.length ? <div className="mt-1 text-xs">{medewerkersVan(c)}</div> : null}
              </li>
            ))}
          </ul>

          {/* Breed scherm: tabel die binnen zijn kader past; lange teksten breken af. */}
          <div className="hidden overflow-hidden rounded-lg border bg-card lg:block">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40 xl:w-80">Contract</TableHead>
                  <TableHead>Klant en project</TableHead>
                  <TableHead>Medewerkers</TableHead>
                  <TableHead className="w-38">Looptijd</TableHead>
                  <TableHead className="w-34 whitespace-normal xl:w-46">Opzeggen en indexatie</TableHead>
                  <TableHead className="w-44 xl:w-46">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id} className="align-top">
                    <TableCell className="whitespace-normal">
                      <Nummer c={c} />
                      <div className="mt-0.5 text-xs break-words text-muted-foreground">{[CONTRACT_SOORT_LABELS[c.soort], c.titel].filter(Boolean).join(" · ")}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm break-words">
                      {c.klant?.naam ?? "—"}
                      {c.project?.naam ? <div className="text-xs text-muted-foreground">{c.project.naam}</div> : null}
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm break-words">{medewerkersVan(c)}</TableCell>
                    <TableCell className="whitespace-normal text-sm tabular-nums">
                      {c.startdatum || c.einddatum ? (
                        <>
                          <span className="whitespace-nowrap">{fmtDateShort(c.startdatum)} –</span>{" "}
                          <span className="whitespace-nowrap">{eindeTekst(c.einddatumType, c.einddatum, fmtDateShort)}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm">
                      {c.opzegtermijnDagen ? `${c.opzegtermijnDagen} dagen` : "—"}
                      <div className="text-xs text-muted-foreground">{INDEXATIE_LABELS[c.indexatie]}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <ContractStatus contract={c} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
