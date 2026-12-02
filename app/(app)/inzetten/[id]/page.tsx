import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ActieStatusBadge, ContractOntbreektLabel, InzetFaseBadge } from "@/components/app/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getInzet } from "@/lib/queries/inzetten";
import { effectiveContract } from "@/lib/contracts/effective";
import { listKlanten, listProjecten, listUsers } from "@/lib/queries/master";
import { fmtDateShort, fmtMoney } from "@/lib/format";
import { ACTIE_SOORT_LABELS, INDEXATIE_LABELS, TARIEF_REDEN_LABELS, label } from "@/lib/labels";
import { InzetForm } from "./inzet-form";
import { EindeBesluitForm } from "@/components/app/einde-besluit-form";
import { VerwijderKnop } from "./verwijder-knop";
import { todayIso } from "@/lib/format";
import { contractOntbreekt, faseUitleg, heeftEindbesluit, inzetFase } from "@/lib/inzetten/fase";

export default async function InzetDetailPage({ params }: PageProps<"/inzetten/[id]">) {
  const { id } = await params;
  const [inzet, users, klanten, projecten] = await Promise.all([getInzet(id), listUsers(), listKlanten(), listProjecten()]);
  const voorwaarden = inzet?.contract ? effectiveContract(inzet.contract) : null;
  if (!inzet) notFound();
  const today = todayIso();
  // A2: de status wordt uitgerekend uit de datums en een eventueel vastgelegd einde.
  const fase = inzetFase(inzet, today);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${inzet.medewerker.naam} · ${inzet.klant?.naam ?? "—"}`}
        description={[
          inzet.project?.naam,
          // Bij Gepland staat de startdatum al in de uitleg onder de kop.
          inzet.startdatumVoorlopig && inzet.startdatum && fase !== "gepland" ?`start ${fmtDateShort(inzet.startdatum)} (nog niet definitief)` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex flex-wrap items-center gap-1">
            <InzetFaseBadge fase={fase} />
            {contractOntbreekt(inzet, today) ? <ContractOntbreektLabel /> : null}
          </div>
        }
      />

      <p className={fase === "einde_verstreken" ? "-mt-4 text-sm text-red-800" : "-mt-4 text-sm text-muted-foreground"} data-testid="fase-uitleg">
        {faseUitleg(inzet, today)}
      </p>

      {/* D10: medewerker, klant en contract als één regel onder de kop in plaats van een aparte kaart "Koppelingen". */}
      <p className="-mt-4 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>
          Medewerker:{" "}
          <Link href={`/medewerkers/${inzet.medewerkerId}`} className="text-foreground hover:underline">
            {inzet.medewerker.naam}
          </Link>
        </span>
        <span>
          Klant:{" "}
          {inzet.klant ? (
            <Link href={`/klanten/${inzet.klant.id}`} className="text-foreground hover:underline">
              {inzet.klant.naam}
            </Link>
          ) : (
            "—"
          )}
        </span>
        <span>
          Contract:{" "}
          {inzet.contract ? (
            <>
              <Link href={`/contracten/${inzet.contract.id}`} className="text-foreground hover:underline">
                {inzet.contract.nummer}
              </Link>
              {inzet.contract.parent ? (
                <>
                  {" "}
                  onder{" "}
                  <Link href={`/contracten/${inzet.contract.parent.id}`} className="hover:underline">
                    {inzet.contract.parent.nummer}
                  </Link>
                </>
              ) : inzet.contract.parentContractnummerTekst ? (
                <> onder {inzet.contract.parentContractnummerTekst} (nog niet ingelezen)</>
              ) : null}
            </>
          ) : (
            (inzet.contractnummerTekst ?? "geen gekoppeld contract")
          )}
        </span>
        {inzet.contract ? (
          <span>
            Opzegtermijn: {voorwaarden!.opzegtermijnDagen ? `${voorwaarden!.opzegtermijnDagen} dagen` : "onbekend"} · Indexatie: {label(INDEXATIE_LABELS, voorwaarden!.indexatie)}
            {inzet.contract.parent ? " (via het bovenliggende contract waar niet zelf ingevuld)" : ""}
          </span>
        ) : null}
      </p>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Gegevens</CardTitle>
          </CardHeader>
          <CardContent>
            <InzetForm
              inzet={inzet}
              users={users.map((u) => ({ id: u.id, label: u.naam ?? u.email }))}
              contactpersonen={(inzet.klant?.contactpersonen ?? []).map((c) => ({
                id: c.id,
                label: c.email ? `${c.naam} (${c.email})` : c.naam,
              }))}
              klanten={klanten.map((k) => ({ id: k.id, label: k.naam }))}
              projecten={projecten.map((p) => ({ id: p.id, label: p.naam, klantId: p.klantId }))}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Tariefhistorie</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vanaf</TableHead>
                    <TableHead className="text-right">Tarief</TableHead>
                    <TableHead>Reden</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inzet.tarieven.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="tabular-nums">{fmtDateShort(t.geldigVanaf)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtMoney(t.bedrag)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{label(TARIEF_REDEN_LABELS, t.reden)}</TableCell>
                    </TableRow>
                  ))}
                  {inzet.tarieven.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground">
                        Nog geen historie
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {!heeftEindbesluit(inzet.status) ? (
            <Card className={fase === "einde_verstreken" ? "border-amber-300" : undefined}>
              <CardHeader>
                <CardTitle>Einde of verlenging vastleggen</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {fase === "einde_verstreken" ? (
                  <p className="text-amber-800">De einddatum {fmtDateShort(inzet.einddatum)} is verstreken terwijl de inzet nog loopt.</p>
                ) : null}
                <EindeBesluitForm inzetId={inzet.id} einddatum={inzet.einddatumType === "vast" ? inzet.einddatum : null} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Acties</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {inzet.acties.length === 0 ? <p className="text-muted-foreground">Geen acties.</p> : null}
              {inzet.acties.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2">
                  <Link href={`/acties?focus=${a.id}`} className="hover:underline">
                    {ACTIE_SOORT_LABELS[a.soort] ?? a.soort}
                    <span className="ml-2 text-xs text-muted-foreground">{fmtDateShort(a.vervaldatum)}</span>
                  </Link>
                  <ActieStatusBadge status={a.status} />
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Verwijderen</CardTitle>
            </CardHeader>
            <CardContent>
              <VerwijderKnop inzetId={inzet.id} projectNaam={inzet.project?.naam ?? null} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
