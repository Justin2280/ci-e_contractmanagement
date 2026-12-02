import { useActionState } from "react";
import { waardenUit } from "@/lib/formulier-meldingen";

type MetWaarden = { waarden?: Record<string, string> } | null;

/**
 * Ingevulde waarden terugzetten na een fout (B-104).
 *
 * React 19 zet een formulier met `action={...}` na afloop van de actie terug op de `defaultValue`s. Geeft de
 * server action bij een fout de ingevulde waarden terug (`state.waarden`), dan gebruiken we die als
 * `defaultValue`: het formulier "reset" dan naar wat de gebruiker had ingevuld in plaats van naar de opgeslagen
 * gegevens. Bij succes is er geen `waarden` en gelden de (vernieuwde) gegevens van de server.
 */
export function formulierWaarden(state: MetWaarden | undefined) {
  const w = state?.waarden;
  return {
    /** Tekst- of keuzeveld: de ingevulde waarde na een fout, anders de opgeslagen waarde. */
    tekst: (naam: string, opgeslagen: string | null | undefined): string => (w ? (w[naam] ?? "") : (opgeslagen ?? "")),
    /** Vinkje: aangevinkt na een fout als het was aangevinkt, anders de opgeslagen stand. */
    vinkje: (naam: string, opgeslagen: boolean): boolean => (w ? w[naam] === "on" : opgeslagen),
    /** Jaarlijkse datum (dag- en maandveld, zie MaandDagVeld) als "MM-DD". */
    maandDag: (naam: string, opgeslagen: string | null | undefined): string => {
      if (!w) return opgeslagen ?? "";
      const d = w[`${naam}Dag`] ?? "";
      const m = w[`${naam}Maand`] ?? "";
      return d && m ? `${m.padStart(2, "0")}-${d.padStart(2, "0")}` : "";
    },
    /** Is er een fout teruggekomen (dan staan de ingevulde waarden in het formulier)? */
    heeftFout: !!w,
  };
}

/**
 * `useActionState` met een volgnummer per afgeronde actie. Gebruik het nummer als `key` om de velden opnieuw op te
 * bouwen met de nieuwe `defaultValue`s (zoals de Next.js-gids "interactive apps" doet), in plaats van de
 * standaardwaarde van een bestaand veld te wijzigen; dat laatste geeft een waarschuwing van het invoercomponent.
 */
export function useFormulierActie<S extends MetWaarden & ({ ok: boolean } | null)>(actie: (vorige: S, formData: FormData) => Promise<S>) {
  const [st, formAction, pending] = useActionState<{ s: S; n: number }, FormData>(
    async (vorige, formData) => {
      const s = await actie(vorige.s, formData);
      // Geeft de server action bij een fout zelf geen waarden terug, neem dan wat er verstuurd is.
      const metWaarden = s && !s.ok && !s.waarden ? ({ ...s, waarden: waardenUit(formData) } as S) : s;
      return { s: metWaarden, n: vorige.n + 1 };
    },
    { s: null as S, n: 0 },
  );
  return [st.s, formAction, pending, st.n] as const;
}
