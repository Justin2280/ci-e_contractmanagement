import Link from "next/link";
import { SectieKop } from "@/components/app/sectie-kop";
import { Uitklapblok } from "@/components/app/uitklapblok";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateShort } from "@/lib/format";
import { MONITOR_LABELS, type MonitorRij } from "@/lib/indexatie/monitor";
import { bewakingSamenvatting } from "@/lib/acties/weergave";
import { cn } from "@/lib/utils";
import { updateIndexatieAfspraak } from "./actions";

/**
 * Bewaking van de CBS-cijfers voor indexatie (3C-F13): één zin in gewone taal, de tabel pas na uitklappen.
 */
export function Bewaking({ monitor }: { monitor: MonitorRij[] }) {
  return (
    <section className="space-y-3">
      <SectieKop titel="Indexatie en CBS">{bewakingSamenvatting(monitor)}</SectieKop>
      {monitor.length ? (
        <Uitklapblok titel="Per contract bekijken" className="overflow-hidden rounded-lg text-sm">
          {/* De tabel loopt tot de rand van het vlak. */}
          <div className="-m-4 [&_tr>*:first-child]:pl-4 [&_tr>*:last-child]:pr-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contract</TableHead>
                  <TableHead>CBS-cijfer</TableHead>
                  <TableHead>Afspraak</TableHead>
                  <TableHead>Stand</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {monitor.map((r) => (
                  <TableRow key={r.contractId}>
                    <TableCell className="min-w-48 align-top whitespace-normal">
                      <Link href={`/contracten/${r.contractId}`} className="font-medium hover:underline">
                        {r.contractNummer}
                      </Link>
                      <span className="text-muted-foreground"> · {r.klant ?? "?"}</span>
                    </TableCell>
                    <TableCell className="align-top">
                      {r.kwartaal}e kwartaal {r.jaar}:{" "}
                      {r.cijfer === null ? <span className="text-muted-foreground">nog niet bekend</span> : <span className="font-medium">{r.cijfer.toFixed(1).replace(".", ",")} %</span>}
                      {r.bekendSinds ? <span className="text-xs text-muted-foreground"> (sinds {fmtDateShort(r.bekendSinds)})</span> : null}
                    </TableCell>
                    <TableCell className="align-top">
                      <details>
                        <summary className="cursor-pointer whitespace-nowrap">
                          {r.wijze === "achteraf_correctie" ? "achteraf verrekenen" : "vooraf aanvragen"} · {r.kwartaal}e kwartaal
                          {r.kwartaalBron === "standaard" ? <span className="text-amber-700"> (aangenomen, graag nagaan)</span> : null}
                        </summary>
                        <form action={updateIndexatieAfspraak} className="mt-2 flex items-center gap-1.5">
                          <input type="hidden" name="contractId" value={r.contractId} />
                          <select name="wijze" defaultValue={r.wijze} aria-label="Wanneer indexeren" className="h-8 rounded-lg border border-input bg-background px-2 text-xs">
                            <option value="vooraf">Vooraf aanvragen</option>
                            <option value="achteraf_correctie">Achteraf verrekenen (met terugwerkende kracht)</option>
                          </select>
                          <select name="kwartaal" defaultValue={String(r.kwartaal)} aria-label="CBS-kwartaal" className="h-8 rounded-lg border border-input bg-background px-2 text-xs">
                            {[1, 2, 3, 4].map((k) => (
                              <option key={k} value={k}>
                                {k}e kwartaal
                              </option>
                            ))}
                          </select>
                          <Button type="submit" size="sm" variant="secondary" className="h-8">
                            Opslaan
                          </Button>
                        </form>
                      </details>
                    </TableCell>
                    <TableCell className={cn("align-top", r.status === "kan_worden_uitgevraagd" && "font-medium text-amber-800")}>
                      {r.actieId && r.status === "kan_worden_uitgevraagd" ? (
                        <Link href={`/acties?focus=${r.actieId}#${r.actieId}`} className="underline underline-offset-4">
                          {MONITOR_LABELS[r.status]}
                        </Link>
                      ) : (
                        MONITOR_LABELS[r.status]
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Uitklapblok>
      ) : null}
    </section>
  );
}
