"use client";

import { useActionState, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createActie, runRulesNow, wijsActieToe, zetActieStatus } from "./actions";
import type { ActionState } from "../inzetten/actions";

export function RunRulesButton() {
  const [state, action, pending] = useActionState<ActionState, FormData>(runRulesNow, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant="outline" disabled={pending} title="Kijkt nu wat er moet gebeuren (dat gebeurt ook elke nacht vanzelf)">
        {pending ? "Bezig…" : "Acties bijwerken"}
      </Button>
      {state ? (
        <span role="status" className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>
          {state.message}
        </span>
      ) : null}
    </form>
  );
}

/**
 * Keuzelijst die direct opslaat (B-116): geen aparte knop, met een korte bevestiging ernaast. Geldt voor alle
 * acties van één kaart; hebben die verschillende actiehouders, dan staat er "Verschillend".
 */
export function Toewijzen({ ids, userId, users }: { ids: string[]; userId: string | null | "verschillend"; users: Array<{ id: string; label: string }> }) {
  const [waarde, setWaarde] = useOptimistic(userId ?? "");
  const [pending, start] = useTransition();
  const [melding, setMelding] = useState<{ ok: boolean; tekst: string } | null>(null);
  return (
    <span className="inline-flex max-w-full items-center">
      <select
        aria-label="Toegewezen aan"
        value={waarde}
        disabled={pending}
        onChange={(e) => {
          const nieuw = e.target.value;
          setMelding(null);
          start(async () => {
            setWaarde(nieuw);
            const r = await wijsActieToe({ ids, userId: nieuw });
            setMelding({ ok: Boolean(r?.ok), tekst: r?.ok ? "Opgeslagen" : (r?.message ?? "Opslaan mislukt") });
          });
        }}
        className="h-8 max-w-40 rounded-lg border border-input bg-background px-2 text-xs"
      >
        {waarde === "verschillend" ? (
          <option value="verschillend" disabled>
            Verschillend
          </option>
        ) : null}
        <option value="">Niemand</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.label}
          </option>
        ))}
      </select>
      <span role="status" className={cn("text-xs not-empty:ml-2", melding?.ok ? "text-emerald-700" : "text-destructive")}>
        {pending ? <span className="text-muted-foreground">Opslaan…</span> : melding?.tekst}
      </span>
    </span>
  );
}

/**
 * Knop die de status van een actie zet (Afgerond, Genegeerd, Heropenen). De regel verdwijnt daarna uit de lijst;
 * de melding rechtsboven zegt wat er gebeurde, met "Ongedaan maken" (B-116).
 */
export function StatusKnop({
  id,
  status,
  vorige,
  label,
  variant = "ghost",
  ariaLabel,
}: {
  id: string;
  status: "afgerond" | "genegeerd" | "open";
  vorige?: string;
  label: string;
  variant?: "ghost" | "secondary" | "outline";
  ariaLabel?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      disabled={pending}
      aria-label={ariaLabel}
      onClick={() =>
        start(async () => {
          const r = await zetActieStatus({ id, status });
          if (!r?.ok) {
            toast.error(r?.message ?? "Opslaan mislukt");
            return;
          }
          toast.success(r.message, {
            action:
              vorige && vorige !== status
                ? {
                    label: "Ongedaan maken",
                    onClick: async () => {
                      const terug = await zetActieStatus({ id, status: vorige });
                      if (!terug?.ok) toast.error(terug?.message ?? "Terugzetten mislukt");
                    },
                  }
                : undefined,
          });
        })
      }
    >
      {pending ? "Bezig…" : label}
    </Button>
  );
}

const SOORT_OPTIES: Array<{ value: string; label: string }> = [
  { value: "handmatig", label: "Handmatig" },
  { value: "contract_opvragen", label: "Contract opvragen" },
  { value: "verlenging_uitvragen", label: "Verlenging uitvragen" },
  { value: "indexatie_aanvragen", label: "Indexatie aanvragen" },
];

export function NieuweActieForm({ users }: { users: Array<{ id: string; label: string }> }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createActie, null);
  const [, startSubmit] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  // Alleen na succes leegmaken; bij een fout blijft de invoer staan (B-104).
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        // Zelf versturen: React maakt een formulier met een action na afloop altijd leeg, ook bij een fout.
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startSubmit(() => action(fd));
      }}
      className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 lg:grid-cols-6"
    >
      <Input name="titel" placeholder="Wat moet er gebeuren?" aria-label="Titel" required className="sm:col-span-2 lg:col-span-2" />
      <select name="soort" aria-label="Soort" defaultValue="handmatig" className="h-8 rounded-lg border border-input bg-background px-2 text-sm">
        {SOORT_OPTIES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <Input name="vervaldatum" type="date" aria-label="Uiterlijk" title="Uiterlijk (mag leeg)" />
      <select name="toegewezenUserId" aria-label="Toegewezen aan" className="h-8 rounded-lg border border-input bg-background px-2 text-sm" defaultValue="">
        <option value="">Niemand</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.label}
          </option>
        ))}
      </select>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Bezig…" : "Toevoegen"}
      </Button>
      <Input name="omschrijving" placeholder="Toelichting (mag leeg)" aria-label="Toelichting" className="sm:col-span-2 lg:col-span-6" />
      {state ? (
        <span role="status" className={(state.ok ? "text-emerald-700" : "text-destructive") + " text-sm sm:col-span-2 lg:col-span-6"}>
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
