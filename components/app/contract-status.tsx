import { berekenContractStatus, type ContractStatusInvoer, type ContractStatusSoort } from "@/lib/contracts/status";
import { fmtDateShort } from "@/lib/format";
import { StatusLabel, type StatusToon } from "@/components/app/status-badge";
import { cn } from "@/lib/utils";

const TOON: Record<ContractStatusSoort, StatusToon> = { loopt: "goed", verlopen: "aandacht", concept: "nieuw", beeindigd: "rustig" };

/**
 * De contractstatus zoals de app hem uitrekent (zie `lib/contracts/status.ts`): Loopt, Verlopen op …, Concept of
 * Beëindigd. Overal hetzelfde gevulde label; een verlopen contract valt op door de kleur. Met `metEinddatum` staat bij
 * "Loopt" ook "t/m dd-mm-jjjj" (handig waar de looptijd er niet al naast staat).
 */
export function ContractStatus({ contract, metEinddatum = false, className }: { contract: ContractStatusInvoer; metEinddatum?: boolean; className?: string }) {
  const s = berekenContractStatus(contract);
  const tekst = metEinddatum && s.soort === "loopt" && s.einddatum ? `${s.tekst} t/m ${fmtDateShort(s.einddatum)}` : s.tekst;
  // Een lang label ("Verlopen op 13-12-2026") mag in een smalle kolom over twee regels.
  return (
    <StatusLabel toon={TOON[s.soort]} className={cn("h-auto min-h-5 max-w-full text-left whitespace-normal", className)}>
      {tekst}
    </StatusLabel>
  );
}
