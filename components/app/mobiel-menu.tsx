"use client";

import { useState, type ReactNode } from "react";
import { MenuIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNav } from "@/components/app/sidebar-nav";
import { Logo } from "@/components/app/logo";

/**
 * Menu voor smalle schermen (B-087): een balk bovenaan met een menuknop die de navigatie als paneel opent.
 * Op brede schermen staat de zijbalk er al; daar is deze balk verborgen.
 */
export function MobielMenu({ badges, voet }: { badges?: Partial<Record<string, number>>; voet?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sticky top-0 z-40 flex h-14 items-center gap-2 bg-topbar px-3 text-topbar-foreground md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={<Button variant="ghost" size="sm" aria-label="Menu openen" className="relative gap-2 px-2 text-topbar-foreground hover:bg-white/10 hover:text-topbar-foreground aria-expanded:bg-white/10 aria-expanded:text-topbar-foreground" />}>
          <MenuIcon className="size-5" aria-hidden />
          <span>Menu</span>
        </SheetTrigger>
        <SheetContent side="left" showCloseButton={false} className="w-72 gap-0 p-4">
          <div className="mb-4 flex items-start justify-between px-3">
            <div>
              <SheetTitle className="font-heading text-lg font-semibold tracking-tight">Contractbeheer</SheetTitle>
              <div className="text-xs text-muted-foreground">CI-Engineers</div>
            </div>
            <SheetClose render={<Button variant="ghost" size="icon-sm" aria-label="Menu sluiten" />}>
              <XIcon aria-hidden />
            </SheetClose>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <SidebarNav badges={badges} onNavigate={() => setOpen(false)} />
            {voet}
          </div>
        </SheetContent>
      </Sheet>
      <Logo className="ml-1 h-7 w-8 shrink-0" />
      <span className="font-heading font-semibold tracking-tight">Contractbeheer</span>
    </div>
  );
}
