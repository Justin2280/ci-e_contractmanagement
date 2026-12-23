import Link from "next/link";
import { asc, desc, inArray } from "drizzle-orm";
import { PageHeader } from "@/components/app/page-header";
import { SectieKop } from "@/components/app/sectie-kop";
import { ActieStatusBadge } from "@/components/app/status-badge";
import { TekstTabs } from "@/components/app/tekst-tabs";
import { Uitklapblok } from "@/components/app/uitklapblok";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { db } from "@/lib/db";
import { acties } from "@/lib/db/schema";
import { listUsers } from "@/lib/queries/master";
import { fmtDateShort, todayIso } from "@/lib/format";
import { toelichtingVoorWeergave } from "@/lib/rules/tekst";
import { ACTIE_SOORT_LABELS } from "@/lib/labels";
import { NieuweActieForm, RunRulesButton, StatusKnop, Toewijzen } from "./forms";
import { Bewaking } from "./bewaking";
import { cn } from "@/lib/utils";
import { EindeBesluitForm } from "@/components/app/einde-besluit-form";
import { IndexatieForm, type IndexatieInzetOptie } from "@/components/app/indexatie-form";
import { lopendeInzettenVanContract } from "@/lib/indexatie/verwerk";
import { cbsIndexcijfer, cbsPercentage } from "@/lib/indexatie/cbs";
import { effectiveContract } from "@/lib/contracts/effective";
import { indexatieKwartaalVan, indexatieReferentie } from "@/lib/indexatie/kwartaal";
import { GROEP_LABELS, GROEP_TOELICHTING, kaartenPerOnderwerp, splitsActies, type ActieGroep, type ActieKaart } from "@/lib/acties/groepen";
import { tevredenheidOnderwerp, tevredenheidOntvanger } from "@/lib/acties/weergave";
import { indexatieMonitor } from "@/lib/indexatie/monitor";

export const metadata = { title: "Acties" };

const OPEN = ["open", "conceptmail_klaar", "verstuurd"];
const MAIL_SOORTEN = [
  "verlenging_uitvragen",
  "indexatie_aanvragen",
  "indexatie_voorstellen",
  "indexatie_verwerken",
  "contract_opvragen",
  "overeenkomst_opvragen",
  "einddatum_controleren",
  "einde_beoordelen",
  "tevredenheid_medewerker",
  "tevredenheid_jaarlijks",
];

/** Een kaart met regels: de regels lopen tot de rand, met een dunne lijn ertussen. */
const KAART = "gap-0 rounded-lg py-0";
/** Eén regel in zo'n kaart; de scrollmarge houdt hem (met de kaartkop erboven) onder de vaste kop vandaan. */
const REGEL = "scroll-mt-48 px-4 py-3 sm:scroll-mt-36";
const LEEG = "rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground";
/** Link als knopje; cn() laat de rand van de variant winnen van de doorzichtige basisrand. */
const KNOP = buttonVariants({ variant: "outline", size: "sm" });

/** Eerste zin van een toelichting; de rest (vaak rekenwerk) staat achter "Meer". */
function eersteZin(tekst: string): [string, string | null] {
  const m = tekst.match(/^([^]+?[.!?])\s+([^]+)$/);
  return m ? [m[1], m[2]] : [tekst, null];
}

