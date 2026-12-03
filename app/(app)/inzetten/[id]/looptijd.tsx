import Link from "next/link";
import { fmtDateShort } from "@/lib/format";
import type { TijdlijnItem } from "@/lib/inzetten/looptijd";

/**
 * Tijdlijn van de looptijd op de inzetpagina: eerste periode, verlenging 1, verlenging 2, … (oudste bovenaan), met per
 * regel wanneer en waardoor hij is vastgelegd. Alleen lezen: de looptijd wijzig je met "Einde of verlenging vastleggen"
 * of in het formulier, en elke wijziging komt hier vanzelf bij.
 */
export function Looptijd({ items, sindsBijgehouden }: { items: TijdlijnItem[]; sindsBijgehouden: boolean }) {
  return (
    <div className="space-y-3 text-sm">
      <ol className="space-y-2" data-testid="looptijd-tijdlijn">
        {items.map((i) => (
          <li key={i.sleutel} className={`rounded-md border px-3 py-2 ${i.looptNu ? "border-emerald-300 bg-emerald-50/60" : ""}`} data-testid="looptijd-regel">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium">{i.titel}</span>
              <span className="tabular-nums">{i.periode}</span>
              {i.looptNu ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">loopt nu</span> : null}
            </div>
            {i.contractnummer || i.vastgelegd ? (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {[
                  i.contractnummer ? `Contract ${i.contractnummer}` : null,
                  i.vastgelegd ? `vastgelegd op ${fmtDateShort(i.vastgelegd.op)}${i.vastgelegd.door ? ` door ${i.vastgelegd.door}` : ""}` : null,
                  i.vastgelegd?.bron && !i.vastgelegd.emailId ? i.vastgelegd.bron : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {i.vastgelegd?.emailId ? (
                  <>
                    {" · "}
                    <Link href={`/inbox/${i.vastgelegd.emailId}`} className="underline underline-offset-2 hover:text-foreground">
                      {i.vastgelegd.bron ?? "E-mail"}
                    </Link>
                  </>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {sindsBijgehouden ? (
        <p className="text-xs text-muted-foreground">Verlengingen worden vanaf december 2026 bijgehouden; wat daarvoor is verlengd staat er niet in.</p>
      ) : null}
    </div>
  );
}
