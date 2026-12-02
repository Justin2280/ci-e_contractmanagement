import { todayIso } from "@/lib/format";
import { kiesHuidigePeriode } from "@/lib/facturatie/scherm";
import { PageHeader } from "@/components/app/page-header";
import { allePeriodesKort, PeriodeWeergave } from "./periode-weergave";

export const metadata = { title: "Facturatie" };

/** Facturatie opent direct de periode van nu (F1); het overzicht van alle periodes staat op /facturatie/overzicht. */
export default async function FacturatiePage() {
  const periodes = await allePeriodesKort();
  const huidig = kiesHuidigePeriode(periodes, todayIso());
  if (!huidig) {
    return <PageHeader title="Facturatie" description="Nog geen periodes. Ze worden elke nacht automatisch aangemaakt." />;
  }
  return <PeriodeWeergave id={huidig.id} periodes={periodes} />;
}
