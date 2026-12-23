"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { reprocessEmail } from "../actions";
import type { ActionState } from "../../inzetten/actions";

/** Onder de knoppen; telt vanaf sm niet mee voor de breedte, zodat het blok zo breed blijft als de knoppen. */
const onder = "order-last w-full text-xs sm:col-span-3 sm:w-0 sm:min-w-full";

/**
 * Laat de mail opnieuw lezen en het voorstel opnieuw maken (W3: de knop zegt wat hij doet).
 * Het formulier doet zelf niet mee in de opmaak (contents): de knop staat op één regel met de status en "Negeren", de
 * uitleg eronder over de volle breedte (raster in page.tsx).
 */
export function ReprocessButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reprocessEmail, null);
  return (
    <form action={action} className="contents">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Bezig met lezen…" : "Opnieuw laten lezen"}
      </Button>
      <span className={`${onder} text-muted-foreground`}>Het voorstel wordt opnieuw gemaakt uit de mail; je eigen wijzigingen in het formulier gaan verloren.</span>
      {state?.message ? <span className={`${onder} ${state.ok ? "text-emerald-700" : "text-destructive"}`}>{state.message}</span> : null}
    </form>
  );
}
