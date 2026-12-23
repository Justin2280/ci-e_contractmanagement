import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Strook onder de kop van een detailpagina met de belangrijkste gegevens naast elkaar. De kolommen geef je mee met className. */
export function Kenmerken({ className, ...props }: ComponentProps<"dl">) {
  return <dl data-testid="kenmerken" className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-3 rounded-lg border bg-card px-4 py-3 text-sm sm:grid-cols-2", className)} {...props} />;
}

export function Kenmerk({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
