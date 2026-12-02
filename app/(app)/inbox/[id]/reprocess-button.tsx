"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { reprocessEmail } from "../actions";
import type { ActionState } from "../../inzetten/actions";

/** Laat de mail opnieuw lezen en het voorstel opnieuw maken (W3: de knop zegt wat hij doet). */
export function ReprocessButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reprocessEmail, null);
  return (
    <form action={action} className="flex max-w-xs flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Bezig met lezen…" : "Opnieuw laten lezen"}
      </Button>
      <span className="text-xs text-muted-foreground">Het voorstel wordt opnieuw gemaakt uit de mail; je eigen wijzigingen in het formulier gaan verloren.</span>
      {state?.message ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null}
    </form>
  );
}
