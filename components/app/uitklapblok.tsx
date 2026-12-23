import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Een kaart die je open- en dichtklapt (native <details>, werkt zonder JavaScript). Voor wat je zelden nodig hebt:
 * het blok staat standaard dicht en de kop zegt in een paar woorden wat erin staat.
 */
export function Uitklapblok({
  titel,
  technisch,
  samenvatting,
  open,
  id,
  className,
  children,
}: {
  titel: string;
  /** Technische naam, klein achter de titel (bv. "Microsoft Graph"). */
  technisch?: string;
  /** Korte regel onder de titel: wat staat erin of hoe staat het ervoor. */
  samenvatting?: ReactNode;
  open?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    // suppressHydrationWarning: de browser kan het blok al openen (link naar #id) voordat React het overneemt.
    <details open={open} suppressHydrationWarning className={cn("group rounded-xl border bg-card text-card-foreground", className)}>
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-xl px-4 py-3 outline-none group-open:rounded-b-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        <span className="min-w-0">
          <span className="font-heading text-base font-semibold">{titel}</span>
          {technisch ? <span className="ml-2 text-xs text-muted-foreground">{technisch}</span> : null}
          {samenvatting ? <span className="mt-0.5 block text-sm text-muted-foreground">{samenvatting}</span> : null}
        </span>
      </summary>
      {/* id op de inhoud: een link naar #id klapt het blok in Chromium vanzelf open. */}
      <div id={id} className="scroll-mt-4 border-t px-4 py-4">
        {children}
      </div>
    </details>
  );
}
