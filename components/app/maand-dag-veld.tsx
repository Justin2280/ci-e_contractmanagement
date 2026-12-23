import { Input } from "@/components/ui/input";

export const MAANDNAMEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/**
 * Jaarlijkse datum als een dagveld (1–31) en een maandkeuze; de server maakt er "MM-DD" van
 * (`maandDagUitInvoer`). Zo kan "1 juli" niet per ongeluk "7 januari" worden.
 * `naam` + "Dag" en `naam` + "Maand" zijn de veldnamen. Een ongeldige opgeslagen waarde wordt leeg getoond.
 */
export function MaandDagVeld({ naam, waarde, leegToegestaan, disabled }: { naam: string; waarde: string | null | undefined; leegToegestaan?: boolean; disabled?: boolean }) {
  const m = String(waarde ?? "").match(/^(\d{2})-(\d{2})$/);
  const maand = m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? String(Number(m[1])) : "";
  const dag = m && maand && Number(m[2]) >= 1 && Number(m[2]) <= 31 ? String(Number(m[2])) : "";
  return (
    <div className="flex gap-2">
      <Input name={`${naam}Dag`} type="number" min={1} max={31} className="w-20" defaultValue={dag} placeholder="dag" aria-label="Dag" disabled={disabled} />
      <select name={`${naam}Maand`} defaultValue={maand} className="h-8 rounded-lg border border-input bg-background px-2 text-sm" aria-label="Maand" disabled={disabled}>
        {leegToegestaan || !maand ? <option value="">{leegToegestaan ? "—" : "kies een maand"}</option> : null}
        {MAANDNAMEN.map((n, i) => (
          <option key={n} value={String(i + 1)}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}
