import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { InzetFaseCel } from "@/components/app/status-badge";
import { ContractStatus } from "@/components/app/contract-status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getKlant } from "@/lib/queries/master";
import { fmtDateShort, fmtGetal, fmtMoney, todayIso } from "@/lib/format";
import { aantal, CONTRACT_SOORT_LABELS, eindeTekst, INDEXATIE_LABELS, label } from "@/lib/labels";
import { ContactRij, ContactToevoegen, KlantForm } from "./klant-form";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { enqueteReacties } from "@/lib/db/schema";

export default async function KlantPage({ params }: PageProps<"/klanten/[id]">) {
  const { id } = await params;
  const k = await getKlant(id);
  if (!k) notFound();
  const today = todayIso();
  const reacties = await db.query.enqueteReacties.findMany({
    where: eq(enqueteReacties.klantId, k.id),
    with: { medewerker: true },
    orderBy: [desc(enqueteReacties.ingediendOp)],
  });

  return (
    <div className="space-y-6">
      <PageHeader title={k.naam} description={`${aantal(k.inzetten.length, "inzet", "inzetten")} · ${aantal(k.contracten.length, "contract", "contracten")}`} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Gegevens</CardTitle>
          </CardHeader>
          <CardContent>
            <KlantForm klant={k} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Contactpersonen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {k.contactpersonen.length === 0 ? <p className="text-sm text-muted-foreground">Nog geen contactpersonen.</p> : null}
            {[...k.contactpersonen]
              .sort((a, b) => a.naam.localeCompare(b.naam))
              .map((c) => (
              <ContactRij
                key={c.id}
                klantId={k.id}
                contact={c}
                inzetten={Array.from(new Set(k.inzetten.filter((i) => i.contactpersoonId === c.id || i.enqueteContactpersoonId === c.id).map((i) => i.medewerker.naam)))}
                huidigeJaarlijks={k.contactpersonen.filter((x) => x.enqueteJaarlijks && x.id !== c.id).map((x) => x.naam).join(" en ") || null}
              />
            ))}
            <ContactToevoegen klantId={k.id} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Inzetten</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Medewerker</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Contract</TableHead>
                <TableHead className="text-right">Tarief</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>Einde</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {k.inzetten.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link href={`/inzetten/${i.id}`} className="font-medium hover:underline">
                      {i.medewerker.naam}
                    </Link>
                  </TableCell>
                  <TableCell>{i.project?.naam ?? "—"}</TableCell>
                  <TableCell className="font-mono text-xs">{i.contract?.nummer ?? i.contractnummerTekst ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(i.tarief)}</TableCell>
                  <TableCell className="tabular-nums">{fmtDateShort(i.startdatum)}</TableCell>
                  <TableCell className="tabular-nums">{eindeTekst(i.einddatumType, i.einddatum, fmtDateShort)}</TableCell>
                  <TableCell>
                    <InzetFaseCel inzet={i} today={today} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {reacties.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Klanttevredenheid</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ingevuld</TableHead>
                  <TableHead>Over</TableHead>
                  <TableHead>Door</TableHead>
                  <TableHead className="text-right">Gem. (1–5)</TableHead>
                  <TableHead className="text-right">Aanbeveling</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reacties.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums">
                      <Link href={`/tevredenheid/${r.id}`} className="hover:underline">
                        {fmtDateShort(r.ingediendOp)}
                      </Link>
                    </TableCell>
                    <TableCell>{r.soort === "jaarlijks" ? "CI-Engineers (jaarlijks)" : (r.medewerker?.naam ?? r.medewerkerTekst ?? "?")}</TableCell>
                    <TableCell>{[r.naam, r.functie].filter(Boolean).join(", ") || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtGetal(r.gemiddelde, 1)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.nps === null || r.nps === undefined ? "—" : `${r.nps}/10`}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Contracten</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nummer</TableHead>
                <TableHead>Soort</TableHead>
                <TableHead>Looptijd</TableHead>
                <TableHead>Indexatie</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {k.contracten.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/contracten/${c.id}`} className="hover:underline">
                      {c.nummer}
                    </Link>
                  </TableCell>
                  <TableCell>{label(CONTRACT_SOORT_LABELS, c.soort)}</TableCell>
                  <TableCell className="tabular-nums">
                    {fmtDateShort(c.startdatum)} – {eindeTekst(c.einddatumType, c.einddatum, fmtDateShort)}
                  </TableCell>
                  <TableCell>{label(INDEXATIE_LABELS, c.indexatie)}</TableCell>
                  <TableCell><ContractStatus contract={c} /></TableCell>
                </TableRow>
              ))}
              {k.contracten.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">
                    Geen contracten
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
