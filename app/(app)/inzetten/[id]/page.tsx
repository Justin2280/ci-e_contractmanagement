import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { ActieStatusBadge, ContractOntbreektLabel, InzetFaseBadge } from "@/components/app/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getInzet, tariefOverzicht } from "@/lib/queries/inzetten";
import { effectiveContract } from "@/lib/contracts/effective";
import { listKlanten, listProjecten, listUsers } from "@/lib/queries/master";
import { fmtDateShort } from "@/lib/format";
import { ACTIE_SOORT_LABELS, INDEXATIE_LABELS, label } from "@/lib/labels";
import { InzetForm } from "./inzet-form";
import { EindeBesluitForm } from "@/components/app/einde-besluit-form";
import { VerwijderKnop } from "./verwijder-knop";
import { TariefBlok } from "./tarief-blok";
import { TariefHistorie } from "./tarief-historie";
import { Looptijd } from "./looptijd";
import { tijdlijnVan } from "@/lib/inzetten/looptijd";
import { toeslagVanInzet } from "@/lib/inzetten/toeslag-db";
import { db } from "@/lib/db";
import { todayIso } from "@/lib/format";
import { contractOntbreekt, faseUitleg, heeftEindbesluit, inzetFase } from "@/lib/inzetten/fase";

export default async function InzetDetailPage({ params }: PageProps<"/inzetten/[id]">) {
  const { id } = await params;
  const today = todayIso();
  // Eerst het tarief: een inzet zonder historie krijgt daarbij zijn beginregel (verandert het tarief niet).
  const tarief = await tariefOverzicht(id, today);
  const [inzet, users, klanten, projecten, toeslag] = await Promise.all([getInzet(id), listUsers(), listKlanten(), listProjecten(), toeslagVanInzet(db, id)]);
  const voorwaarden = inzet?.contract ? effectiveContract(inzet.contract) : null;
  if (!inzet || !tarief) notFound();
  // A2: de status wordt uitgerekend uit de datums en een eventueel vastgelegd einde.
  const fase = inzetFase(inzet, today);
  // Tijdlijn van de looptijd: eerste periode, verlenging 1, verlenging 2, …
  const tijdlijn = tijdlijnVan(
    inzet.periodes.map((r) => ({ ...r, door: r.user?.naam ?? r.user?.email ?? null })),
    inzet,
    today,
  );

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

      {/* D10: medewerker, klant, contract en voorwaarden als één strook onder de kop. */}
      <dl className="-mt-2 grid gap-x-8 gap-y-3 rounded-lg border bg-card px-4 py-3 text-sm sm:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_auto_minmax(0,1fr)]" data-testid="kenmerken">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Medewerker</dt>
          <dd>
            <Link href={`/medewerkers/${inzet.medewerkerId}`} className="font-medium hover:underline">
              {inzet.medewerker.naam}
            </Link>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Klant</dt>
          <dd>
            {inzet.klant ? (
              <Link href={`/klanten/${inzet.klant.id}`} className="font-medium hover:underline">
                {inzet.klant.naam}
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Contract</dt>
          <dd>
            {inzet.contract ? (
              <>
                <Link href={`/contracten/${inzet.contract.id}`} className="font-medium hover:underline">
                  {inzet.contract.nummer}
                </Link>
                {inzet.contract.parent ? (
                  <span className="text-muted-foreground">
                    {" "}
                    onder{" "}
                    <Link href={`/contracten/${inzet.contract.parent.id}`} className="hover:underline">
                      {inzet.contract.parent.nummer}
                    </Link>
                  </span>
                ) : inzet.contract.parentContractnummerTekst ? (
                  <span className="text-muted-foreground"> onder {inzet.contract.parentContractnummerTekst} (nog niet ingelezen)</span>
                ) : null}
              </>
            ) : (
              (inzet.contractnummerTekst ?? "geen gekoppeld contract")
            )}
          </dd>
        </div>
        {inzet.contract ? (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Opzegtermijn</dt>
              <dd>{voorwaarden!.opzegtermijnDagen ? `${voorwaarden!.opzegtermijnDagen} dagen` : "onbekend"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Indexatie</dt>
              <dd>
                {label(INDEXATIE_LABELS, voorwaarden!.indexatie)}
                {inzet.contract.parent ? <span className="block text-xs text-muted-foreground">via het bovenliggende contract waar niet zelf ingevuld</span> : null}
              </dd>
            </div>
          </>
        ) : null}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Gegevens</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <TariefBlok inzetId={inzet.id} wie={`${inzet.medewerker.naam} bij ${inzet.klant?.naam ?? "?"}`} today={today} overzicht={tarief} toeslag={toeslag} />
            <div className="border-t" />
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
              <TariefHistorie inzetId={inzet.id} regels={tarief.regels} today={today} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Looptijd</CardTitle>
            </CardHeader>
            <CardContent>
              <Looptijd items={tijdlijn} sindsBijgehouden={inzet.periodes[0]?.soort !== "start"} />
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
