import Link from "next/link";
import { cn } from "@/lib/utils";
import type { SortKolom, SortRichting } from "@/lib/inzetten/sort";
import { inzettenHref } from "./lijst-url";

/**
 * Sorteren op een smal scherm, waar de kaartjes geen kolomkoppen hebben: dezelfde keuzes als de koppen van de
 * tabel (een klik oplopend, nog een klik aflopend), met behoud van de filters in de URL.
 */
export function SorteerKeuze({
  kolommen,
  huidig,
  params,
}: {
  kolommen: { kolom: SortKolom; label: string }[];
  huidig: { kolom: SortKolom; dir: SortRichting };
  params: Record<string, string | undefined>;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-1 gap-y-1 text-sm md:hidden">
      <span className="mr-1 text-xs text-muted-foreground">Sorteren:</span>
      {kolommen.map(({ kolom, label }) => {
        const actief = huidig.kolom === kolom;
        const dir: SortRichting = actief && huidig.dir === "asc" ? "desc" : "asc";
        return (
          <Link
            key={kolom}
            href={inzettenHref({ ...params, sort: kolom, dir })}
            aria-current={actief ? "true" : undefined}
            className={cn("rounded-md px-2 py-1", actief ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {label}
            {actief ? <span aria-hidden> {huidig.dir === "asc" ? "▲" : "▼"}</span> : null}
            {actief ? <span className="sr-only">{huidig.dir === "asc" ? " (oplopend)" : " (aflopend)"}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}
