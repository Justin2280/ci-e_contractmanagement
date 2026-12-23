"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cbsPercentageAction, verwerkIndexatieAction } from "@/app/(app)/acties/actions";
import type { ActionState } from "@/app/(app)/inzetten/actions";
import { AFRONDING_LABELS, indexeerBedrag, type Afronding } from "@/lib/indexatie/bereken";
import { fmtMoney } from "@/lib/format";

export interface IndexatieInzetOptie {
  id: string;
  label: string;
  tarief: number | null;
}

/**
 * Verwerkt een indexatie op de lopende inzetten van een contract: percentage, ingangsdatum,
 * afronding en welke inzetten. Toont het nieuwe tarief per inzet vooraf.
 */
export function IndexatieForm({
  contractId,
  actieId,
  inzetten,
  wijze,
  defaultIngangsdatum,
  defaultPercentage,
  kwartaal = 2,
  compact,
}: {
  contractId: string;
  actieId?: string | null;
  inzetten: IndexatieInzetOptie[];
  wijze: "vooraf" | "achteraf_correctie";
  defaultIngangsdatum: string;
  /** Voorgevuld percentage, bv. het CBS-cijfer bij een tariefvoorstel. */
  defaultPercentage?: number | null;
  /** CBS-kwartaal volgens het contract (standaard 2). */
  kwartaal?: number;
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(verwerkIndexatieAction, null);
  const [pct, setPct] = useState(defaultPercentage !== null && defaultPercentage !== undefined ? String(defaultPercentage).replace(".", ",") : "");
  const [afronding, setAfronding] = useState<Afronding>("cent");
  const [open, setOpen] = useState(!compact);
  const [cbs, setCbs] = useState<{ ok: boolean; message: string; url: string } | null>(null);
  const [cbsBusy, setCbsBusy] = useState(false);
  const cbsJaar = Number(defaultIngangsdatum.slice(0, 4)) || new Date().getFullYear();
  async function haalCbs() {
    setCbsBusy(true);
    const r = await cbsPercentageAction(cbsJaar, kwartaal);
    setCbs(r);
    if (r.ok && r.percentage !== undefined) setPct(String(r.percentage).replace(".", ","));
    setCbsBusy(false);
  }
  const p = Number(pct.replace(",", "."));
  const geldig = pct.trim() !== "" && Number.isFinite(p);
  const verlaagt = geldig && p < 0;
  // Na een geslaagde verwerking: niet nog eens op dezelfde knop (de server slaat een dubbele indexatie ook over).
  const gedaan = Boolean(state?.ok);

  if (!open) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Indexatie verwerken
      </Button>
    );
  }

  return (
    <form action={action} className="space-y-3 text-sm">
      <input type="hidden" name="contractId" value={contractId} />
      {actieId ? <input type="hidden" name="actieId" value={actieId} /> : null}
      <input type="hidden" name="afronding" value={afronding} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Percentage</span>
          <div className="flex items-center gap-1">
            <Input name="percentage" value={pct} onChange={(e) => setPct(e.target.value)} className="h-8 w-20" placeholder="3,0" inputMode="decimal" required aria-invalid={pct.trim() !== "" && !geldig} />
            <span>%</span>
          </div>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Ingangsdatum</span>
          <Input type="date" name="ingangsdatum" defaultValue={defaultIngangsdatum} className="h-8 w-40" required />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Afronding</span>
          <select value={afronding} onChange={(e) => setAfronding(e.target.value as Afronding)} className="h-8 max-w-full rounded-lg border border-input bg-background px-2 text-sm">
            {Object.entries(AFRONDING_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">Akkoord klant op</span>
          <Input type="date" name="akkoordOp" className="h-8 w-40" />
        </label>
        <Button type="button" size="sm" variant="outline" onClick={haalCbs} disabled={cbsBusy} title={`CBS StatLine, CPA 7112, jaarmutatie ${kwartaal}e kwartaal`}>
          {cbsBusy ? "CBS…" : `CBS-percentage ${cbsJaar} ophalen`}
        </Button>
      </div>
      {cbs ? (
        <p className={cbs.ok ? "text-xs text-muted-foreground" : "text-xs text-amber-800"}>
          {cbs.message}{" "}
          <a href={cbs.url} target="_blank" rel="noreferrer" className="underline">
            StatLine
          </a>
        </p>
      ) : null}
      <div className="space-y-1.5">
        {inzetten.length === 0 ? <p className="text-xs text-muted-foreground">Geen lopende inzetten op dit contract.</p> : null}
        {inzetten.map((i) => (
          <label key={i.id} className="flex flex-wrap items-center gap-2 rounded-md border bg-card px-2.5 py-1.5">
            <input type="checkbox" name="inzetIds" value={i.id} defaultChecked={i.tarief !== null} />
            <span className="min-w-0 flex-1">{i.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {i.tarief !== null ? fmtMoney(i.tarief) : "geen tarief"}
              {i.tarief !== null && geldig ? ` → ${fmtMoney(indexeerBedrag(i.tarief, p, afronding))}` : ""}
            </span>
          </label>
        ))}
      </div>
      {pct.trim() !== "" && !geldig ? <p className="text-xs text-destructive">Vul een getal in, bijvoorbeeld 3,1.</p> : null}
      {verlaagt ? (
        <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">
          <input type="checkbox" name="verlagingToestaan" className="mt-0.5" />
          <span>Dit percentage is negatief: de tarieven gaan omlaag. Alleen verwerken als dat echt zo is afgesproken (vink aan om toch te verlagen).</span>
        </label>
      ) : null}
      <Input name="toelichting" placeholder="Toelichting (bv. CBS 7112, indexatiebon 2025-123)" className="h-8" />
      <p className="text-xs text-muted-foreground">
        {wijze === "achteraf_correctie"
          ? "Indexatie achteraf: na verwerken komt er een actie om de uren sinds de ingangsdatum via een correctiefactuur/-bon te verrekenen en daarna het nieuwe tarief te factureren."
          : "De nieuwe tarieven gelden vanaf de ingangsdatum; de tariefhistorie wordt bijgewerkt en de indexatie-aanvraag wordt afgerond."}
      </p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || !geldig || gedaan}>
          {pending ? "Verwerken…" : gedaan ? "Verwerkt" : "Indexatie verwerken"}
        </Button>
        {compact ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Annuleren
          </Button>
        ) : null}
        {state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null}
      </div>
    </form>
  );
}
