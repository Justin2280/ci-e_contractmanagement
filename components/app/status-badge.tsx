import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { contractOntbreekt, FASE_LABELS, faseDetail, inzetFase, type FaseGegevens, type InzetFase } from "@/lib/inzetten/fase";

/** Kleur per uitgerekende fase (A2); "Einde verstreken" vraagt om aandacht en valt op. */
const INZET_FASE_KLASSE: Record<InzetFase, string> = {
  loopt: "bg-emerald-100 text-emerald-800 border-emerald-200",
  gepland: "bg-sky-100 text-sky-900 border-sky-200",
  einde_verstreken: "bg-red-100 text-red-900 border-red-300",
  beeindigd: "bg-muted text-muted-foreground",
};

export function InzetFaseBadge({ fase }: { fase: InzetFase }) {
  return (
    <Badge variant="outline" className={cn("font-medium", INZET_FASE_KLASSE[fase])}>
      {FASE_LABELS[fase]}
    </Badge>
  );
}

/** Klein label naast de fase als er geen contract aan de inzet gekoppeld is. */
export function ContractOntbreektLabel() {
  return (
    <Badge variant="outline" className="border-dashed border-violet-300 font-normal text-violet-900">
      Contract ontbreekt
    </Badge>
  );
}

/**
 * Fase van een inzet zoals in lijsten: badge, het label "Contract ontbreekt" als er geen contract is gekoppeld en
 * (met `detail`) een korte regel eronder ("start 04-01-2027", "loopt tot … (einde vastgelegd)").
 */
export function InzetFaseCel({ inzet, today, detail = false }: { inzet: FaseGegevens & { contractId: string | null }; today: string; detail?: boolean }) {
  const fase = inzetFase(inzet, today);
  const extra = detail ? faseDetail(inzet, today) : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <InzetFaseBadge fase={fase} />
      {extra ? <span className="block max-w-44 text-xs whitespace-normal text-muted-foreground">{extra}</span> : null}
      {contractOntbreekt(inzet, today) ? <ContractOntbreektLabel /> : null}
    </div>
  );
}

const ACTIE_STATUS: Record<string, { label: string; className: string }> = {
  open: { label: "Open", className: "bg-amber-100 text-amber-900 border-amber-200" },
  conceptmail_klaar: { label: "Concept klaar", className: "bg-sky-100 text-sky-900 border-sky-200" },
  verstuurd: { label: "Verstuurd", className: "bg-violet-100 text-violet-900 border-violet-200" },
  afgerond: { label: "Afgerond", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  genegeerd: { label: "Genegeerd", className: "bg-muted text-muted-foreground" },
};

const MAIL_STATUS: Record<string, { label: string; className: string }> = {
  nieuw: { label: "Nieuw", className: "bg-muted" },
  verwerken: { label: "Verwerken…", className: "bg-sky-100 text-sky-900" },
  te_beoordelen: { label: "Te beoordelen", className: "bg-amber-100 text-amber-900 border-amber-200" },
  verwerkt: { label: "Verwerkt", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  genegeerd: { label: "Genegeerd", className: "bg-muted text-muted-foreground" },
  fout: { label: "Fout", className: "bg-red-100 text-red-900 border-red-200" },
};

export function ActieStatusBadge({ status }: { status: string }) {
  const s = ACTIE_STATUS[status] ?? { label: status, className: "" };
  return (
    <Badge variant="outline" className={cn("font-medium", s.className)}>
      {s.label}
    </Badge>
  );
}

export function MailStatusBadge({ status }: { status: string }) {
  const s = MAIL_STATUS[status] ?? { label: status, className: "" };
  return (
    <Badge variant="outline" className={cn("font-medium", s.className)}>
      {s.label}
    </Badge>
  );
}
