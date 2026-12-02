"use client";

import { useId, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Bestandsveld met Nederlandse tekst ("Bestand kiezen" / "Geen bestand gekozen") in plaats van de knop van de
 * browser, die de taal van de browser volgt ("Choose File · No file chosen"). Het echte invoerveld blijft in het
 * formulier en is met het toetsenbord te bedienen via de knop.
 */
/**
 * `maxMb`: een groter bestand wordt in de browser al geweigerd (de keuze wordt gewist, met een melding). De server
 * neemt verzoeken boven de grens van `next.config.ts` niet aan en toont dan een kaal foutscherm (B-001).
 */
export function BestandKiezen({
  name,
  accept,
  required,
  maxMb,
}: {
  name: string;
  accept?: string;
  required?: boolean;
  maxMb?: number;
}) {
  const id = useId();
  const [naam, setNaam] = useState<string | null>(null);
  const [teGroot, setTeGroot] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        id={id}
        type="file"
        name={name}
        accept={accept}
        required={required}
        className="peer sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && maxMb && f.size > maxMb * 1024 * 1024) {
            e.target.value = "";
            setNaam(null);
            setTeGroot(
              `${f.name} is ${(f.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB; het maximum is ${maxMb} MB. Exporteer alleen de antwoorden die je nodig hebt, of splits het bestand.`,
            );
            return;
          }
          setTeGroot(null);
          setNaam(f?.name ?? null);
        }}
      />
      <label
        htmlFor={id}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "cursor-pointer peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50",
        )}
      >
        Bestand kiezen
      </label>
      <span className="text-xs text-muted-foreground">
        {naam ?? "Geen bestand gekozen"}
      </span>
      {teGroot ? (
        <span role="alert" className="basis-full text-xs text-destructive">
          {teGroot}
        </span>
      ) : null}
    </div>
  );
}
