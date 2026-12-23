"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { allesGefactureerd, zetOpmerking, zetVinkje } from "./actions";

/** Kort zichtbaar "opgeslagen" na een geslaagde opslag; verdwijnt vanzelf. */
function useKortBevestigd(): [boolean, () => void] {
  const [zichtbaar, setZichtbaar] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const bevestig = () => {
    if (timer.current) clearTimeout(timer.current);
    setZichtbaar(true);
    timer.current = setTimeout(() => setZichtbaar(false), 1800);
  };
  return [zichtbaar, bevestig];
}

/** Vinkje dat direct opslaat; na opslaan verschijnt kort "opgeslagen", bij een fout springt het terug en verschijnt de melding. */
export function Vinkje({ id, veld, waarde, label }: { id: string; veld: "urenbonOntvangen" | "gefactureerd"; waarde: boolean; label: string }) {
  const [optimistisch, setOptimistisch] = useOptimistic(waarde);
  const [pending, start] = useTransition();
  const [fout, setFout] = useState<string | null>(null);
  const [bevestigd, bevestig] = useKortBevestigd();
  return (
    <label className="relative inline-flex cursor-pointer flex-col items-center justify-center p-2" title={label}>
      <input
        type="checkbox"
        className="size-4 cursor-pointer"
        aria-label={label}
        checked={optimistisch}
        disabled={pending}
        onChange={(e) => {
          const nieuw = e.target.checked;
          setFout(null);
          start(async () => {
            setOptimistisch(nieuw);
            const r = await zetVinkje({ id, veld, waarde: nieuw });
            if (r && !r.ok) setFout(r.message ?? "Opslaan mislukt");
            else bevestig();
          });
        }}
      />
      {/* "opgeslagen" zweeft onder het vinkje, zodat de regel niet hoger wordt; een foutmelding krijgt wel ruimte. */}
      <span aria-live="polite" className={cn("text-[11px] leading-4", fout ? "whitespace-normal" : "absolute top-full left-1/2 -mt-2 -translate-x-1/2")}>
        {fout ? (
          <span className="text-destructive">{fout}</span>
        ) : bevestigd ? (
          <span className="inline-flex items-center gap-0.5 text-emerald-700">
            <Check className="size-3" aria-hidden />
            opgeslagen
          </span>
        ) : null}
      </span>
    </label>
  );
}

/** Alle regels van de periode in één keer op gefactureerd, na een bevestiging in de pagina. */
export function IedereenGefactureerdKnop({ periodeId, open }: { periodeId: string; open: number }) {
  const [vraag, setVraag] = useState(false);
  const [melding, setMelding] = useState<{ ok: boolean; tekst: string } | null>(null);
  const [pending, start] = useTransition();
  if (open === 0 && !melding) return <p className="text-sm text-muted-foreground">Iedereen in deze periode is gefactureerd.</p>;
  if (open === 0 && melding) return <p className="text-sm text-emerald-700">{melding.tekst}</p>;
  if (!vraag) {
    return (
      <div className="space-y-1">
        <Button type="button" variant="secondary" size="sm" onClick={() => setVraag(true)}>
          Iedereen gefactureerd
        </Button>
        {melding ? <p className={melding.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{melding.tekst}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
      <p>
        {open === 1 ? "De laatste regel" : `Alle ${open} openstaande regels`} van deze periode op <strong>gefactureerd</strong> zetten?
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await allesGefactureerd({ periodeId });
              setMelding({ ok: !!r?.ok, tekst: r?.message ?? (r?.ok ? "Opgeslagen" : "Opslaan mislukt") });
              setVraag(false);
            })
          }
        >
          {pending ? "Bezig…" : "Ja, iedereen gefactureerd"}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setVraag(false)}>
          Annuleren
        </Button>
      </div>
    </div>
  );
}

/** Opmerking die opslaat bij het verlaten van het veld (of Enter). */
export function Opmerking({ id, waarde }: { id: string; waarde: string }) {
  const [tekst, setTekst] = useState(waarde);
  const [opgeslagen, setOpgeslagen] = useState(waarde);
  const [status, setStatus] = useState<"" | "opgeslagen" | string>("");
  const [pending, start] = useTransition();
  const bewaar = () => {
    if (tekst.trim() === opgeslagen.trim()) return;
    start(async () => {
      const r = await zetOpmerking({ id, opmerking: tekst });
      if (r && !r.ok) setStatus(r.message ?? "Opslaan mislukt");
      else {
        setOpgeslagen(tekst);
        setStatus("opgeslagen");
      }
    });
  };
  // "opslaan…" en "opgeslagen" staan rechts in het veld, een foutmelding eronder.
  const bezigOfKlaar = pending || status === "opgeslagen";
  return (
    <div className="relative min-w-40 lg:max-xl:min-w-36">
      <Input
        value={tekst}
        onChange={(e) => {
          setTekst(e.target.value);
          setStatus("");
        }}
        onBlur={bewaar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        maxLength={500}
        aria-label="Opmerking"
        placeholder="Opmerking"
        className={cn("bg-background text-sm", bezigOfKlaar && "pr-20")}
      />
      <span className={cn("text-xs", bezigOfKlaar ? "pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-muted-foreground" : status && "mt-1 block whitespace-normal text-destructive")}>
        {pending ? "opslaan…" : status}
      </span>
    </div>
  );
}
