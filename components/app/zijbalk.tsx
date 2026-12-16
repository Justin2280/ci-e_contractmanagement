"use client";

import { useState } from "react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarNav } from "@/components/app/sidebar-nav";
import { MENU_COOKIE } from "@/lib/menu-cookie";

/**
 * Menubalk links op brede schermen: smal met alleen iconen, uit te klappen naar iconen met tekst. De keuze wordt
 * onthouden. Op een smal scherm staat deze balk er niet; daar opent de menuknop het paneel (MobielMenu).
 */
export function Zijbalk({ badges, beginOpen }: { badges?: Partial<Record<string, number>>; beginOpen: boolean }) {
  const [open, setOpen] = useState(beginOpen);
  const wissel = () => {
    const nieuw = !open;
    setOpen(nieuw);
    document.cookie = `${MENU_COOKIE}=${nieuw ? "open" : "smal"}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <aside
      data-menu={open ? "open" : "smal"}
      className={cn("sticky top-14 z-30 hidden h-[calc(100vh-3.5rem)] shrink-0 flex-col border-r bg-card py-3 md:flex", open ? "w-60 overflow-y-auto px-3" : "w-14 px-2")}
    >
      <button
        type="button"
        onClick={wissel}
        aria-expanded={open}
        aria-label={open ? "Menu inklappen" : "Menu uitklappen"}
        title={open ? "Menu inklappen" : "Menu uitklappen"}
        className={cn(
          "mb-2 flex h-8 shrink-0 items-center gap-3 rounded-md text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
          open ? "px-3" : "justify-center",
        )}
      >
        {open ? <ChevronsLeft className="size-4" aria-hidden /> : <ChevronsRight className="size-4" aria-hidden />}
        {open ? <span>Inklappen</span> : null}
      </button>
      <SidebarNav badges={badges} compact={!open} />
    </aside>
  );
}
