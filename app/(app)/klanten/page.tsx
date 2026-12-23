import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listKlanten } from "@/lib/queries/master";
import { KLANT_SOORT_LABELS } from "@/lib/labels";
import { NieuweKlantForm } from "./nieuwe-klant-form";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Klanten" };

export default async function KlantenPage({ searchParams }: PageProps<"/klanten">) {
  const nieuw = (await searchParams).nieuw === "1";
  const rows = await listKlanten();
  return (
    <div>
      <PageHeader
        title="Klanten"
        description="Klanten, contactpersonen en factuureisen."
        actions={
          nieuw ? null : (
            <Link href="/klanten?nieuw=1" className={buttonVariants()}>
              <Plus className="size-4" aria-hidden /> Nieuwe klant
            </Link>
          )
        }
      />
      {nieuw ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Nieuwe klant</CardTitle>
          </CardHeader>
          <CardContent>
            <NieuweKlantForm />
          </CardContent>
        </Card>
      ) : null}
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Klant</TableHead>
              <TableHead>Soort</TableHead>
              <TableHead>Lopende inzetten</TableHead>
              <TableHead>Contracten</TableHead>
              <TableHead>Contactpersonen</TableHead>
              <TableHead>Factuur-e-mail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((k) => (
              <TableRow key={k.id}>
                <TableCell className="min-w-40 font-medium whitespace-normal xl:min-w-60">
                  <Link href={`/klanten/${k.id}`} className="hover:underline">
                    {k.naam}
                  </Link>
                  {k.aliassen.length ? <div className="text-xs text-muted-foreground">{k.aliassen.join(", ")}</div> : null}
                </TableCell>
                <TableCell>{KLANT_SOORT_LABELS[k.soort]}</TableCell>
                <TableCell className="min-w-36 whitespace-normal">
                  {k.lopend.length}
                  <span className="ml-1 text-xs text-muted-foreground">
                    {Array.from(new Set(k.lopend.map((i) => i.medewerker.naam))).slice(0, 4).join(", ")}
                  </span>
                </TableCell>
                <TableCell>{k.contracten.length}</TableCell>
                <TableCell className="min-w-36 whitespace-normal">{k.contactpersonen.map((c) => c.naam).join(", ") || "—"}</TableCell>
                <TableCell className="min-w-52 whitespace-normal wrap-anywhere">{k.factuurEmail ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
