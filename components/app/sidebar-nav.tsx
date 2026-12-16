"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Briefcase,
  FileText,
  Building2,
  Inbox,
  ListChecks,
  Receipt,
  Settings,
  Smile,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; icon: LucideIcon };

/**
 * Volgorde naar gebruik (3D-W6): eerst waar het dagelijkse werk gebeurt; Instellingen los onderaan.
 * Medewerkers staat niet meer apart: dat is Inzetten, weergave "Per medewerker" (A3).
 */
const items: Item[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/acties", label: "Acties", icon: ListChecks },
  { href: "/inzetten", label: "Inzetten", icon: Briefcase },
  { href: "/klanten", label: "Klanten", icon: Building2 },
  { href: "/contracten", label: "Contracten", icon: FileText },
  { href: "/facturatie", label: "Facturatie", icon: Receipt },
  { href: "/tevredenheid", label: "Klanttevredenheid", icon: Smile },
];
const onderaan: Item = { href: "/instellingen", label: "Instellingen", icon: Settings };

const BADGE_UITLEG: Record<string, string> = {
  "/inbox": "mails te beoordelen",
  "/acties": "open acties",
  "/tevredenheid": "uitnodigingen klaar om te versturen",
};

/**
 * Het hoofdmenu. `compact` toont alleen iconen (de smalle menubalk): de naam staat er dan voor schermlezers en
 * verschijnt naast het icoon als de muis of de focus erop staat.
 */
export function SidebarNav({ badges, onNavigate, compact = false }: { badges?: Partial<Record<string, number>>; onNavigate?: () => void; compact?: boolean }) {
  const pathname = usePathname();
  const link = ({ href, label, icon: Icon }: Item) => {
    // De pagina van één medewerker hoort bij Inzetten (de lijst Medewerkers is daarin opgegaan).
    const active = href === "/" ? pathname === "/" : pathname.startsWith(href) || (href === "/inzetten" && pathname.startsWith("/medewerkers"));
    const badge = badges?.[href];
    return (
      <Link
        key={href}
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        data-label={compact ? label : undefined}
        className={cn(
          "relative flex items-center rounded-md text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          // De actieve pagina: lichte oranje tint met een oranje streep links.
          "before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full",
          active ? "bg-brand-soft font-medium text-foreground before:bg-brand" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          compact
            ? "h-10 justify-center after:pointer-events-none after:absolute after:left-full after:z-50 after:ml-2 after:rounded after:bg-primary after:px-2 after:py-1 after:text-xs after:font-medium after:whitespace-nowrap after:text-primary-foreground after:opacity-0 after:content-[attr(data-label)] hover:after:opacity-100 focus-visible:after:opacity-100"
            : "gap-3 px-3 py-2",
        )}
      >
        <Icon className={compact ? "size-5 shrink-0" : "size-4 shrink-0"} aria-hidden />
        <span className={compact ? "sr-only" : "min-w-0 flex-1 truncate"}>{label}</span>
        {badge ? (
          <span
            title={`${badge} ${BADGE_UITLEG[href] ?? ""}`.trim()}
            className={cn(
              "rounded-full bg-brand text-center font-semibold text-brand-foreground",
              compact ? "absolute top-0.5 right-0.5 min-w-4 px-1 text-[10px] leading-4" : "min-w-5 px-1.5 py-0.5 text-xs",
            )}
          >
            {badge}
            <span className="sr-only"> {BADGE_UITLEG[href]}</span>
          </span>
        ) : null}
      </Link>
    );
  };
  return (
    <nav aria-label="Hoofdmenu" className="flex flex-1 flex-col gap-1">
      {items.map(link)}
      <div className={cn("mt-auto", compact ? "pt-3" : "pt-6")}>
        <div className={cn("border-t", compact ? "pt-3" : "pt-4")}>{link(onderaan)}</div>
      </div>
    </nav>
  );
}
