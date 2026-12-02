"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { BestandKiezen } from "@/components/app/bestand-kiezen";
import { slaUitnodigingOver, uploadExcel, vernieuwFormulieren } from "./actions";
import type { ActionState } from "../inzetten/actions";

const Msg = ({ state }: { state: ActionState }) => (state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null);

export function ExcelUploadForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(uploadExcel, null);
  return (
    <form action={action} className="space-y-2">
      <BestandKiezen name="bestand" accept=".xlsx,.xls,.csv" maxMb={4} />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Inlezen…" : "Excel inlezen"}
        </Button>
        <Msg state={state} />
      </div>
    </form>
  );
}

/** "Overslaan" met een bevestiging: de uitnodiging verdwijnt uit de lijst en de actie wordt genegeerd. */
export function OverslaanKnop({ id, wie }: { id: string; wie: string }) {
  return (
    <form
      action={slaUitnodigingOver}
      className="inline"
      onSubmit={(e) => {
        if (!window.confirm(`Uitnodiging voor ${wie} overslaan? Je kunt hem later terugzetten onder "Afgeronde uitnodigingen".`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="ghost" className="h-7 px-2 text-xs">
        Overslaan
      </Button>
    </form>
  );
}

export function VernieuwFormulierenButton() {
  const [state, action, pending] = useActionState<ActionState>(vernieuwFormulieren, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Ophalen…" : "Formulieren opnieuw ophalen"}
      </Button>
      <Msg state={state} />
    </form>
  );
}
