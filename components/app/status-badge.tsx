import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ENQUETE_STATUS_LABELS } from "@/lib/labels";
import { contractOntbreekt, FASE_LABELS, faseDetail, inzetFase, type FaseGegevens, type InzetFase } from "@/lib/inzetten/fase";

/** Kleuren van de gevulde statuslabels: witte tekst op een donkere tint, donkere tekst op geel (contrast minstens 4,5 op 1). */
const TOON = {
  goed: "border-transparent bg-emerald-700 text-white",
  bezig: "border-transparent bg-sky-700 text-white",
  verstuurd: "border-transparent bg-violet-700 text-white",
  aandacht: "border-transparent bg-amber-400 text-amber-950",
  fout: "border-transparent bg-red-700 text-white",
  nieuw: "border-transparent bg-zinc-700 text-white",
  rustig: "border-transparent bg-zinc-500 text-white",
} as const;
export type StatusToon = keyof typeof TOON;

/** Gevuld statuslabel; de vaste labels hieronder (inzet, actie, mail, uitnodiging) gebruiken hetzelfde. */
export function StatusLabel({ toon, className, children }: { toon?: StatusToon; className?: string; children: ReactNode }) {
  return (
    <Badge variant="outline" className={cn("font-medium", toon && TOON[toon], className)}>
      {children}
    </Badge>
  );
}

/** Kleur per uitgerekende fase (A2); "Einde verstreken" vraagt om aandacht en valt op. */
const INZET_FASE_TOON: Record<InzetFase, StatusToon> = { loopt: "goed", gepland: "bezig", einde_verstreken: "fout", beeindigd: "rustig" };

export function InzetFaseBadge({ fase }: { fase: InzetFase }) {
  return <StatusLabel toon={INZET_FASE_TOON[fase]}>{FASE_LABELS[fase]}</StatusLabel>;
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

const ACTIE_STATUS: Record<string, { label: string; toon: StatusToon }> = {
  open: { label: "Open", toon: "aandacht" },
  conceptmail_klaar: { label: "Concept klaar", toon: "bezig" },
  verstuurd: { label: "Verstuurd", toon: "verstuurd" },
  afgerond: { label: "Afgerond", toon: "goed" },
  genegeerd: { label: "Genegeerd", toon: "rustig" },
};

const MAIL_STATUS: Record<string, { label: string; toon: StatusToon }> = {
  nieuw: { label: "Nieuw", toon: "nieuw" },
  verwerken: { label: "Verwerken…", toon: "bezig" },
  te_beoordelen: { label: "Te beoordelen", toon: "aandacht" },
  verwerkt: { label: "Verwerkt", toon: "goed" },
  genegeerd: { label: "Genegeerd", toon: "rustig" },
  fout: { label: "Fout", toon: "fout" },
};

/** Uitnodiging voor klanttevredenheid; de teksten staan in ENQUETE_STATUS_LABELS. */
const ENQUETE_TOON: Record<string, StatusToon> = {
  klaar: "aandacht",
  verstuurd: "verstuurd",
  ingevuld: "goed",
  andere_persoon: "fout",
  geen_reactie: "rustig",
  overgeslagen: "rustig",
};

export function ActieStatusBadge({ status }: { status: string }) {
  const s = ACTIE_STATUS[status];
  return <StatusLabel toon={s?.toon}>{s?.label ?? status}</StatusLabel>;
}

export function MailStatusBadge({ status }: { status: string }) {
  const s = MAIL_STATUS[status];
  return <StatusLabel toon={s?.toon}>{s?.label ?? status}</StatusLabel>;
}

export function EnqueteStatusBadge({ status }: { status: string }) {
  return <StatusLabel toon={ENQUETE_TOON[status]}>{ENQUETE_STATUS_LABELS[status] ?? status}</StatusLabel>;
}
