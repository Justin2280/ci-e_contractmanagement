"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { bevestigOudeStatus } from "./actions";

/** "Klopt zo" bij een inzet die nog op een oude status stond: de uitgerekende status klopt, de inzet verdwijnt uit de lijst. */
export function KloptZoKnop({ id, wie }: { id: string; wie: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={pending}
      aria-label={`Klopt zo: ${wie}`}
      onClick={() =>
        start(async () => {
          const r = await bevestigOudeStatus({ id });
          if (r.ok) toast.success(r.message);
          else toast.error(r.message);
        })
      }
    >
      {pending ? "Bezig…" : "Klopt zo"}
    </Button>
  );
}
