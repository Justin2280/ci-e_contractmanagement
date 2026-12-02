import { redirect } from "next/navigation";
import { medewerkersDoorverwijzing } from "@/lib/queries/inzetten";

/**
 * De lijst Medewerkers is opgegaan in Inzetten, weergave "Per medewerker" (A3). Oude links en bladwijzers komen
 * daar uit, met behoud van de zoekterm. De pagina van één medewerker (`/medewerkers/[id]`) blijft bestaan.
 */
export default async function MedewerkersPage({ searchParams }: PageProps<"/medewerkers">) {
  redirect(medewerkersDoorverwijzing(await searchParams));
}
