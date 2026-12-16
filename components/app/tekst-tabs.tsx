import Link from "next/link";
import { cn } from "@/lib/utils";

export type TekstTab = { href: string; label: string; actief: boolean };

/** Tabs als tekst onder de paginatitel: de actieve tab heeft een oranje streep. Elke tab is een gewone link. */
export function TekstTabs({ tabs, label }: { tabs: TekstTab[]; label: string }) {
  return (
    <nav aria-label={label} className="-mb-px flex gap-6 overflow-x-auto">
      {tabs.map((t) => (
        <Link
          key={t.label}
          href={t.href}
          aria-current={t.actief ? "page" : undefined}
          className={cn(
            "border-b-[3px] pt-1 pb-2.5 text-sm tracking-wide whitespace-nowrap transition-colors outline-none focus-visible:bg-accent",
            t.actief ? "border-brand font-semibold text-foreground" : "border-transparent text-muted-foreground hover:border-input hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
