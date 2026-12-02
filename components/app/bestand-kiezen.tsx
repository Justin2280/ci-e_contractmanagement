"use client";

import { useId, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Bestandsveld met Nederlandse tekst ("Bestand kiezen" / "Geen bestand gekozen") in plaats van de knop van de
 * browser, die de taal van de browser volgt ("Choose File · No file chosen"). Het echte invoerveld blijft in het
 * formulier en is met het toetsenbord te bedienen via de knop.
 */
export function BestandKiezen({ name, accept, required }: { name: string; accept?: string; required?: boolean }) {
  const id = useId();
  const [naam, setNaam] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input id={id} type="file" name={name} accept={accept} required={required} className="peer sr-only" onChange={(e) => setNaam(e.target.files?.[0]?.name ?? null)} />
      <label htmlFor={id} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cursor-pointer peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50")}>
        Bestand kiezen
      </label>
      <span className="text-xs text-muted-foreground">{naam ?? "Geen bestand gekozen"}</span>
    </div>
  );
}
