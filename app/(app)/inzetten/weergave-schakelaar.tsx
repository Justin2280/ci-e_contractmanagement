import { TekstTabs } from "@/components/app/tekst-tabs";
import type { Weergave } from "@/lib/queries/inzetten";

/** Weergaven van Inzetten als tabs onder de titel (A3): dezelfde gegevens per inzet of per medewerker. */
export function WeergaveSchakelaar({ huidig, perInzet, perMedewerker }: { huidig: Weergave; perInzet: string; perMedewerker: string }) {
  return (
    <TekstTabs
      label="Weergave"
      tabs={[
        { href: perInzet, label: "Per inzet", actief: huidig === "inzet" },
        { href: perMedewerker, label: "Per medewerker", actief: huidig === "medewerker" },
      ]}
    />
  );
}
