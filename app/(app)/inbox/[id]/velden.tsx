"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { MAANDNAMEN } from "@/components/app/maand-dag-veld";
import { fmtBedragInvoer, parseBedrag } from "@/lib/format";
import { optioneleMaandDag } from "@/lib/settings-schema";

const bedragOfNull = (tekst: string) => {
  const n = parseBedrag(tekst);
  return n === null || Number.isNaN(n) ? null : n;
};

/**
 * Bedragveld voor het beoordeelscherm: toont "95,10" (komma) en leest wat een Nederlander typt ("95,10", "1.000,50").
 * Geeft het getal door, of null bij leeg of onleesbaar (met een melding onder het veld).
 */
export function BedragInvoer({
  waarde,
  onChange,
  className,
  wrapperClassName = "block",
  ariaLabel,
}: {
  waarde: number | null;
  onChange: (n: number | null) => void;
  className?: string;
  wrapperClassName?: string;
  ariaLabel?: string;
}) {
  const [tekst, setTekst] = useState(fmtBedragInvoer(waarde));
  const [vorige, setVorige] = useState(waarde);
  // Een bedrag dat van buitenaf verandert (bv. een tarief uit de lijst gekozen) komt in het veld.
  if (waarde !== vorige) {
    setVorige(waarde);
    if (bedragOfNull(tekst) !== waarde) setTekst(fmtBedragInvoer(waarde));
  }
  const gelezen = parseBedrag(tekst);
  const onleesbaar = gelezen !== null && Number.isNaN(gelezen);
  return (
    <span className={wrapperClassName}>
      <Input
        className={className}
        inputMode="decimal"
        value={tekst}
        aria-label={ariaLabel}
        aria-invalid={onleesbaar || undefined}
        onChange={(ev) => {
          setTekst(ev.target.value);
          onChange(bedragOfNull(ev.target.value));
        }}
      />
      {onleesbaar ? <span className="block text-xs text-destructive">Geen geldig bedrag, bv. 95,50</span> : null}
    </span>
  );
}

/**
 * Jaarlijkse datum als dag + maandkeuze (zoals het contractformulier), voor een "MM-DD"-waarde in de state.
 * `onChange` krijgt de "MM-DD" (of null als beide leeg zijn) en een foutmelding als de invoer niet compleet of niet geldig is.
 */
export function MaandDagKeuze({ waarde, veld, onChange }: { waarde: string | null; veld: string; onChange: (waarde: string | null, fout: string | null) => void }) {
  const m = String(waarde ?? "").match(/^(\d{2})-(\d{2})$/);
  const [dag, setDag] = useState(m ? String(Number(m[2])) : "");
  const [maand, setMaand] = useState(m ? String(Number(m[1])) : "");
  const uitkomst = optioneleMaandDag(dag, maand, veld);
  const wijzig = (d: string, mnd: string) => {
    setDag(d);
    setMaand(mnd);
    const u = optioneleMaandDag(d, mnd, veld);
    onChange(u.ok ? u.waarde : null, u.ok ? null : u.fout);
  };
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input type="number" min={1} max={31} className="w-20" value={dag} onChange={(ev) => wijzig(ev.target.value, maand)} placeholder="dag" aria-label={`${veld}: dag`} />
        <select value={maand} onChange={(ev) => wijzig(dag, ev.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" aria-label={`${veld}: maand`}>
          <option value="">—</option>
          {MAANDNAMEN.map((n, i) => (
            <option key={n} value={String(i + 1)}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {!uitkomst.ok ? <p className="text-xs text-destructive">{uitkomst.fout}</p> : null}
    </div>
  );
}

/** Einddatumveld dat alleen bij "Vaste datum" een datum vraagt; anders een korte uitleg. */
export function EinddatumVeld({ soort, waarde, onChange, klein }: { soort: string; waarde: string | null; onChange: (v: string | null) => void; klein?: boolean }) {
  if (soort !== "vast") {
    return <p className={`flex items-center text-muted-foreground ${klein ? "h-8 text-xs" : "h-9 text-sm"}`}>Alleen bij ‘Vaste datum’</p>;
  }
  return <Input type="date" className={klein ? "h-8 text-xs" : undefined} value={waarde ?? ""} onChange={(ev) => onChange(ev.target.value.trim() === "" ? null : ev.target.value)} />;
}
