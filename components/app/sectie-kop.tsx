import type { ReactNode } from "react";

/** Tussenkop boven een groep vlakken op een pagina, met daarachter een korte toelichting of telling. */
export function SectieKop({ titel, children }: { titel: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <h2 className="text-base font-semibold">{titel}</h2>
      {children ? <span className="text-sm text-muted-foreground">{children}</span> : null}
    </div>
  );
}