export default async function ActiesPage({ searchParams }: PageProps<"/acties">) {
  const sp = await searchParams;
  const view = typeof sp.view === "string" ? sp.view : "open";
  const focus = typeof sp.focus === "string" ? sp.focus : null;
  const today = todayIso();
  const [rows, users] = await Promise.all([
    db.query.acties.findMany({
      where: view === "open" ? inArray(acties.status, ["open", "conceptmail_klaar", "verstuurd"]) : undefined,
      with: {
        inzet: { with: { medewerker: true, klant: true, project: true, contactpersoon: true } },
        contract: { with: { parent: true, klant: true } },
        klant: true,
        toegewezen: true,
        emailsUit: true,
        enquetes: true,
      },
      orderBy: view === "open" ? [asc(acties.vervaldatum)] : [desc(acties.updatedAt)],
      limit: 300,
    }),
    listUsers(),
  ]);
  type Rij = (typeof rows)[number];

  // Voor indexatie-acties: de lopende inzetten van het contract (en zijn NOVK's) om de indexatie op te verwerken.
  const cbsCijfer = rows.some((a) => a.soort === "indexatie_voorstellen") ? await cbsIndexcijfer(Number(today.slice(0, 4)), 2, { today }) : null;
  const monitor = view === "open" ? await indexatieMonitor(today) : [];
  // Standaardpercentage in het indexatieformulier: het cijfer van het eigen contractkwartaal.
  const percentagePerContract = new Map<string, number | null>();
  for (const a of rows) {
    if (a.soort !== "indexatie_aanvragen" || !a.contract || percentagePerContract.has(a.contract.id)) continue;
    const ref = indexatieReferentie(effectiveContract(a.contract), today);
    percentagePerContract.set(a.contract.id, cbsPercentage(await cbsIndexcijfer(ref.jaar, ref.kwartaal, { today })));
  }
  const indexatieInzetten = new Map<string, IndexatieInzetOptie[]>();
  for (const a of rows) {
    if (!["indexatie_aanvragen", "indexatie_voorstellen"].includes(a.soort) || !a.contract || !OPEN.includes(a.status) || indexatieInzetten.has(a.contract.id)) continue;
    const list = await lopendeInzettenVanContract(a.contract.id);
    indexatieInzetten.set(
      a.contract.id,
      list.map((i) => ({ id: i.id, label: `${i.medewerker.naam} · ${i.project?.naam ?? i.klant?.naam ?? "-"} · ${i.contract?.nummer ?? "-"}`, tarief: i.tarief !== null ? Number(i.tarief) : null })),
    );
  }

  // Klanttevredenheid staat in een eigen blok onder de gewone acties (besluit Justin, 2 december).
  const { gewoon, tevredenheid } = splitsActies(rows);
  const { kaarten, kwartaalcontrole, kwartaalGroep } = kaartenPerOnderwerp(gewoon, today);
  const openTevredenheid = tevredenheid.filter((a) => ["open", "conceptmail_klaar"].includes(a.status)).sort((x, y) => (x.vervaldatum ?? "9999").localeCompare(y.vervaldatum ?? "9999"));
  const userOpties = users.map((u) => ({ id: u.id, label: u.naam ?? u.email }));
  // Het indexatieformulier staat hooguit één keer per contract op de pagina.
  const indexatieGetoond = new Set<string>();

  const isLaat = (a: Rij) => Boolean(a.vervaldatum && a.vervaldatum < today && ["open", "conceptmail_klaar"].includes(a.status));
  const opvolgenNodig = (a: Rij) => Boolean(a.status === "verstuurd" && a.opvolgenOp && a.opvolgenOp <= today);

  /** Eén regel binnen een kaart: soort, datum, status en de eigen knoppen. */
  const regel = (a: Rij, opties: { metTitel?: boolean; kop?: string } = {}) => {
    const late = isLaat(a);
    const opvolgen = opvolgenNodig(a);
    const canMail = MAIL_SOORTEN.includes(a.soort) && Boolean(a.inzet || a.contract || a.klant);
    const naam = a.soort === "handmatig" || opties.metTitel ? a.titel : (ACTIE_SOORT_LABELS[a.soort] ?? a.soort);
    const toelichting = toelichtingVoorWeergave(a.omschrijving, today);
    const [zin, rest] = toelichting ? eersteZin(toelichting) : [null, null];
    const dicht = a.status === "afgerond" || a.status === "genegeerd";
    return (
      <li key={a.id} id={a.id} className={cn(REGEL, focus === a.id && "bg-brand-soft")}>
        {opties.kop ? <div className="mb-0.5 text-xs text-muted-foreground">{opties.kop}</div> : null}
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-56 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span className="font-medium">{naam}</span>
              {a.status !== "open" ? <ActieStatusBadge status={a.status} /> : null}
              <span className="text-xs text-muted-foreground">{a.vervaldatum ? `uiterlijk ${fmtDateShort(a.vervaldatum)}` : "geen datum"}</span>
              {late ? <span className="text-xs font-medium whitespace-nowrap text-red-700">over tijd</span> : null}
              {opvolgen ? (
                <span className="text-xs font-medium text-amber-700">
                  geen reactie sinds {fmtDateShort(a.opvolgenOp)}
                  {a.herinneringen ? ` · ${a.herinneringen}× herinnerd` : ""}
                </span>
              ) : null}
            </div>
            {zin ? (
              rest ? (
                <details className="max-w-4xl text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    {zin} <span className="underline underline-offset-2">Meer</span>
                  </summary>
                  <p className="mt-1">{rest}</p>
                </details>
              ) : (
                <p className="max-w-4xl text-xs text-muted-foreground">{zin}</p>
              )
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {canMail && !dicht ? (
              <Link href={`/acties/${a.id}/mail`} className={KNOP}>
                {a.emailsUit.length ? "Concept openen" : "Concept maken"}
              </Link>
            ) : null}
            {opvolgen && canMail ? (
              <Link href={`/acties/${a.id}/mail?doel=herinnering`} className={KNOP}>
                Herinnering maken
              </Link>
            ) : null}
            {dicht ? (
              <StatusKnop id={a.id} status="open" vorige={a.status} label="Heropenen" ariaLabel={`Heropenen: ${a.titel}`} />
            ) : (
              <>
                <StatusKnop id={a.id} status="afgerond" vorige={a.status} label="Afgerond" ariaLabel={`Afgerond: ${a.titel}`} />
                {a.status !== "verstuurd" ? <StatusKnop id={a.id} status="genegeerd" vorige={a.status} label="Negeren" ariaLabel={`Negeren: ${a.titel}`} /> : null}
              </>
            )}
          </div>
        </div>
      </li>
    );
  };

  /** Regel in de weergave "Alle": met een kopje over wie of wat de actie gaat. */
  const regelMetKop = (a: Rij) =>
    regel(a, {
      metTitel: !a.inzet && !a.contract && !a.klant,
      kop: a.inzet ? `${a.inzet.medewerker.naam} · ${a.inzet.klant?.naam ?? "?"}` : a.contract ? `Contract ${a.contract.nummer}` : (a.klant?.naam ?? undefined),
    });

  /** Kop van een kaart: over wie of wat de acties gaan. */
  const kaartKop = (a: Rij) => {
    if (a.inzet) {
      return (
        <>
          <Link href={`/inzetten/${a.inzet.id}`} className="text-base font-semibold hover:underline">
            {a.inzet.medewerker.naam} · {a.inzet.klant?.naam ?? "?"}
            {a.inzet.project ? ` · ${a.inzet.project.naam}` : ""}
          </Link>
          <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {a.contract ? (
              <Link href={`/contracten/${a.contract.id}`} className="hover:underline">
                Contract {a.contract.nummer}
              </Link>
            ) : null}
            {a.inzet.contactpersoon ? <span>Contact: {a.inzet.contactpersoon.naam}</span> : null}
          </div>
        </>
      );
    }
    if (a.contract) {
      return (
        <Link href={`/contracten/${a.contract.id}`} className="text-base font-semibold hover:underline">
          Contract {a.contract.nummer}
          {a.contract.klant ? ` · ${a.contract.klant.naam}` : ""}
        </Link>
      );
    }
    if (a.klant) {
      return (
        <Link href={`/klanten/${a.klant.id}`} className="text-base font-semibold hover:underline">
          {a.klant.naam}
        </Link>
      );
    }
    return <span className="text-base font-semibold">{a.titel}</span>;
  };

  const kaart = (k: ActieKaart<Rij>) => {
    const eerste = k.acties[0];
    const los = k.sleutel.startsWith("actie:");
    const laat = k.acties.some(isLaat);
    const toegewezen = new Set(k.acties.map((a) => a.toegewezenUserId ?? ""));
    const inzet = k.acties.find((a) => a.inzet)?.inzet ?? null;
    // Einde of verlenging vastleggen: één keer per inzet, ingeklapt.
    const eindeActie = inzet
      ? (k.acties.find((a) => a.soort === "einde_beoordelen") ??
        k.acties.find((a) => a.soort === "verlenging_uitvragen" && inzet.einddatumType === "vast" && inzet.einddatum && inzet.einddatum < today))
      : undefined;
    // Indexatie verwerken: één keer per contract op de hele pagina.
    const indexatieActie = k.acties.find((a) => ["indexatie_aanvragen", "indexatie_voorstellen"].includes(a.soort) && a.contract && !indexatieGetoond.has(a.contract.id));
    if (indexatieActie?.contract) indexatieGetoond.add(indexatieActie.contract.id);
    const indexatieContract = indexatieActie?.contract ? effectiveContract(indexatieActie.contract) : null;
    const indexatieJaar = indexatieActie?.dedupeKey?.match(/:(\d{4})$/)?.[1] ?? today.slice(0, 4);
    return (
      <Card key={k.sleutel} className={cn(KAART, laat && "ring-red-300")}>
        <CardHeader className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-none border-b py-3 [.border-b]:pb-3", laat && "border-red-200 bg-red-50/60")}>
          <div className="min-w-56 flex-1 space-y-0.5">{los ? <span className="text-muted-foreground">Losse actie</span> : kaartKop(eerste)}</div>
          <Toewijzen ids={k.acties.map((a) => a.id)} userId={toegewezen.size === 1 ? eerste.toegewezenUserId : "verschillend"} users={userOpties} />
        </CardHeader>
        <CardContent className="px-0">
          <ul className="divide-y">{k.acties.map((a) => regel(a, { metTitel: los }))}</ul>
          {/* Vastleggen en verwerken: dicht zijn het twee knoppen naast elkaar, open nemen ze de volle breedte. */}
          {(inzet && eindeActie) || (indexatieActie?.contract && indexatieContract) ? (
            <div className="flex flex-wrap items-start gap-2 border-t bg-muted/30 px-4 py-3">
              {inzet && eindeActie ? (
                <details className="group/einde max-w-full rounded-md border bg-card open:w-full">
                  <summary className="cursor-pointer rounded-md px-2.5 py-1 text-[0.8rem] leading-4.5 font-medium outline-none group-open/einde:px-3 group-open/einde:pt-2.5 hover:bg-muted group-open/einde:hover:bg-transparent focus-visible:ring-3 focus-visible:ring-ring/50">Einde of verlenging vastleggen</summary>
                  <div className="px-3 pt-1.5 pb-3">
                    <EindeBesluitForm inzetId={inzet.id} einddatum={inzet.einddatum} actieId={eindeActie.id} compact />
                  </div>
                </details>
              ) : null}
              {indexatieActie?.contract && indexatieContract ? (
                <div className="max-w-full has-[form]:w-full has-[form]:rounded-md has-[form]:border has-[form]:bg-card has-[form]:p-3">
                  <IndexatieForm
                    contractId={indexatieActie.contract.id}
                    actieId={indexatieActie.id}
                    inzetten={indexatieInzetten.get(indexatieActie.contract.id) ?? []}
                    wijze={indexatieContract.indexatieWijze ?? "vooraf"}
                    defaultIngangsdatum={`${indexatieJaar}-${(indexatieContract.indexatieMoment ?? "01-01").replace(/^(\d{2})-(\d{2})$/, "$1-$2")}`}
                    defaultPercentage={indexatieActie.soort === "indexatie_voorstellen" ? cbsPercentage(cbsCijfer) : (percentagePerContract.get(indexatieActie.contract.id) ?? null)}
                    kwartaal={indexatieKwartaalVan(indexatieContract)}
                    compact
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  };

  /** De kwartaalcontroles als één afvinklijst (3D-M3). */
  const kwartaalKaart = () => (
    <Card key="kwartaal" className={cn(KAART, kwartaalcontrole.some(isLaat) && "ring-red-300")}>
      <CardHeader className={cn("gap-0.5 rounded-none border-b py-3 [.border-b]:pb-3", kwartaalcontrole.some(isLaat) && "border-red-200 bg-red-50/60")}>
        <div className="text-base font-semibold">Loopt deze inzet nog zoals afgesproken?</div>
        <p className="text-xs text-muted-foreground">Inzetten zonder vaste einddatum; elk kwartaal even nagaan. Klopt het, klik dan op &ldquo;Ja, klopt&rdquo;.</p>
      </CardHeader>
      <CardContent className="px-0">
        <ul className="divide-y">
          {kwartaalcontrole.map((a) => (
            <li key={a.id} id={a.id} className={cn(REGEL, "flex flex-wrap items-center justify-between gap-x-4 gap-y-2", focus === a.id && "bg-brand-soft")}>
              <div className="min-w-56 flex-1 text-sm">
                {a.inzet ? (
                  <Link href={`/inzetten/${a.inzet.id}`} className="font-medium hover:underline">
                    {a.inzet.medewerker.naam} · {a.inzet.klant?.naam ?? "?"}
                    {a.inzet.project ? ` · ${a.inzet.project.naam}` : ""}
                  </Link>
                ) : (
                  <span className="font-medium">{a.titel}</span>
                )}
                <span className="text-xs text-muted-foreground">
                  {" · "}
                  {a.vervaldatum ? `uiterlijk ${fmtDateShort(a.vervaldatum)}` : "geen datum"}
                  {a.toegewezen ? ` · ${a.toegewezen.naam ?? a.toegewezen.email}` : ""}
                </span>
                {isLaat(a) ? <span className="text-xs font-medium whitespace-nowrap text-red-700"> · over tijd</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusKnop id={a.id} status="afgerond" vorige={a.status} label="Ja, klopt" variant="secondary" ariaLabel={`Ja, klopt: ${a.inzet?.medewerker.naam ?? a.titel}`} />
                {a.inzet ? (
                  <Link href={`/inzetten/${a.inzet.id}`} className={KNOP}>
                    Einde vastleggen
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Acties"
        description="Wat er moet gebeuren, per inzet. De lijst wordt elke nacht vanzelf bijgewerkt."
        actions={<RunRulesButton />}
        tabs={
          <TekstTabs
            label="Weergave"
            tabs={[
              { href: "/acties?view=open", label: "Open", actief: view === "open" },
              { href: "/acties?view=alle", label: "Alle", actief: view === "alle" },
            ]}
          />
        }
      />

      {view === "open" ? (
        <div className="space-y-8">
          {(Object.keys(GROEP_LABELS) as ActieGroep[]).map((g) => {
            const metKwartaal = kwartaalGroep === g && kwartaalcontrole.length > 0;
            const aantal = kaarten[g].reduce((n, k) => n + k.acties.length, 0) + (metKwartaal ? kwartaalcontrole.length : 0);
            // Een lege groep "Wacht op reactie" is ruis: dan geen kopje.
            if (g === "wacht" && aantal === 0) return null;
            return (
              <section key={g} className="space-y-3">
                <SectieKop titel={GROEP_LABELS[g]}>
                  {aantal} · {GROEP_TOELICHTING[g]}
                </SectieKop>
                {aantal === 0 ? <p className={LEEG}>Niets.</p> : null}
                {metKwartaal ? kwartaalKaart() : null}
                {kaarten[g].map(kaart)}
              </section>
            );
          })}

          <section id="klanttevredenheid" className="scroll-mt-20 space-y-3">
            <SectieKop titel="Klanttevredenheid">
              {openTevredenheid.length} · Uitnodigingen om te versturen.{" "}
              <Link href="/tevredenheid" className="font-medium whitespace-nowrap text-foreground underline-offset-4 hover:underline">
                Naar Klanttevredenheid →
              </Link>
            </SectieKop>
            {openTevredenheid.length === 0 ? (
              <p className={LEEG}>Geen uitnodigingen om te versturen.</p>
            ) : (
              <Card className={KAART}>
                <CardContent className="px-0">
                  <ul className="divide-y">
                    {openTevredenheid.map((a) => {
                      const ontvanger = tevredenheidOntvanger(a);
                      return (
                        <li key={a.id} id={a.id} className={cn(REGEL, "flex flex-wrap items-center justify-between gap-x-4 gap-y-2", focus === a.id && "bg-brand-soft")}>
                          <div className="min-w-56 flex-1 text-sm">
                            <span className="font-medium">{tevredenheidOnderwerp(a)}</span>
                            <span className="text-xs text-muted-foreground">
                              {" · "}
                              {ontvanger ? `aan ${ontvanger}` : <span className="text-amber-800">ontvanger nog onbekend</span>}
                              {" · "}
                              {a.vervaldatum ? fmtDateShort(a.vervaldatum) : "geen datum"}
                            </span>
                            {isLaat(a) ? <span className="text-xs font-medium whitespace-nowrap text-red-700"> · over tijd</span> : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <Link href={`/acties/${a.id}/mail`} className={KNOP}>
                              {a.emailsUit.length ? "Concept openen" : "Concept maken"}
                            </Link>
                            <StatusKnop id={a.id} status="afgerond" vorige={a.status} label="Afgerond" ariaLabel={`Afgerond: ${a.titel}`} />
                            <StatusKnop id={a.id} status="genegeerd" vorige={a.status} label="Negeren" ariaLabel={`Negeren: ${a.titel}`} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            )}
          </section>

          <Bewaking monitor={monitor} />
        </div>
      ) : (
        <div className="space-y-8">
          <Card className={KAART}>
            <CardContent className="px-0">
              {gewoon.length === 0 ? <p className="px-4 py-3 text-sm text-muted-foreground">Geen acties.</p> : null}
              <ul className="divide-y">{gewoon.map(regelMetKop)}</ul>
            </CardContent>
          </Card>
          {/* Klanttevredenheid apart, net als bij Open (besluit Justin, 2 december). */}
          {tevredenheid.length ? (
            <section id="klanttevredenheid" className="scroll-mt-20 space-y-3">
              <SectieKop titel="Klanttevredenheid">
                {tevredenheid.length} ·{" "}
                <Link href="/tevredenheid" className="font-medium whitespace-nowrap text-foreground underline-offset-4 hover:underline">
                  Naar Klanttevredenheid →
                </Link>
              </SectieKop>
              <Card className={KAART}>
                <CardContent className="px-0">
                  <ul className="divide-y">{tevredenheid.map(regelMetKop)}</ul>
                </CardContent>
              </Card>
            </section>
          ) : null}
        </div>
      )}

      <Uitklapblok titel="Handmatige actie toevoegen" className="rounded-lg text-sm">
        <NieuweActieForm users={userOpties} />
      </Uitklapblok>
    </div>
  );
}
