import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
    <section className="space-y-2">
      <div className="pt-4">
        <h2 className="text-sm font-semibold">Indexatie en CBS</h2>
        <p className="text-sm text-muted-foreground">{bewakingSamenvatting(monitor)}</p>
      </div>
      {monitor.length ? (
        <details className="group rounded-xl ring-1 ring-foreground/10">
          <summary className="cursor-pointer px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Per contract bekijken</summary>
          <Card size="sm" className="rounded-t-none ring-0">
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-4 font-medium">Contract</th>
                    <th className="py-1 pr-4 font-medium">CBS-cijfer</th>
                    <th className="py-1 pr-4 font-medium">Afspraak</th>
                    <th className="py-1 font-medium">Stand</th>
                  </tr>
                </thead>
                <tbody>
                  {monitor.map((r) => (
                    <tr key={r.contractId} className="border-t align-top">
                      <td className="py-1.5 pr-4">
                        <Link href={`/contracten/${r.contractId}`} className="hover:underline">
                          {r.contractNummer}
                        </Link>
                        <span className="text-muted-foreground"> · {r.klant ?? "?"}</span>
                      </td>
                      <td className="py-1.5 pr-4 whitespace-nowrap">
                        {r.kwartaal}e kwartaal {r.jaar}:{" "}
                        {r.cijfer === null ? <span className="text-muted-foreground">nog niet bekend</span> : <span className="font-medium">{r.cijfer.toFixed(1).replace(".", ",")} %</span>}
                        {r.bekendSinds ? <span className="text-xs text-muted-foreground"> (sinds {fmtDateShort(r.bekendSinds)})</span> : null}
                      </td>
                      <td className="py-1.5 pr-4">
                        <details>
                          <summary className="cursor-pointer whitespace-nowrap">
                            {r.wijze === "achteraf_correctie" ? "achteraf verrekenen" : "vooraf aanvragen"} · {r.kwartaal}e kwartaal
                            {r.kwartaalBron === "standaard" ? <span className="text-amber-700"> (aangenomen, graag nagaan)</span> : null}
                          </summary>
                          <form action={updateIndexatieAfspraak} className="mt-2 flex flex-wrap items-center gap-1">
                            <input type="hidden" name="contractId" value={r.contractId} />
                            <select name="wijze" defaultValue={r.wijze} aria-label="Wanneer indexeren" className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                              <option value="vooraf">Vooraf aanvragen</option>
                              <option value="achteraf_correctie">Achteraf verrekenen (met terugwerkende kracht)</option>
                            </select>
                            <select name="kwartaal" defaultValue={String(r.kwartaal)} aria-label="CBS-kwartaal" className="h-8 rounded-md border border-input bg-background px-2 text-xs">
                              {[1, 2, 3, 4].map((k) => (
                                <option key={k} value={k}>
                                  {k}e kwartaal
                                </option>
                              ))}
                            </select>
                            <Button type="submit" size="sm" variant="secondary" className="h-8 px-2 text-xs">
                              Opslaan
                            </Button>
                          </form>
                        </details>
                      </td>
                      <td className={cn("py-1.5", r.status === "kan_worden_uitgevraagd" && "font-medium text-amber-800")}>
                        {r.actieId && r.status === "kan_worden_uitgevraagd" ? (
                          <Link href={`/acties?focus=${r.actieId}#${r.actieId}`} className="underline">
                            {MONITOR_LABELS[r.status]}
                          </Link>
                        ) : (
                          MONITOR_LABELS[r.status]
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </details>
      ) : null}
    </section>
  );
}
