"use client";

import Link from "next/link";
import { createKlant } from "./actions";
import type { ActionState } from "../inzetten/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";
import { KLANT_SOORT_LABELS } from "@/lib/labels";

/** Formulier "Nieuwe klant"; opent via de knop op de lijst Klanten (M7). */
export function NieuweKlantForm() {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(createKlant);
  return (
    <form action={action} className="space-y-3">
      <NieuweKlantVelden key={versie} state={state} />
      {state && !state.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Aanmaken…" : "Klant aanmaken"}
        </Button>
        <Link href="/klanten" className={buttonVariants({ variant: "ghost" })}>
          Annuleren
        </Link>
      </div>
    </form>
  );
}

function NieuweKlantVelden({ state }: { state: ActionState }) {
  const v = formulierWaarden(state);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor="nk-naam" className="text-xs text-muted-foreground">
          Naam
        </Label>
        <Input id="nk-naam" name="naam" placeholder="bv. Bouwcombinatie Nieuw-Zuid" required autoFocus defaultValue={v.tekst("naam", "")} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nk-soort" className="text-xs text-muted-foreground">
          Soort
        </Label>
        <select id="nk-soort" name="soort" defaultValue={v.tekst("soort", "aannemer")} className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm">
          {Object.entries(KLANT_SOORT_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="nk-aliassen" className="text-xs text-muted-foreground">
          Andere namen (optioneel, met komma&apos;s)
        </Label>
        <Input id="nk-aliassen" name="aliassen" placeholder="bv. Mobilis, TBI" defaultValue={v.tekst("aliassen", "")} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="nk-kvk" className="text-xs text-muted-foreground">
          KvK-nummer (optioneel)
        </Label>
        <Input id="nk-kvk" name="kvk" inputMode="numeric" placeholder="8 cijfers" defaultValue={v.tekst("kvk", "")} />
      </div>
    </div>
  );
}
