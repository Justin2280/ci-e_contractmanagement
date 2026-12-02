import { notFound } from "next/navigation";
import { allePeriodesKort, PeriodeWeergave } from "../periode-weergave";

export default async function PeriodePage({ params }: PageProps<"/facturatie/[id]">) {
  const { id } = await params;
  const periodes = await allePeriodesKort();
  if (!periodes.some((p) => p.id === id)) notFound();
  return <PeriodeWeergave id={id} periodes={periodes} />;
}
