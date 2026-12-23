"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { syncNow } from "./actions";
import type { ActionState } from "../inzetten/actions";

export function SyncButton({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(syncNow, null);
  return (
    <form action={action} className="flex max-w-xs flex-col items-start gap-1 xl:items-end xl:text-right">
      <Button type="submit" variant="outline" disabled={pending || !configured}>
        {pending ? "Ophalen…" : "Nieuwe mails ophalen"}
      </Button>
      {/* Zichtbaar waarom de knop grijs is, niet alleen in een tooltip (3C-F16). Nieuwe mails komen ook vanzelf binnen. */}
      {!configured ? <span className="text-xs text-muted-foreground">Niet beschikbaar: de mailkoppeling is niet ingesteld.</span> : null}
      {state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null}
    </form>
  );
}
