import type { ComponentProps, ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Werkbalk boven een lijst: zoeken, filters en knoppen in één wit vlak. Een gewoon GET-formulier. */
export function Werkbalk({ className, ...props }: ComponentProps<"form">) {
  return <form method="get" data-testid="werkbalk" className={cn("mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2.5", className)} {...props} />;
}

/** Zoekveld met vergrootglas; het label is er alleen voor de schermlezer. */
export function ZoekVeld({ id = "q", label = "Zoeken", className, ...props }: Omit<ComponentProps<typeof Input>, "type"> & { label?: string }) {
  return (
    <div className="relative w-80 max-w-full">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input id={id} name={id} className={cn("h-9 w-full pl-8", className)} {...props} />
    </div>
  );
}

/** Keuzeveld in de werkbalk: het label staat in het veld, vóór de keuze. */
export function KeuzeVeld({ id, label, className, children, ...props }: ComponentProps<"select"> & { id: string; label: string }) {
  return (
    <div className="flex h-9 max-w-full items-center gap-2 rounded-md border border-input bg-background pl-2.5 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <label className="text-xs text-muted-foreground" htmlFor={id}>
        {label}
      </label>
      <select id={id} name={id} className={cn("h-full max-w-full min-w-0 rounded-r-md bg-transparent pr-2 text-sm outline-none", className)} {...props}>
        {children}
      </select>
    </div>
  );
}

/** Het aantal regels, rechts in de werkbalk. */
export function WerkbalkTelling({ children }: { children: ReactNode }) {
  return <span className="ml-auto px-1 text-sm text-muted-foreground">{children}</span>;
}
