import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { contractOntbreekt, FASE_LABELS, faseDetail, inzetFase, type FaseGegevens, type InzetFase } from "@/lib/inzetten/fase";

/**
 * Kleur per uitgerekende fase (A2); "Einde verstreken" vraagt om aandacht en valt op. Gevulde labels: witte tekst op
 * een donkere tint (contrast minstens 4,5 op 1).
 */
const INZET_FASE_KLASSE: Record<InzetFase, string> = {
  loopt: "border-transparent bg-emerald-700 text-white",
  gepland: "border-transparent bg-sky-700 text-white",
  einde_verstreken: "border-transparent bg-red-700 text-white",
  beeindigd: "border-transparent bg-zinc-500 text-white",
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
    <Badge variant="outline" className="border-dashed border-violet-400 bg-card font-normal text-violet-900">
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
  open: { label: "Open", className: "border-transparent bg-amber-400 text-amber-950" },
  conceptmail_klaar: { label: "Concept klaar", className: "border-transparent bg-sky-700 text-white" },
  verstuurd: { label: "Verstuurd", className: "border-transparent bg-violet-700 text-white" },
  afgerond: { label: "Afgerond", className: "border-transparent bg-emerald-700 text-white" },
  genegeerd: { label: "Genegeerd", className: "border-transparent bg-zinc-500 text-white" },
};

const MAIL_STATUS: Record<string, { label: string; className: string }> = {
  nieuw: { label: "Nieuw", className: "border-transparent bg-zinc-700 text-white" },
  verwerken: { label: "Verwerken…", className: "border-transparent bg-sky-700 text-white" },
  te_beoordelen: { label: "Te beoordelen", className: "border-transparent bg-amber-400 text-amber-950" },
  verwerkt: { label: "Verwerkt", className: "border-transparent bg-emerald-700 text-white" },
  genegeerd: { label: "Genegeerd", className: "border-transparent bg-zinc-500 text-white" },
  fout: { label: "Fout", className: "border-transparent bg-red-700 text-white" },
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
