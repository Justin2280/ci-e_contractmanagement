import Link from "next/link";
import { toeslagNaam } from "@/lib/inzetten/toeslag";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { InzetFaseBadge } from "@/components/app/status-badge";
import { Kenmerk, Kenmerken } from "@/components/app/kenmerken";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ContractStatus } from "@/components/app/contract-status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { getContract, listContracten, listKlanten } from "@/lib/queries/master";
import { db } from "@/lib/db";
import { fmtDateShort, fmtMoney, todayIso } from "@/lib/format";
import { aantal, CONTRACT_SOORT_LABELS, eindeTekst, INDEXATIE_LABELS, label } from "@/lib/labels";
import { ContractForm } from "./contract-form";
import { IndexatieForm } from "@/components/app/indexatie-form";
import { heeftEindbesluit, inzetFase } from "@/lib/inzetten/fase";
import { effectiveContract } from "@/lib/contracts/effective";
import { indexatieKwartaalBron, indexatieKwartaalVan } from "@/lib/indexatie/kwartaal";
import { geldigeMaandDag, indexatieMomentOngeldig } from "@/lib/rules/engine";

export default async function ContractPage({ params }: PageProps<"/contracten/[id]">) {
  const { id } = await params;
  const [c, klanten, alleContracten, projecten] = await Promise.all([
    getContract(id),
    listKlanten(),
    listContracten(),
    db.query.projecten.findMany({ with: { klant: true } }),
  ]);
  if (!c) notFound();

  // Inzetten op dit contract plus die op de onderliggende contracten (NOVK's, aanvullingen).
  const alleInzetten = [
    ...c.inzetten.map((i) => ({ ...i, contractNummer: c.nummer })),
    ...c.children.flatMap((k) => k.inzetten.map((i) => ({ ...i, contractNummer: k.nummer }))),
  ];

  const formData = {
    id: c.id,
    nummer: c.nummer,
    titel: c.titel,
    soort: c.soort,
    status: c.status,
    klantId: c.klantId,
    projectId: c.projectId,
    parentContractId: c.parentContractId,
    indexatieWijze: c.indexatieWijze,
    indexatieAanvraagMoment: c.indexatieAanvraagMoment,
    intermediair: c.intermediair,
    eindklant: c.eindklant,
    startdatum: c.startdatum,
    getekendOp: c.getekendOp,
    einddatumType: c.einddatumType,
    einddatum: c.einddatum,
    opzegtermijnDagen: c.opzegtermijnDagen,
    opzegtermijnToelichting: c.opzegtermijnToelichting,
    verlengingAfspraak: c.verlengingAfspraak,
    indexatie: c.indexatie,
    indexatieMoment: c.indexatieMoment,
    indexatieToelichting: c.indexatieToelichting,
    indexatieKwartaal: c.indexatieKwartaal,
    betalingstermijnDagen: c.betalingstermijnDagen,
    facturatieFrequentie: c.facturatieFrequentie,
    factuurEisen: c.factuurEisen,
    samenvatting: c.samenvatting,
    notities: c.notities,
  };

  // Oude data kan een onmogelijke maand-dag bevatten (bv. "31-12" in dag-maand-volgorde); de bewaking gebruikt dan 1 januari.
  const ongeldigeMomenten = [
    indexatieMomentOngeldig(c.indexatieMoment) ? `Indexatiemoment is ongeldig ("${c.indexatieMoment}"): kies dag en maand opnieuw. Tot dan rekent de bewaking met 1 januari.` : null,
    indexatieMomentOngeldig(c.indexatieAanvraagMoment) ? `Aanvraagmoment indexatie is ongeldig ("${c.indexatieAanvraagMoment}"): kies dag en maand opnieuw. Tot dan geldt de instelling.` : null,
  ].filter((x): x is string => Boolean(x));
  const eff = effectiveContract(c);
  const kwartaalBron = indexatieKwartaalBron(eff);

  return (
    <div className="space-y-6">
      <PageHeader
        title={c.nummer}
        description={[CONTRACT_SOORT_LABELS[c.soort], c.klant?.naam, c.project?.naam].filter(Boolean).join(" · ")}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ContractStatus contract={c} metEinddatum />
            {c.pdfBijlage ? (
              <a href={`/api/files/${c.pdfBijlage.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
                Open PDF
              </a>
            ) : null}
          </div>
        }
      />

      {/* De belangrijkste gegevens als strook onder de kop, zoals op de inzetpagina. */}
      <Kenmerken className="xl:grid-cols-[repeat(3,minmax(0,1fr))_auto_minmax(0,1fr)]">
        <Kenmerk label="Klant">
          {c.klant ? (
            <Link href={`/klanten/${c.klant.id}`} className="font-medium hover:underline">
              {c.klant.naam}
            </Link>
          ) : (
            "—"
          )}
        </Kenmerk>
        <Kenmerk label="Project">{c.project?.naam ?? "—"}</Kenmerk>
        <Kenmerk label="Looptijd">
          {c.startdatum || c.einddatum ? `${fmtDateShort(c.startdatum)} – ${eindeTekst(c.einddatumType, c.einddatum, fmtDateShort)}` : "—"}
        </Kenmerk>
        <Kenmerk label="Opzegtermijn">{eff.opzegtermijnDagen ? `${eff.opzegtermijnDagen} dagen` : "onbekend"}</Kenmerk>
        <Kenmerk label="Indexatie">
          {label(INDEXATIE_LABELS, eff.indexatie)}
          {c.parent ? <span className="block text-xs text-muted-foreground">via het bovenliggende contract waar niet zelf ingevuld</span> : null}
        </Kenmerk>
      </Kenmerken>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Contractgegevens</CardTitle>
          </CardHeader>
          <CardContent>
            {ongeldigeMomenten.map((m) => (
              <p key={m} className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
                {m}
              </p>
            ))}
            <ContractForm
              contract={formData}
              klanten={klanten.map((k) => ({ id: k.id, label: k.naam }))}
              projecten={projecten.map((p) => ({ id: p.id, label: `${p.klant?.naam ?? "?"} · ${p.naam}` }))}
              contracten={alleContracten.filter((x) => x.id !== c.id).map((x) => ({ id: x.id, label: x.nummer }))}
            />
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Herkomst</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {c.bronEmail ? (
                <div>
                  <Link href={`/inbox/${c.bronEmail.id}`} className="hover:underline">
                    {c.bronEmail.onderwerp ?? "(geen onderwerp)"}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {c.bronEmail.vanEmail} · {fmtDateShort(c.bronEmail.ontvangenOp)}
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground">Geen bron-e-mail (handmatig of Excel-import).</p>
              )}
              {c.nummerAlternatieven.length ? (
                <div>
                  <span className="text-muted-foreground">Ook bekend als: </span>
                  {c.nummerAlternatieven.map((n) => (
                    <span key={n} className="mr-2 font-mono text-xs">
                      {n}
                    </span>
                  ))}
                </div>
              ) : null}
              {c.parent ? (
                <div>
                  <span className="text-muted-foreground">Valt onder: </span>
                  <Link href={`/contracten/${c.parent.id}`} className="hover:underline">
                    {c.parent.nummer}
                  </Link>
                  <span className="text-xs text-muted-foreground"> (indexatie en opzegtermijn worden daarvan overgenomen als ze hier ontbreken)</span>
                </div>
              ) : c.parentContractnummerTekst ? (
                <div className="text-amber-800">
                  Valt onder <span className="font-mono">{c.parentContractnummerTekst}</span>, dat nog niet in het systeem staat. Zodra dat contract wordt ingelezen, wordt de
                  koppeling automatisch gelegd.
                </div>
              ) : null}
              {c.children.length ? (
                <div>
                  <div className="text-muted-foreground">Onderliggende contracten:</div>
                  <ul className="mt-1 space-y-1">
                    {c.children.map((k) => (
                      <li key={k.id}>
                        <Link href={`/contracten/${k.id}`} className="font-mono text-xs hover:underline">
                          {k.nummer}
                        </Link>{" "}
                        <span className="text-xs text-muted-foreground">
                          {label(CONTRACT_SOORT_LABELS, k.soort)} · {aantal(k.inzetten.length, "inzet", "inzetten")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Tarieven</CardTitle>
            </CardHeader>
            <CardContent>
              {c.tarieven.length === 0 ? <p className="text-sm text-muted-foreground">Geen contracttarieven vastgelegd.</p> : null}
              {c.tarieven.map((t) => (
                <div key={t.id} className="py-0.5 text-sm" data-testid="contracttarief">
                  <div className="flex justify-between gap-3">
                    <span>
                      {t.functie ?? "Tarief"} <span className="text-xs text-muted-foreground">vanaf {fmtDateShort(t.geldigVanaf)}</span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums">{fmtMoney(t.bedragInclToeslag ?? t.bedrag)}</span>
                  </div>
                  {/* Eén tarief: inclusief toeslag als het contract die noemt; het kale tarief staat er klein onder. */}
                  {t.bedragInclToeslag ? (
                    <p className="text-right text-xs text-muted-foreground">
                      incl. {toeslagNaam(t.toeslagToelichting)} · zonder {fmtMoney(t.bedrag)}
                    </p>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>
          {["jaarlijks_cbs", "jaarlijks_overleg"].includes(effectiveContract(c).indexatie) ? (
            <Card>
              <CardHeader>
                <CardTitle>Indexatie verwerken</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-2 text-xs text-muted-foreground">
                  {effectiveContract(c).indexatieWijze === "achteraf_correctie" ? "Indexatie achteraf: percentage toepassen op de lopende inzetten en een correctie-actie voor de facturatie aanmaken." : "Percentage toepassen op de lopende inzetten van dit contract en de onderliggende contracten."}
                </p>
                <p className="mb-2 text-xs text-muted-foreground">
                  CBS-kwartaal: {indexatieKwartaalVan(eff)}e
                  {kwartaalBron === "standaard" ? <span className="text-amber-700"> (standaard; de clausule noemt geen kwartaal, controleer dit)</span> : kwartaalBron === "clausule" ? " (uit de clausule)" : " (ingesteld)"}
                </p>
                <IndexatieForm
                  contractId={c.id}
                  inzetten={alleInzetten
                    // Zonder vastgelegd einde, net als bij het verwerken van de indexatie.
                    .filter((i) => !heeftEindbesluit(i.status))
                    .map((i) => ({ id: i.id, label: `${i.medewerker.naam} · ${i.contractNummer}`, tarief: i.tarief !== null ? Number(i.tarief) : null }))}
                  wijze={effectiveContract(c).indexatieWijze ?? "vooraf"}
                  defaultIngangsdatum={`${new Date().getFullYear()}-${geldigeMaandDag(eff.indexatieMoment, "01-01")}`}
                  kwartaal={indexatieKwartaalVan(effectiveContract(c))}
                  compact
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{c.children.length ? "Inzetten op dit contract en de onderliggende contracten" : "Inzetten op dit contract"}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Medewerker</TableHead>
                {c.children.length ? <TableHead>Contract</TableHead> : null}
                <TableHead>Project</TableHead>
                <TableHead className="text-right">Tarief</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>Einde</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alleInzetten.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link href={`/inzetten/${i.id}`} className="font-medium hover:underline">
                      {i.medewerker.naam}
                    </Link>
                  </TableCell>
                  {c.children.length ? <TableCell className="font-mono text-xs">{i.contractNummer}</TableCell> : null}
                  <TableCell>{i.project?.naam ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(i.tarief)}</TableCell>
                  <TableCell className="tabular-nums">{fmtDateShort(i.startdatum)}</TableCell>
                  <TableCell className="tabular-nums">{eindeTekst(i.einddatumType, i.einddatum, fmtDateShort)}</TableCell>
                  <TableCell>
                    <InzetFaseBadge fase={inzetFase(i, todayIso())} />
                  </TableCell>
                </TableRow>
              ))}
              {alleInzetten.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    Geen inzetten gekoppeld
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
