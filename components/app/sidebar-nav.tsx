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

export function SidebarNav({ badges, onNavigate }: { badges?: Partial<Record<string, number>>; onNavigate?: () => void }) {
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
        className={cn(
          "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
          active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden />
        <span className="flex-1">{label}</span>
        {badge ? (
          <span
            title={`${badge} ${BADGE_UITLEG[href] ?? ""}`.trim()}
            className={cn("rounded-full px-2 py-0.5 text-xs font-medium", active ? "bg-primary-foreground/20" : "bg-muted-foreground/15")}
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
      <div className="mt-auto pt-6">
        <div className="border-t pt-4">{link(onderaan)}</div>
      </div>
    </nav>
  );
}
