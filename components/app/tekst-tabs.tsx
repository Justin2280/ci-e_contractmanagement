import Link from "next/link";
import { cn } from "@/lib/utils";

export type TekstTab = { href: string; label: string; actief: boolean };

/** Tabs als tekst onder de paginatitel: de actieve tab heeft een oranje streep. Elke tab is een gewone link. */
export function TekstTabs({ tabs, label }: { tabs: TekstTab[]; label: string }) {
  return (
    <nav aria-label={label} className="-mx-1.5 -mb-px flex gap-6 overflow-x-auto px-1.5">
      {tabs.map((t) => (
        <Link
          key={t.label}
          href={t.href}
          aria-current={t.actief ? "page" : undefined}
          className={cn(
            "group/tab border-b-[3px] pt-1 pb-2.5 text-sm tracking-wide whitespace-nowrap transition-colors outline-none",
            t.actief ? "border-brand font-semibold text-foreground" : "border-transparent text-muted-foreground hover:border-input hover:text-foreground",
          )}
        >
          {/* De focusrand zit om de tekst: om de link zelf zou de balk (overflow) hem afknippen. */}
          <span className="-mx-1 rounded-sm px-1 py-0.5 group-focus-visible/tab:ring-2 group-focus-visible/tab:ring-foreground">{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
