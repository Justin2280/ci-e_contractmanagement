import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Weergave } from "@/lib/queries/inzetten";

/** Schakelaar bovenaan Inzetten (A3): dezelfde gegevens per inzet of per medewerker. */
export function WeergaveSchakelaar({ huidig, perInzet, perMedewerker }: { huidig: Weergave; perInzet: string; perMedewerker: string }) {
  const knop = (weergave: Weergave, href: string, label: string) => (
    <Link
      href={href}
      aria-current={huidig === weergave ? "page" : undefined}
      className={cn(
        "inline-flex h-8 items-center rounded-[5px] px-3 text-sm whitespace-nowrap transition-colors",
        huidig === weergave ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
  return (
    <div className="space-y-1">
      <span className="block text-xs text-muted-foreground" id="weergave-label">
        Weergave
      </span>
      <nav aria-labelledby="weergave-label" className="inline-flex h-9 items-center gap-0.5 rounded-md border bg-muted p-0.5">
        {knop("inzet", perInzet, "Per inzet")}
        {knop("medewerker", perMedewerker, "Per medewerker")}
      </nav>
    </div>
  );
}
