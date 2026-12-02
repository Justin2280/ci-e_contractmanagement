"use client";

import { useState, type ReactNode } from "react";
import { MenuIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarNav } from "@/components/app/sidebar-nav";

/**
 * Menu voor smalle schermen (B-087): een balk bovenaan met een menuknop die de navigatie als paneel opent.
 * Op brede schermen staat de zijbalk er al; daar is deze balk verborgen.
 */
export function MobielMenu({ badges, voet }: { badges?: Partial<Record<string, number>>; voet?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const totaal = (badges?.["/inbox"] ?? 0) + (badges?.["/acties"] ?? 0);
  return (
    <div className="sticky top-0 z-40 flex items-center gap-2 border-b bg-card px-4 py-2 md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={<Button variant="ghost" size="sm" aria-label="Menu openen" className="relative gap-2 px-2" />}>
          <MenuIcon className="size-5" aria-hidden />
          <span>Menu</span>
          {totaal ? <span className="size-2 rounded-full bg-amber-500" aria-hidden /> : null}
        </SheetTrigger>
        <SheetContent side="left" showCloseButton={false} className="w-72 gap-0 p-4">
          <div className="mb-4 flex items-start justify-between px-3">
            <div>
              <SheetTitle className="text-lg font-semibold tracking-tight">Contractbeheer</SheetTitle>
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
      <span className="font-semibold tracking-tight">Contractbeheer</span>
    </div>
  );
}
