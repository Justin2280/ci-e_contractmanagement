"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtDateShort, fmtMoney } from "@/lib/format";
import { loopTariefNaActie } from "./actions";

/**
 * De twee knoppen bij een tarief dat niet klopt met de historie (B1). Zeggen wat ze doen, met de bedragen erbij:
 * - "Tarief op de inzet klopt": legt dat bedrag vast in de historie per de datum die erbij hoort;
 * - "Historie klopt": zet het tarief op de inzet gelijk aan wat de historie zegt.
 */
export function TariefNalopenKnoppen({
  inzetId,
  wie,
  kopie,
  verwacht,
  kopieKloptPer,
}: {
  inzetId: string;
  wie: string;
  kopie: { bedrag: string | null };
  verwacht: { bedrag: string; geldigVanaf: string } | null;
  kopieKloptPer: string | null;
}) {
  const [pending, start] = useTransition();
  const kies = (keuze: "kopie" | "historie") =>
    start(async () => {
      const r = await loopTariefNaActie({ inzetId, keuze, tarief: kopie.bedrag });
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {kopie.bedrag !== null && kopieKloptPer ? (
        <div className="space-y-1">
          <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`Tarief op de inzet klopt: ${wie}`} onClick={() => kies("kopie")}>
            Tarief op de inzet klopt
          </Button>
          <p className="text-xs text-muted-foreground">
            Legt {fmtMoney(kopie.bedrag)} vast in de historie per {fmtDateShort(kopieKloptPer)}.
          </p>
        </div>
      ) : null}
      {verwacht ? (
        <div className="space-y-1">
          <Button type="button" size="sm" variant="outline" disabled={pending} aria-label={`Historie klopt: ${wie}`} onClick={() => kies("historie")}>
            Historie klopt
          </Button>
          <p className="text-xs text-muted-foreground">
            Zet het tarief op de inzet op {fmtMoney(verwacht.bedrag)} (sinds {fmtDateShort(verwacht.geldigVanaf)}).
          </p>
        </div>
      ) : null}
    </div>
  );
}
