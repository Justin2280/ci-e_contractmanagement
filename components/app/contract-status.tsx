import { berekenContractStatus, type ContractStatusInvoer } from "@/lib/contracts/status";
import { fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";

const KLEUR = {
  loopt: "text-foreground",
  verlopen: "font-medium text-amber-800 dark:text-amber-400",
  concept: "text-muted-foreground",
  beeindigd: "text-muted-foreground",
} as const;

/**
 * De contractstatus zoals de app hem uitrekent (zie `lib/contracts/status.ts`): Loopt, Verlopen op …, Concept of
 * Beëindigd. Overal dezelfde weergave; een verlopen contract valt op door de kleur. Met `metEinddatum` staat bij
 * "Loopt" ook "t/m dd-mm-jjjj" (handig waar de looptijd er niet al naast staat).
 */
export function ContractStatus({ contract, metEinddatum = false, className }: { contract: ContractStatusInvoer; metEinddatum?: boolean; className?: string }) {
  const s = berekenContractStatus(contract);
  const tekst = metEinddatum && s.soort === "loopt" && s.einddatum ? `${s.tekst} t/m ${fmtDateShort(s.einddatum)}` : s.tekst;
  return <span className={cn("text-sm", KLEUR[s.soort], className)}>{tekst}</span>;
}
