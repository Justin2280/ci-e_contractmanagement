"use client";

import { useState, useTransition } from "react";
import { bedragNl, isoDatumsNaarNl } from "@/lib/rules/tekst";
import { fmtDateShort } from "@/lib/format";
import { useRouter } from "next/navigation";
import type { ReviewProposal } from "@/lib/review/proposal";
import type { ApprovePayload } from "@/lib/review/approve";
import { tariefVoorInzet, toeslagNaam, toeslagUitTabel } from "@/lib/inzetten/toeslag";
import { MAX_TOESLAG, MAX_UURTARIEF, vinkNaBedrag } from "@/lib/review/tarief-vink";
import { approveExtractionAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BESCHERMDE_CONTRACTVELDEN, beschermBestaandContract, CONTRACTVELD_LABELS } from "@/lib/contracts/behoud-indexatie";
import { CONTRACT_SOORT_LABELS, EINDDATUM_TYPE_LABELS, INDEXATIE_LABELS, INDEXATIE_WIJZE_LABELS, label, maandDagTekst } from "@/lib/labels";
import { BedragInvoer, EinddatumVeld, MaandDagKeuze } from "./velden";

interface Option {
  id: string;
  label: string;
}

interface Options {
  klanten: Option[];
  medewerkers: Option[];
  contracten: Option[];
  users: Option[];
  bijlagen: Option[];
}

type PersoonState = ApprovePayload["personen"][number];
const NIEUW = "__nieuw__";
const normalizeNummer = (n: string | null | undefined) => String(n ?? "").toUpperCase().replace(/\s+/g, "").replace(/[–—]/g, "-");
type TariefState = ApprovePayload["contractTarieven"][number];
type InzetTariefState = NonNullable<ApprovePayload["inzetTarieven"]>[number] & {
  label: string;
  huidigTarief: number | null;
  tariefIndex: number | null;
  startdatum: string | null;
  /** De toeslag geldt niet voor deze inzet (geen apparatuur): het kale tarief. */
  zonderToeslag: boolean;
  /** De opslag die nu op de inzet staat, voor als de tabel geen toeslag noemt. */
  inzetOpslag: number | null;
  inzetOpslagToelichting: string | null;
  /** De toeslag die in `bedrag` zit; null bij een handmatig bedrag (dan blijft de opslag op de inzet zoals hij is). */
  toeslag: number | null;
  /** De regel is vanzelf uitgevinkt omdat het tarief lager is dan het huidige (niet door de beoordelaar). */
  autoUit: boolean;
};

export function ReviewPanel({ emailId, proposal, options, alreadyApproved }: { emailId: string; proposal: ReviewProposal; options: Options; alreadyApproved: boolean }) {
  const e = proposal.extractie;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message?: string; contractId?: string } | null>(null);

  const [contract, setContract] = useState<ApprovePayload["contract"]>({
    bestaandContractId: proposal.bestaandContractId,
    nummer: e.contractnummer ?? "",
    titel: e.titel,
    soort: proposal.soortVoorstel ?? e.soort,
    parentContractId: proposal.parentContractId,
    parentContractnummerTekst: proposal.parentContractnummer ?? null,
    startdatum: e.startdatum,
    einddatum: e.einddatum,
    einddatumType: e.einddatumType,
    opzegtermijnDagen: e.opzegtermijn?.dagen ?? null,
    opzegtermijnToelichting: e.opzegtermijn?.toelichting ?? null,
    verlengingAfspraak: e.verlengingAfspraak,
    intermediair: e.intermediair,
    eindklant: e.eindklant,
    indexatie: e.indexatie.soort,
    indexatieMoment: e.indexatie.moment && /^\d{2}-\d{2}$/.test(e.indexatie.moment) ? e.indexatie.moment : e.indexatie.soort.startsWith("jaarlijks") ? "01-01" : null,
    indexatieToelichting: e.indexatie.toelichting,
    indexatieWijze: "vooraf",
    indexatieAanvraagMoment: null,
    indexatieKwartaal: e.indexatie.kwartaal ?? null,
    betalingstermijnDagen: e.betalingstermijnDagen,
    facturatieFrequentie: e.facturatie?.frequentie ?? null,
    factuurEisen: [e.facturatie?.eisen, e.facturatie?.email ? `Facturen naar ${e.facturatie.email}` : null].filter(Boolean).join(" ") || null,
    getekendOp: e.getekendOp,
    samenvatting: e.samenvatting,
    pdfBijlageId: options.bijlagen[0]?.id ?? null,
    contractnummerAlternatieven: e.contractnummerAlternatieven,
  });
  const [alternatievenTekst, setAlternatievenTekst] = useState(e.contractnummerAlternatieven.join(", "));
  const tariefGeldigVanafDefault = e.tarieven.find((t) => t.geldigVanaf)?.geldigVanaf ?? e.startdatum ?? null;
  const [tarieven, setTarieven] = useState<TariefState[]>(
    e.tarieven.map((t) => ({ functie: t.functie, bedrag: t.bedrag, bedragInclToeslag: t.bedragInclToeslag ?? null, toeslagToelichting: t.toeslagToelichting ?? null, geldigVanaf: t.geldigVanaf })),
  );
  // Het contract noemt een tarief inclusief toeslag (bv. kolom "incl. ICT"): dan staan beide bedragen in de tabel.
  const [toeslagKolom, setToeslagKolom] = useState(e.tarieven.some((t) => t.bedragInclToeslag != null));
  const naamToeslag = toeslagNaam(tarieven.find((t) => t.toeslagToelichting)?.toeslagToelichting ?? (toeslagKolom ? "ICT" : null));
  const [inzetTarieven, setInzetTarieven] = useState<InzetTariefState[]>(
    proposal.inzetTariefVoorstellen.map((v) => ({
      inzetId: v.inzetId,
      label: v.label,
      huidigTarief: v.huidigTarief,
      tariefIndex: v.tariefIndex,
      zonderToeslag: v.zonderToeslag,
      inzetOpslag: v.opslag,
      inzetOpslagToelichting: v.opslagToelichting,
      toeslag: v.tariefIndex !== null && e.tarieven[v.tariefIndex] ? tariefVoorInzet(e.tarieven[v.tariefIndex], { zonderToeslag: v.zonderToeslag, opslag: v.opslag }).toeslag : null,
      bedrag: v.nieuwTarief ?? v.huidigTarief ?? 0,
      geldigVanaf: (v.tariefIndex !== null ? e.tarieven[v.tariefIndex]?.geldigVanaf : null) ?? tariefGeldigVanafDefault,
      functie: v.tariefIndex !== null ? (e.tarieven[v.tariefIndex]?.functie ?? v.functie) : v.functie,
      // Een lager tarief wordt niet vanzelf toegepast (B-113): eerst zelf aanvinken.
      toepassen: v.tariefIndex !== null && !(v.nieuwTarief !== null && v.huidigTarief !== null && v.nieuwTarief < v.huidigTarief),
      autoUit: v.tariefIndex !== null && v.nieuwTarief !== null && v.huidigTarief !== null && v.nieuwTarief < v.huidigTarief,
      startdatum: v.startdatum,
    })),
  );
  // Het huidige tarief staat zonder toeslag in het systeem terwijl de toeslag wel geldt: bij goedkeuren ook de regel
  // die nu geldt verbeteren. Een keuze van de beoordelaar; standaard uit.
  const [huidigMee, setHuidigMee] = useState(false);
  const [huidigToeslag, setHuidigToeslag] = useState<number | null>(e.tarieven.map((t) => toeslagUitTabel(t)).find((n) => n > 0) ?? null);
  /** Kan het huidige tarief van deze inzet de toeslag krijgen? Niet bij "zonder toeslag" en niet als er al een opslag op staat. */
  const kanHuidig = (it: Pick<InzetTariefState, "huidigTarief" | "zonderToeslag" | "inzetOpslag">) => it.huidigTarief !== null && !it.zonderToeslag && !((it.inzetOpslag ?? 0) > 0);
  /** Het huidige tarief zoals het na goedkeuren is: met de toeslag erbij als dat is aangevinkt. Daarmee wordt een verlaging bepaald. */
  const huidigNa = (it: Pick<InzetTariefState, "huidigTarief" | "zonderToeslag" | "inzetOpslag">, mee = huidigMee, bedrag = huidigToeslag) =>
    it.huidigTarief !== null && mee && (bedrag ?? 0) > 0 && kanHuidig(it) ? Math.round((it.huidigTarief + bedrag!) * 100) / 100 : it.huidigTarief;
  const zetHuidig = (mee: boolean, bedrag: number | null) => {
    setHuidigMee(mee);
    setHuidigToeslag(bedrag);
    // Het huidige tarief verandert: bepaal opnieuw of een regel een verlaging is.
    setInzetTarieven((l) => l.map((it) => (it.tariefIndex === null ? it : { ...it, ...vinkNaBedrag({ ...it, huidigTarief: huidigNa(it, mee, bedrag) }, it.bedrag) })));
  };
  /** Het tarief dat een regel van de tabel voor deze inzet betekent: inclusief toeslag, tenzij "zonder toeslag". */
  const voorInzet = (t: TariefState, it: Pick<InzetTariefState, "zonderToeslag" | "inzetOpslag">) => tariefVoorInzet(t, { zonderToeslag: it.zonderToeslag, opslag: it.inzetOpslag });
  /** Een regel van de tabel wijzigen: de inzetten die dat tarief gebruiken volgen mee. */
  const wijzigTabel = (i: number, patch: Partial<TariefState>) => {
    const nieuw = { ...tarieven[i], ...patch };
    setTarieven((l) => l.map((x, j) => (j === i ? nieuw : x)));
    // Zakt het bedrag daardoor onder het huidige tarief, dan gaat de regel uit: een verlaging vink je zelf aan (B-113).
    setInzetTarieven((l) =>
      l.map((it) => {
        if (it.tariefIndex !== i) return it;
        const v = voorInzet(nieuw, it);
        return { ...it, bedrag: v.bedrag, toeslag: v.toeslag, ...vinkNaBedrag({ ...it, huidigTarief: huidigNa(it) }, v.bedrag) };
      }),
    );
  };
  const verwijderUitTabel = (i: number) => {
    setTarieven((l) => l.filter((_, j) => j !== i));
    // De keuzes van de inzetten verwijzen naar een regelnummer: die schuiven mee.
    setInzetTarieven((l) => l.map((it) => (it.tariefIndex === null ? it : it.tariefIndex === i ? { ...it, tariefIndex: null, toeslag: null } : it.tariefIndex > i ? { ...it, tariefIndex: it.tariefIndex - 1 } : it)));
  };
  const [klant, setKlant] = useState<ApprovePayload["klant"]>({
    id: proposal.klantId,
    nieuweNaam: e.opdrachtgever?.naam ?? null,
    // Alleen bij een sterke treffer vooringevuld; bij een zwakke treffer zou een fout gekozen klant een blijvende alias krijgen (B-079).
    aliasToevoegen: proposal.klantId && proposal.klantMatch !== "contract" ? (e.opdrachtgever?.naam ?? null) : null,
    kvk: e.opdrachtgever?.kvk ?? null,
    factuurEmail: e.facturatie?.email ?? null,
  });
  const [project, setProject] = useState<ApprovePayload["project"]>({
    naam: e.project?.naam ?? null,
    code: e.project?.code ?? null,
    locatie: e.project?.locatie ?? null,
    id: proposal.projectVoorstel?.id ?? null,
    nieuw: false,
  });
  const [contacten, setContacten] = useState<Array<ApprovePayload["contactpersonen"][number] & { include: boolean }>>(
    e.contactpersonen.map((c) => ({ naam: c.naam, email: c.email, telefoon: c.telefoon, rol: [c.rol, c.organisatie].filter(Boolean).join(" · ") || null, include: true })),
  );
  const [personen, setPersonen] = useState<PersoonState[]>(
    proposal.personen.map((p) => ({
      naam: p.naam,
      medewerkerId: p.medewerkerId,
      bestaandeInzetId: p.bestaandeInzetId,
      functie: p.functie,
      tarief: p.tarief,
      tariefGeldigVanaf: p.tariefGeldigVanaf,
      tariefHistorie: p.tariefHistorie,
      startdatum: p.startdatum,
      einddatum: p.einddatum,
      einddatumType: p.einddatumType as PersoonState["einddatumType"],
      inzetOmvang: p.inzetOmvang,
      actiehouderUserId: options.users[0]?.id ?? null,
      overslaan: false,
      uitDienst: false,
      uitDienstOp: null,
    })),
  );

  // Medewerkerkeuze per persoon: id, NIEUW of "" (nog niet gekozen; alleen de achternaam kwam overeen) (B-065).
  const [medewerkerKeuze, setMedewerkerKeuze] = useState<string[]>(proposal.personen.map((p) => p.medewerkerId ?? (p.medewerkerKeuzeNodig ? "" : NIEUW)));
  const keuzeOpen = personen.some((p, i) => !p.overslaan && medewerkerKeuze[i] === "");
  // Een tarief dat lager wordt dan het huidige vraagt een expliciet vinkje (B-113).
  const [verlagingAkkoord, setVerlagingAkkoord] = useState<boolean[]>(proposal.personen.map(() => false));
  const huidigTariefVan = (idx: number) => proposal.personen[idx].bestaandeInzetten.find((i) => i.id === personen[idx].bestaandeInzetId)?.huidigTarief ?? null;
  // De server kan een verlaging weigeren die hier niet te zien is (bv. lager dan een tarief dat al gepland staat, of
  // door de tarieventabel uit het document): dan komt het vinkje er alsnog, zolang de invoer hetzelfde blijft.
  const [serverVerlaging, setServerVerlaging] = useState<Record<number, { sleutel: string; tekst: string }>>({});
  const sleutelVan = (idx: number) => {
    const p = personen[idx];
    return [p.bestaandeInzetId, p.tarief, p.tariefGeldigVanaf, p.startdatum, (p.tariefHistorie ?? []).length].join("|");
  };
  const serverTekst = (idx: number) => (serverVerlaging[idx]?.sleutel === sleutelVan(idx) ? serverVerlaging[idx].tekst : null);
  const [serverVerlagingTarief, setServerVerlagingTarief] = useState<Record<string, { sleutel: string; tekst: string }>>({});
  const serverTekstTarief = (it: { inzetId: string; bedrag: number; geldigVanaf: string | null }) => {
    const v = serverVerlagingTarief[it.inzetId];
    return v && v.sleutel === `${it.bedrag}|${it.geldigVanaf}` ? v.tekst : null;
  };
  const lagerDanHuidig = (idx: number) => {
    const huidigT = huidigTariefVan(idx);
    const p = personen[idx];
    return huidigT !== null && p.tarief !== null && p.tarief < huidigT;
  };
  const isVerlaging = (idx: number) => !personen[idx].overslaan && (lagerDanHuidig(idx) || serverTekst(idx) !== null);
  const verlagingenOpen = personen.filter((_, i) => isVerlaging(i) && !verlagingAkkoord[i]).length;
  const verlagingOpen = verlagingenOpen > 0;

  const upd = <T,>(setter: React.Dispatch<React.SetStateAction<T>>) => (patch: Partial<T>) => setter((s) => ({ ...s, ...patch }));
  // Bestaand contract: velden die de beoordelaar zelf aanpast, worden overschreven; de rest alleen aangevuld als ze leeg zijn (B-068).
  const [overschrijven, setOverschrijven] = useState<string[]>([]);
  const setC = (patch: Partial<ApprovePayload["contract"]>) => {
    setContract((c) => ({ ...c, ...patch }));
    setOverschrijven((o) => [...new Set([...o, ...Object.keys(patch)])]);
  };
  const huidig = proposal.bestaandContract && contract.bestaandContractId === proposal.bestaandContractId ? proposal.bestaandContract : null;
  const isTariefdocument = contract.soort === "tarievenbrief" || contract.soort === "verlenging";
  const contractPreview = (() => {
    if (!huidig) return null;
    const waarden: Record<string, unknown> = {
      ...Object.fromEntries(BESCHERMDE_CONTRACTVELDEN.filter((v) => v in contract).map((v) => [v, (contract as Record<string, unknown>)[v]])),
      einddatum: contract.einddatumType === "vast" ? contract.einddatum : null,
      indexatieWijze: contract.indexatieWijze ?? "vooraf",
    };
    const patch = Object.fromEntries(Object.entries(waarden).filter(([, v]) => v !== null && v !== undefined));
    return beschermBestaandContract(patch, huidig, { isTariefdocument, overschrijven, indexatieToelichting: contract.indexatieToelichting, indexatieKwartaal: contract.indexatieKwartaal });
  })();
  // Waarden in gewone woorden: labels in plaats van codes ("vast" → "Vaste prijzen"), "07-01" → "1 juli".
  const toon = (veld: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    const s = String(v);
    if (veld === "indexatie") return label(INDEXATIE_LABELS, s);
    if (veld === "einddatumType") return label(EINDDATUM_TYPE_LABELS, s);
    if (veld === "indexatieWijze") return s === "achteraf_correctie" ? "Achteraf (correctie)" : label(INDEXATIE_WIJZE_LABELS, s);
    if (veld === "indexatieMoment" || veld === "indexatieAanvraagMoment") return maandDagTekst(s);
    if (veld === "indexatieKwartaal") return `${s}e kwartaal`;
    return /^[0-9a-f-]{36}$/.test(s) ? "(gekoppeld)" : isoDatumsNaarNl(s);
  };
  // Dag + maand die nog niet compleet of geldig zijn houden het goedkeuren tegen (met de melding bij het veld).
  const [momentFouten, setMomentFouten] = useState<Record<string, string | null>>({});
  const momentFout = Object.values(momentFouten).some(Boolean);
  const setK = upd(setKlant);
  const setP = upd(setProject);
  const str = (v: string) => (v.trim() === "" ? null : v);
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const today = new Date().toISOString().slice(0, 10);

  function submit() {
    // Een tarief inclusief toeslag zonder het kale tarief, of een onmogelijk hoog bedrag: eerst verbeteren.
    const zonderKaal = toeslagKolom ? tarieven.find((t) => (t.bedragInclToeslag ?? 0) > 0 && !(t.bedrag > 0)) : undefined;
    if (zonderKaal) {
      setResult({ ok: false, message: `Vul bij ${zonderKaal.functie ?? "de tarieventabel"} ook het tarief zonder toeslag in, of haal het tarief inclusief toeslag weg.` });
      return;
    }
    const teHoog = tarieven.find((t) => t.bedrag > MAX_UURTARIEF || (toeslagKolom && (t.bedragInclToeslag ?? 0) > MAX_UURTARIEF));
    if (teHoog || inzetTarieven.some((t) => t.toepassen && t.bedrag > MAX_UURTARIEF)) {
      setResult({ ok: false, message: `${teHoog ? `Het tarief bij ${teHoog.functie ?? "de tarieventabel"}` : "Een van de nieuwe tarieven"} kan niet kloppen: het is hoger dan ${bedragNl(MAX_UURTARIEF)} per uur.` });
      return;
    }
    if (huidigMee && !((huidigToeslag ?? 0) > 0 && huidigToeslag! <= MAX_TOESLAG)) {
      setResult({ ok: false, message: `Vul de toeslag over het huidige tarief in (hoogstens ${bedragNl(MAX_TOESLAG)} per uur), of zet het vinkje daarvoor uit.` });
      return;
    }
    const payload: ApprovePayload = {
      emailId,
      contract: {
        ...contract,
        overschrijven,
        contractnummerAlternatieven: alternatievenTekst
          .split(/[,;\n]/)
          .map((n) => n.trim())
          .filter(Boolean),
      },
      klant,
      project,
      contactpersonen: contacten.filter((c) => c.include).map((c) => ({ naam: c.naam, email: c.email, telefoon: c.telefoon, rol: c.rol })),
      contractTarieven: tarieven
        .filter((t) => Number.isFinite(t.bedrag) && t.bedrag > 0)
        .map((t) => (toeslagKolom && t.bedragInclToeslag != null && t.bedragInclToeslag > t.bedrag ? { ...t, toeslagToelichting: t.toeslagToelichting ?? "ICT" } : { ...t, bedragInclToeslag: null, toeslagToelichting: null })),
      // Een aangevinkte regel met een lager tarief is een bewuste keuze; de server past een verlaging alleen toe met dit akkoord (B-113).
      inzetTarieven: inzetTarieven.map(({ inzetId, bedrag, geldigVanaf, functie, toepassen, huidigTarief, zonderToeslag, toeslag, inzetOpslag, inzetOpslagToelichting }) => ({
        inzetId,
        bedrag,
        geldigVanaf,
        functie,
        toepassen,
        // Met of zonder toeslag, en welke toeslag in het bedrag zit; bij een handmatig bedrag blijft de opslag op de inzet zoals hij is.
        zonderToeslag,
        ...(toeslag === null ? {} : { opslag: toeslag, opslagToelichting: toeslag > 0 ? (tarieven.find((t) => t.toeslagToelichting)?.toeslagToelichting ?? inzetOpslagToelichting ?? "ICT") : null }),
        // Ook het huidige tarief verbeteren met de toeslag (alleen waar dat kan; de server controleert het opnieuw).
        ...(huidigMee && kanHuidig({ huidigTarief, zonderToeslag, inzetOpslag }) ? { huidigToeslag } : {}),
        verlagingAkkoord: toepassen && ((huidigTarief !== null && bedrag < (huidigNa({ huidigTarief, zonderToeslag, inzetOpslag }) ?? 0)) || serverTekstTarief({ inzetId, bedrag, geldigVanaf }) !== null),
      })),
      personen: personen.map((p, i) => ({ ...p, medewerkerId: medewerkerKeuze[i] && medewerkerKeuze[i] !== NIEUW ? medewerkerKeuze[i] : null, verlagingAkkoord: isVerlaging(i) && verlagingAkkoord[i] })),
    };
    startTransition(async () => {
      const r = await approveExtractionAction(payload);
      setResult(r);
      // De server weigerde een verlaging die hier niet te zien was: toon bij die regel de bevestiging.
      const v = r.verlaging;
      if (v?.soort === "persoon") {
        setServerVerlaging((m) => ({ ...m, [v.index]: { sleutel: sleutelVan(v.index), tekst: r.message ?? "" } }));
        setVerlagingAkkoord((l) => l.map((x, i) => (i === v.index ? false : x)));
      } else if (v?.soort === "inzetTarief") {
        const it = inzetTarieven.find((x) => x.inzetId === v.inzetId);
        if (it) {
          setServerVerlagingTarief((m) => ({ ...m, [v.inzetId]: { sleutel: `${it.bedrag}|${it.geldigVanaf}`, tekst: r.message ?? "" } }));
          setInzetTarieven((l) => l.map((x) => (x.inzetId === v.inzetId ? { ...x, toepassen: false, autoUit: false } : x)));
        }
      }
      if (r.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {proposal.parseFout ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          De mail kon niet helemaal worden gelezen ({proposal.parseFout}). Controleer de velden extra goed.
        </div>
      ) : null}

      {proposal.isTariefdocument ? (
        <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {proposal.raamcontractVoorstel ? (
            <>
              Dit is een tarievenbrief/verlenging voor raamcontract <span className="font-mono">{proposal.raamcontractVoorstel.nummer}</span>, dat nog niet in het systeem staat. Bij goedkeuren
              wordt het als raamovereenkomst aangemaakt
              {proposal.raamcontractVoorstel.kinderen.length ? (
                <>
                  {" "}
                  en worden de onderliggende contracten eronder gehangen:{" "}
                  {proposal.raamcontractVoorstel.kinderen.map((k) => (
                    <span key={k.id} className="mr-1 font-mono text-xs">
                      {k.nummer}
                    </span>
                  ))}
                </>
              ) : null}
              . De personen-sectie is bij zo’n brief meestal leeg; de nieuwe tarieven kun je hieronder op de lopende inzetten toepassen.
            </>
          ) : (
            <>
              Dit is een tarievenbrief/verlenging voor een bestaand contract: alleen de einddatum wordt bijgewerkt; nummer, status, titel, startdatum, indexatie en
              termijnen blijven staan tenzij je een veld zelf aanpast. De nieuwe tarieven kun je hieronder op de lopende inzetten toepassen.
            </>
          )}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Samenvatting</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{e.samenvatting}</p>
          {e.onzekerheden.length ? (
            <div className="rounded-md bg-amber-50 p-2 text-amber-900">
              <div className="font-medium">Onzekerheden</div>
              <ul className="list-disc pl-5">
                {e.onzekerheden.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {e.bronverwijzingen.length ? (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Bronverwijzingen ({e.bronverwijzingen.length})</summary>
              <ul className="mt-1 space-y-1">
                {e.bronverwijzingen.map((b, i) => (
                  <li key={i}>
                    <span className="font-medium">{b.veld}</span>
                    {b.pagina ? ` (p. ${b.pagina})` : ""}: {b.citaat}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Klant en project</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <F label={`Klant (herkend: ${e.opdrachtgever?.naam ?? "onbekend"})`}>
            <select value={klant.id ?? ""} onChange={(ev) => setK({ id: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Nieuwe klant aanmaken: {klant.nieuweNaam ?? "(naam invullen)"}</option>
              {proposal.klantKandidaten.map((k) => (
                <option key={k.id} value={k.id}>
                  ★ {k.label}
                </option>
              ))}
              {options.klanten
                .filter((k) => !proposal.klantKandidaten.some((c) => c.id === k.id))
                .map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
            </select>
          </F>
          {proposal.klantWaarschuwing && !klant.id ? <p className="text-xs text-amber-800 md:col-span-2">{proposal.klantWaarschuwing}</p> : null}
          {proposal.klantMatch === "gelijkenis" && klant.id === proposal.klantId ? (
            <p className="text-xs text-amber-800 md:col-span-2">
              Deze klant is gekozen op naamgelijkenis met “{e.opdrachtgever?.naam ?? "?"}”. Controleer of dat klopt; kies anders ‘Nieuwe klant aanmaken’ of een andere klant.
            </p>
          ) : null}
          {!klant.id && proposal.klantKandidaten.length === 0 && e.opdrachtgever?.naam ? (
            <p className="text-xs text-muted-foreground md:col-span-2">Geen bestaande klant lijkt op “{e.opdrachtgever.naam}”; er wordt een nieuwe klant aangemaakt.</p>
          ) : null}
          {!klant.id ? (
            <F label="Naam nieuwe klant">
              <Input value={klant.nieuweNaam ?? ""} onChange={(ev) => setK({ nieuweNaam: str(ev.target.value) })} />
            </F>
          ) : (
            <F label="Alias toevoegen aan klant (voor herkenning)">
              <Input value={klant.aliasToevoegen ?? ""} onChange={(ev) => setK({ aliasToevoegen: str(ev.target.value) })} />
            </F>
          )}
          <F label="Project">
            {proposal.projectVoorstel && klant.id === proposal.klantId ? (
              <select
                value={project.nieuw ? NIEUW : (project.id ?? "")}
                onChange={(ev) => setP(ev.target.value === NIEUW ? { id: null, nieuw: true } : { id: proposal.projectVoorstel!.id, nieuw: false })}
                className="mb-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value={proposal.projectVoorstel.id}>Bestaand project: {proposal.projectVoorstel.naam}</option>
                <option value={NIEUW}>Nieuw project: {project.naam ?? "(naam invullen)"}</option>
              </select>
            ) : null}
            {!proposal.projectVoorstel || klant.id !== proposal.klantId || project.nieuw ? (
              <Input value={project.naam ?? ""} onChange={(ev) => setP({ naam: str(ev.target.value) })} />
            ) : null}
          </F>
          <F label="Projectcode / locatie">
            <div className="flex gap-2">
              <Input value={project.code ?? ""} onChange={(ev) => setP({ code: str(ev.target.value) })} placeholder="code" />
              <Input value={project.locatie ?? ""} onChange={(ev) => setP({ locatie: str(ev.target.value) })} placeholder="locatie" />
            </div>
          </F>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contract</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {huidig && contractPreview ? (
            <div className="rounded-md border bg-muted/30 p-2 text-xs md:col-span-2">
              <div className="mb-1 font-medium">Bestaand contract {huidig.nummer}: wat er verandert</div>
              {normalizeNummer(contract.nummer) !== normalizeNummer(huidig.nummer) && contract.nummer ? (
                <div>
                  Nummer blijft <span className="font-mono">{huidig.nummer}</span>; <span className="font-mono">{contract.nummer}</span> wordt als alternatief nummer toegevoegd.
                </div>
              ) : null}
              {huidig.status === "beeindigd" || huidig.status === "verlopen" ? <div>Status blijft “{huidig.status === "beeindigd" ? "beëindigd" : "verlopen"}”.</div> : null}
              {contractPreview.wijzigingen.length === 0 ? <div className="text-muted-foreground">Geen wijzigingen aan de contractgegevens.</div> : null}
              <ul>
                {contractPreview.wijzigingen.map((w) => (
                  <li key={w.veld}>
                    {CONTRACTVELD_LABELS[w.veld] ?? w.veld}: nu {toon(w.veld, w.nu)} → wordt <span className="font-medium">{toon(w.veld, w.wordt)}</span>
                  </li>
                ))}
              </ul>
              {contractPreview.nietOvergenomen.length ? (
                <div className="mt-1 text-muted-foreground">
                  Blijft staan (staat al ingevuld{isTariefdocument ? "; een tarievenbrief/verlenging wijzigt alleen de einddatum" : ""}); vink aan om toch over te nemen:
                  <ul>
                    {contractPreview.nietOvergenomen.map((w) => (
                      <li key={w.veld}>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={false} onChange={() => setOverschrijven((o) => [...new Set([...o, w.veld])])} />
                          {CONTRACTVELD_LABELS[w.veld] ?? w.veld}: nu {toon(w.veld, w.nu)}, document {toon(w.veld, w.wordt)}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
          <F label="Bestaand contract bijwerken of nieuw">
            <select value={contract.bestaandContractId ?? ""} onChange={(ev) => setC({ bestaandContractId: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Nieuw contract</option>
              {options.contracten.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id === proposal.bestaandContractId ? "★ " : ""}
                  {c.label}
                </option>
              ))}
            </select>
          </F>
          <F label="Contractnummer">
            <Input value={contract.nummer} onChange={(ev) => setC({ nummer: ev.target.value })} />
            <Input
              className="mt-1"
              value={alternatievenTekst}
              onChange={(ev) => setAlternatievenTekst(ev.target.value)}
              placeholder="Alternatieve kenmerken, komma-gescheiden (bv. InfraNL-RAM-2022-005)"
            />
          </F>
          <F label="Soort">
            <select value={contract.soort} onChange={(ev) => setC({ soort: ev.target.value as ApprovePayload["contract"]["soort"] })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              {Object.entries(CONTRACT_SOORT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </F>
          <F label="Valt onder raam-/regiecontract">
            <select value={contract.parentContractId ?? ""} onChange={(ev) => setC({ parentContractId: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">— (geen of nog niet bekend)</option>
              {proposal.parentKandidaten.map((c) => (
                <option key={c.id} value={c.id}>
                  ★ {c.label}
                </option>
              ))}
              {options.contracten
                .filter((c) => !proposal.parentKandidaten.some((k) => k.id === c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
            {!contract.parentContractId ? (
              <Input
                className="mt-1"
                value={contract.parentContractnummerTekst ?? ""}
                onChange={(ev) => setC({ parentContractnummerTekst: str(ev.target.value) })}
                placeholder="Nummer bovenliggend contract (wordt gekoppeld zodra het bekend is)"
              />
            ) : null}
          </F>
          <F label="Titel">
            <Input value={contract.titel ?? ""} onChange={(ev) => setC({ titel: str(ev.target.value) })} />
          </F>
          <F label="PDF-document">
            <select value={contract.pdfBijlageId ?? ""} onChange={(ev) => setC({ pdfBijlageId: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              <option value="">—</option>
              {options.bijlagen.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </F>
          <F label="Startdatum">
            <Input type="date" value={contract.startdatum ?? ""} onChange={(ev) => setC({ startdatum: str(ev.target.value) })} />
          </F>
          <F label="Getekend op">
            <Input type="date" value={contract.getekendOp ?? ""} onChange={(ev) => setC({ getekendOp: str(ev.target.value) })} />
          </F>
          <F label="Soort einddatum">
            <select value={contract.einddatumType} onChange={(ev) => setC({ einddatumType: ev.target.value as ApprovePayload["contract"]["einddatumType"] })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              {Object.entries(EINDDATUM_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </F>
          <F label="Einddatum">
            <EinddatumVeld soort={contract.einddatumType} waarde={contract.einddatum ?? null} onChange={(v) => setC({ einddatum: v })} />
          </F>
          <F label="Opzegtermijn (dagen)">
            <Input value={contract.opzegtermijnDagen ?? ""} onChange={(ev) => setC({ opzegtermijnDagen: num(ev.target.value) })} />
          </F>
          <F label="Opzegtermijn toelichting">
            <Input value={contract.opzegtermijnToelichting ?? ""} onChange={(ev) => setC({ opzegtermijnToelichting: str(ev.target.value) })} />
          </F>
          <F label="Verlengingsafspraak">
            <Input value={contract.verlengingAfspraak ?? ""} onChange={(ev) => setC({ verlengingAfspraak: str(ev.target.value) })} />
          </F>
          <F label="Intermediair / eindklant">
            <div className="flex gap-2">
              <Input value={contract.intermediair ?? ""} onChange={(ev) => setC({ intermediair: str(ev.target.value) })} placeholder="intermediair" />
              <Input value={contract.eindklant ?? ""} onChange={(ev) => setC({ eindklant: str(ev.target.value) })} placeholder="eindklant" />
            </div>
          </F>
          <F label="Indexatie">
            <select value={contract.indexatie} onChange={(ev) => setC({ indexatie: ev.target.value as ApprovePayload["contract"]["indexatie"] })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              {Object.entries(INDEXATIE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </F>
          <F label="Indexatiemoment">
            <MaandDagKeuze
              waarde={contract.indexatieMoment}
              veld="Indexatiemoment"
              onChange={(v, fout) => {
                setC({ indexatieMoment: v });
                setMomentFouten((f) => ({ ...f, indexatieMoment: fout }));
              }}
            />
          </F>
          <F label="Toelichting indexatie">
            <Input value={contract.indexatieToelichting ?? ""} onChange={(ev) => setC({ indexatieToelichting: str(ev.target.value) })} />
          </F>
          <F label="Aanvraagmoment indexatie (leeg = gelijk aan het indexatiemoment)">
            <MaandDagKeuze
              waarde={contract.indexatieAanvraagMoment ?? null}
              veld="Aanvraagmoment indexatie"
              onChange={(v, fout) => {
                setC({ indexatieAanvraagMoment: v });
                setMomentFouten((f) => ({ ...f, indexatieAanvraagMoment: fout }));
              }}
            />
          </F>
          <F label="Indexatiewijze en CBS-kwartaal">
            <div className="flex gap-2">
              <select
                value={contract.indexatieWijze ?? "vooraf"}
                onChange={(ev) => setC({ indexatieWijze: ev.target.value as "vooraf" | "achteraf_correctie" })}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                {Object.entries(INDEXATIE_WIJZE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                value={contract.indexatieKwartaal ?? ""}
                onChange={(ev) => setC({ indexatieKwartaal: ev.target.value ? Number(ev.target.value) : null })}
                className="h-9 w-40 rounded-md border border-input bg-background px-2 text-sm"
                title="CBS-kwartaal volgens de clausule"
              >
                <option value="">CBS-kwartaal: uit clausule</option>
                {[1, 2, 3, 4].map((k) => (
                  <option key={k} value={k}>
                    {k}e kwartaal
                  </option>
                ))}
              </select>
            </div>
          </F>
          <F label="Betalingstermijn (dagen) / facturatiefrequentie">
            <div className="flex gap-2">
              <Input className="w-24" value={contract.betalingstermijnDagen ?? ""} onChange={(ev) => setC({ betalingstermijnDagen: num(ev.target.value) })} />
              <Input value={contract.facturatieFrequentie ?? ""} onChange={(ev) => setC({ facturatieFrequentie: str(ev.target.value) })} />
            </div>
          </F>
          <div className="md:col-span-2">
            <F label="Factuureisen">
              <Textarea rows={2} value={contract.factuurEisen ?? ""} onChange={(ev) => setC({ factuurEisen: str(ev.target.value) })} />
            </F>
          </div>
          <div className="md:col-span-2 text-sm">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                Tarieventabel per functie (wordt als contracttarieven vastgelegd; controleer bedragen uit een afbeelding)
                {toeslagKolom ? `. Het tarief incl. ${naamToeslag} geldt voor een inzet, tenzij die zonder toeslag is.` : ""}
              </span>
              <span className="flex gap-2">
                {!toeslagKolom && tarieven.length ? (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setToeslagKolom(true)}>
                    Tarief incl. toeslag toevoegen
                  </Button>
                ) : null}
                <Button type="button" variant="outline" size="sm" onClick={() => setTarieven((l) => [...l, { functie: null, bedrag: 0, bedragInclToeslag: null, toeslagToelichting: null, geldigVanaf: tariefGeldigVanafDefault }])}>
                  Regel toevoegen
                </Button>
              </span>
            </div>
            {tarieven.length ? (
              <div className="space-y-1">
                {tarieven.map((t, i) => {
                  const set = (patch: Partial<TariefState>) => wijzigTabel(i, patch);
                  return (
                    <div key={i} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1" data-testid="tabeltarief">
                      <Input className="h-8 min-w-40 flex-1" value={t.functie ?? ""} onChange={(ev) => set({ functie: str(ev.target.value) })} placeholder="functie" />
                      {toeslagKolom ? (
                        <>
                          <span className="inline-flex items-center gap-2 whitespace-nowrap">
                            <span className="text-xs text-muted-foreground">incl. {naamToeslag} €</span>
                            <BedragInvoer
                              className="h-8 w-24"
                              wrapperClassName="inline-block"
                              waarde={t.bedragInclToeslag ?? null}
                              onChange={(n) => set({ bedragInclToeslag: n })}
                              ariaLabel="Tarief inclusief toeslag"
                            />
                          </span>
                        </>
                      ) : null}
                      <span className="inline-flex items-center gap-2 whitespace-nowrap">
                        <span className={toeslagKolom ? "text-xs text-muted-foreground" : "text-muted-foreground"}>{toeslagKolom ? "zonder €" : "€"}</span>
                        <BedragInvoer className="h-8 w-24" wrapperClassName="inline-block" waarde={t.bedrag || null} onChange={(n) => set({ bedrag: n ?? 0 })} ariaLabel={toeslagKolom ? "Tarief zonder toeslag" : "Bedrag"} />
                      </span>
                      <Input type="date" className="h-8 w-40" value={t.geldigVanaf ?? ""} onChange={(ev) => set({ geldigVanaf: str(ev.target.value) })} />
                      <Button type="button" variant="ghost" size="sm" onClick={() => verwijderUitTabel(i)}>
                        ✕
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Geen tarieventabel in dit document.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {inzetTarieven.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Tarieven toepassen op lopende inzetten ({inzetTarieven.filter((i) => i.toepassen).length}/{inzetTarieven.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-xs text-muted-foreground">
              Lopende inzetten op dit contract en de onderliggende contracten. Het voorgestelde tarief is gekozen op functie of, als die ontbreekt, op het dichtstbijzijnde hogere
              tarief, en is inclusief toeslag tenzij de inzet zonder toeslag is. Aangevinkte inzetten krijgen het nieuwe tarief (met tariefhistorie); de openstaande indexatie-acties worden afgerond.
            </p>
            {(toeslagKolom || huidigMee) && inzetTarieven.some((it) => kanHuidig(it)) ? (
              <div className="rounded border border-dashed px-2 py-2 text-xs" data-testid="huidig-toeslag">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={huidigMee} onChange={(ev) => zetHuidig(ev.target.checked, huidigToeslag)} />
                    <span>De huidige tarieven staan zonder {naamToeslag} in het systeem: verbeter ook het huidige tarief met</span>
                  </label>
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span className="text-muted-foreground">€</span>
                    <BedragInvoer className="h-7 w-20" wrapperClassName="inline-block" waarde={huidigToeslag} onChange={(n) => zetHuidig(huidigMee, n)} ariaLabel="Toeslag over het huidige tarief" />
                    <span>per uur</span>
                  </span>
                </div>
                <p className="mt-1 text-muted-foreground">
                  Geldt voor aangevinkte inzetten die niet zonder toeslag zijn en waar nog geen opslag op staat: de tariefregel die nu geldt wordt verbeterd, en dit bedrag komt als
                  ‘Waarvan opslag’ op de inzet. Het document noemt alleen de toeslag van het nieuwe jaar; controleer het bedrag voor het huidige jaar.
                </p>
              </div>
            ) : null}
            {inzetTarieven.map((it, i) => {
              const set = (patch: Partial<InzetTariefState>) => setInzetTarieven((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={it.inzetId} className={`flex flex-wrap items-center gap-2 rounded border px-2 py-2 ${it.toepassen ? "" : "opacity-60"}`}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={it.toepassen} onChange={(ev) => set({ toepassen: ev.target.checked, autoUit: false })} />
                  </label>
                  <div className="min-w-56 flex-1">
                    <div className="font-medium">{it.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {it.functie ? `${it.functie} · ` : ""}huidig tarief: {it.huidigTarief !== null ? bedragNl(it.huidigTarief) : "onbekend"}
                      {it.huidigTarief !== null && huidigNa(it) !== it.huidigTarief ? (
                        it.toepassen ? (
                          <span data-testid="huidig-wordt"> → wordt {bedragNl(huidigNa(it)!)} (toeslag erbij)</span>
                        ) : (
                          <span data-testid="huidig-blijft"> · blijft zo zolang deze inzet niet is aangevinkt (aangevinkt wordt het {bedragNl(huidigNa(it)!)})</span>
                        )
                      ) : null}
                    </div>
                  </div>
                  <select
                    value={it.tariefIndex ?? ""}
                    onChange={(ev) => {
                      const idx = ev.target.value === "" ? null : Number(ev.target.value);
                      const t = idx !== null ? tarieven[idx] : null;
                      const bedrag = t ? voorInzet(t, it).bedrag : it.bedrag;
                      set({
                        tariefIndex: idx,
                        bedrag,
                        toeslag: t ? voorInzet(t, it).toeslag : null,
                        functie: t?.functie ?? it.functie,
                        geldigVanaf: t?.geldigVanaf ?? it.geldigVanaf,
                        // Een gekozen tarief wordt toegepast, behalve als het lager is dan het huidige: dat vink je zelf aan.
                        ...(idx !== null ? vinkNaBedrag({ toepassen: true, huidigTarief: huidigNa(it) }, bedrag) : {}),
                      });
                    }}
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                  >
                    <option value="">Handmatig bedrag</option>
                    {tarieven.map((t, idx) => (
                      <option key={idx} value={idx}>
                        {t.functie ?? "Tarief"} · {bedragNl(voorInzet(t, it).bedrag)}
                      </option>
                    ))}
                  </select>
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span className="text-muted-foreground">€</span>
                    <BedragInvoer className="h-8 w-24" wrapperClassName="inline-block" waarde={it.bedrag || null} onChange={(n) => set({ bedrag: n ?? 0, tariefIndex: null, toeslag: null })} ariaLabel="Nieuw tarief" />
                  </span>
                  <Input type="date" className="h-8 w-40" value={it.geldigVanaf ?? ""} onChange={(ev) => set({ geldigVanaf: str(ev.target.value) })} />
                  {toeslagKolom || (it.inzetOpslag ?? 0) > 0 || it.zonderToeslag ? (
                    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="toeslag-regel">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={it.zonderToeslag}
                          onChange={(ev) => {
                            const zonder = ev.target.checked;
                            const t = it.tariefIndex !== null ? tarieven[it.tariefIndex] : null;
                            const v = t ? voorInzet(t, { zonderToeslag: zonder, inzetOpslag: it.inzetOpslag }) : null;
                            // "Zonder toeslag" bepaalt ook of het huidige tarief de toeslag krijgt.
                            const huidig = huidigNa({ ...it, zonderToeslag: zonder });
                            set({ zonderToeslag: zonder, ...(v ? { bedrag: v.bedrag, toeslag: v.toeslag, ...vinkNaBedrag({ ...it, huidigTarief: huidig }, v.bedrag) } : {}) });
                          }}
                        />
                        zonder {toeslagNaam(tarieven.find((t) => t.toeslagToelichting)?.toeslagToelichting ?? it.inzetOpslagToelichting ?? "ICT")} (geen apparatuur)
                      </label>
                      <span>
                        {it.zonderToeslag
                          ? "Het kale tarief."
                          : it.toeslag
                            ? `Inclusief ${bedragNl(it.toeslag)} toeslag.`
                            : it.toeslag === null
                              ? "Handmatig bedrag: vul het tarief in zoals het gefactureerd wordt."
                              : "Geen toeslag bekend voor dit tarief."}
                      </span>
                    </div>
                  ) : null}
                  {it.huidigTarief !== null && it.bedrag < huidigNa(it)! ? (
                    <div className="w-full text-xs font-medium text-amber-800">
                      Let op: lager dan het huidige tarief ({bedragNl(huidigNa(it)!)} → {bedragNl(it.bedrag)}); niet vanzelf aangevinkt. Vink alleen aan als dat klopt.
                    </div>
                  ) : serverTekstTarief(it) ? (
                    <div className="w-full text-xs font-medium text-amber-800" data-testid="verlaging-server">
                      Let op: {serverTekstTarief(it)!.replace(/ Dat gebeurt alleen.*$/, "").replace(/^Het /, "het ")} Daarom is deze regel uitgevinkt. Vink hem alleen weer aan als dat klopt.
                    </div>
                  ) : null}
                  {it.startdatum && it.geldigVanaf && it.geldigVanaf < it.startdatum ? (
                    <div className="w-full text-xs text-amber-800">De inzet start pas op {fmtDateShort(it.startdatum)}: de ingangsdatum wordt begrensd op die startdatum.</div>
                  ) : it.geldigVanaf && it.geldigVanaf > today ? (
                    <div className="w-full text-xs text-muted-foreground">Gaat in op {fmtDateShort(it.geldigVanaf)}: tot dan blijft het huidige tarief gelden (gepland).</div>
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Medewerkers / inzetten ({personen.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {personen.length === 0 ? <p className="text-sm text-muted-foreground">Geen medewerkers herkend. Bij een tarievenbrief is dat normaal.</p> : null}
          {personen.map((p, idx) => {
            const voorstel = proposal.personen[idx];
            const set = (patch: Partial<PersoonState>) => setPersonen((list) => list.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
            return (
              <div key={idx} className={`rounded-md border p-3 ${p.overslaan ? "opacity-50" : ""}`}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">{p.naam}</div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={p.uitDienst ?? false}
                        onChange={(ev) => set({ uitDienst: ev.target.checked, uitDienstOp: ev.target.checked ? (p.uitDienstOp ?? p.einddatum ?? contract.einddatum ?? null) : null })}
                      />{" "}
                      niet meer in dienst
                    </label>
                    {p.uitDienst ? (
                      <Input type="date" className="h-7 w-36 text-xs" value={p.uitDienstOp ?? ""} onChange={(ev) => set({ uitDienstOp: str(ev.target.value) })} />
                    ) : null}
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={p.overslaan} onChange={(ev) => set({ overslaan: ev.target.checked })} /> overslaan
                    </label>
                  </div>
                </div>
                {p.uitDienst ? (
                  <p className="mb-2 text-xs text-amber-800">
                    Deze inzet wordt beëindigd per de uitdienstdatum; ook andere lopende inzetten van deze medewerker worden beëindigd en de medewerker wordt inactief.
                  </p>
                ) : null}
                {voorstel.medewerkerWaarschuwing && (medewerkerKeuze[idx] === "" || (medewerkerKeuze[idx] === voorstel.voorgesteldeMedewerkerId && !voorstel.medewerkerId)) ? (
                  <p className="mb-2 text-xs font-medium text-amber-800">
                    {voorstel.medewerkerWaarschuwing} Kies hieronder een bestaande medewerker of “Nieuwe medewerker”.
                  </p>
                ) : null}
                {voorstel.ambigu && !p.uitDienst ? (
                  <p className="mb-2 text-xs text-amber-800">Deze medewerker heeft meerdere lopende inzetten bij deze klant. Kies hieronder welke bij dit document hoort.</p>
                ) : null}
                <div className="grid gap-3 md:grid-cols-3">
                  <F label="Medewerker">
                    <select
                      value={medewerkerKeuze[idx]}
                      onChange={(ev) => {
                        const v = ev.target.value;
                        setMedewerkerKeuze((l) => l.map((x, i) => (i === idx ? v : x)));
                        set({ medewerkerId: v && v !== NIEUW ? v : null, bestaandeInzetId: null });
                      }}
                      className={`h-9 w-full rounded-md border border-input bg-background px-2 text-sm ${medewerkerKeuze[idx] === "" ? "border-amber-500" : ""}`}
                    >
                      {medewerkerKeuze[idx] === "" ? <option value="">Kies medewerker…</option> : null}
                      <option value={NIEUW}>Nieuwe medewerker: {p.naam}</option>
                      {voorstel.medewerkerKandidaten.map((k) => (
                        <option key={k.id} value={k.id}>
                          ★ {k.label}
                        </option>
                      ))}
                      {options.medewerkers
                        .filter((m) => !voorstel.medewerkerKandidaten.some((k) => k.id === m.id))
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                    </select>
                  </F>
                  <F label="Bestaande inzet bijwerken?">
                    <select value={p.bestaandeInzetId ?? ""} onChange={(ev) => set({ bestaandeInzetId: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                      <option value="">Nieuwe inzet aanmaken</option>
                      {(medewerkerKeuze[idx] && medewerkerKeuze[idx] === voorstel.voorgesteldeMedewerkerId ? voorstel.bestaandeInzetten : []).map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.id === voorstel.bestaandeInzetId ? "★ " : ""}
                          {i.label}
                        </option>
                      ))}
                    </select>
                  </F>
                  <F label="Actiehouder">
                    <select value={p.actiehouderUserId ?? ""} onChange={(ev) => set({ actiehouderUserId: str(ev.target.value) })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                      <option value="">—</option>
                      {options.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  </F>
                  <F label="Functie">
                    <Input value={p.functie ?? ""} onChange={(ev) => set({ functie: str(ev.target.value) })} />
                  </F>
                  <F label="Tarief (€/uur) en geldig vanaf">
                    <div className="flex gap-2">
                      <BedragInvoer className="w-24" wrapperClassName="inline-block" waarde={p.tarief} onChange={(n) => set({ tarief: n })} ariaLabel="Tarief" />
                      <Input type="date" value={p.tariefGeldigVanaf ?? ""} onChange={(ev) => set({ tariefGeldigVanaf: str(ev.target.value) })} />
                    </div>
                    {isVerlaging(idx) ? (
                      <label className="mt-1 flex items-start gap-1 text-xs font-medium text-amber-800">
                        <input type="checkbox" checked={verlagingAkkoord[idx]} onChange={(ev) => setVerlagingAkkoord((l) => l.map((x, i) => (i === idx ? ev.target.checked : x)))} />
                        {lagerDanHuidig(idx) ? (
                          <>
                            Let op: het tarief gaat omlaag van {bedragNl(huidigTariefVan(idx)!)} naar {bedragNl(p.tarief!)}. Vink aan als dat klopt.
                          </>
                        ) : (
                          <span data-testid="verlaging-server">Let op: {(serverTekst(idx) ?? "").replace(/ Dat gebeurt alleen.*$/, "").replace(/^Het /, "het ")} Vink aan als dat klopt.</span>
                        )}
                      </label>
                    ) : null}
                    {voorstel.tariefHistorie.length > 1 ? (
                      <details className="mt-1 text-xs text-muted-foreground">
                        <summary className="cursor-pointer">
                          Tariefhistorie in het document ({voorstel.tariefHistorie.length} regels)
                          <label className="ml-2 inline-flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={(p.tariefHistorie ?? []).length > 0}
                              onChange={(ev) => set({ tariefHistorie: ev.target.checked ? voorstel.tariefHistorie : [] })}
                            />
                            overnemen
                          </label>
                        </summary>
                        <ul className="mt-1 space-y-0.5">
                          {voorstel.tariefHistorie.map((h, i) => (
                            <li key={i} className={h.geldigVanaf > today ? "text-amber-800" : ""}>
                              vanaf {fmtDateShort(h.geldigVanaf)}: {bedragNl(h.bedrag)}
                              {h.toelichting ? ` · ${h.toelichting}` : ""}
                              {h.geldigVanaf > today ? " (gaat later in)" : ""}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </F>
                  <F label="Omvang">
                    <Input value={p.inzetOmvang ?? ""} onChange={(ev) => set({ inzetOmvang: str(ev.target.value) })} />
                  </F>
                  <F label="Start">
                    <Input type="date" value={p.startdatum ?? ""} onChange={(ev) => set({ startdatum: str(ev.target.value) })} />
                  </F>
                  <F label="Soort einde">
                    <select value={p.einddatumType} onChange={(ev) => set({ einddatumType: ev.target.value as PersoonState["einddatumType"] })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                      {Object.entries(EINDDATUM_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </F>
                  <F label="Einddatum">
                    <EinddatumVeld soort={p.einddatumType} waarde={p.einddatum} onChange={(v) => set({ einddatum: v })} />
                  </F>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {contacten.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Contactpersonen toevoegen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {contacten.map((c, i) => (
              <label key={i} className="flex items-center gap-2">
                <input type="checkbox" checked={c.include} onChange={(ev) => setContacten((l) => l.map((x, j) => (j === i ? { ...x, include: ev.target.checked } : x)))} />
                <span className="font-medium">{c.naam}</span>
                <span className="text-muted-foreground">{[c.rol, c.email, c.telefoon].filter(Boolean).join(" · ")}</span>
              </label>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center gap-3">
        {keuzeOpen ? <span className="text-sm text-amber-800">Kies eerst bij elke medewerker wie het is (bestaand of nieuw).</span> : null}
        {verlagingOpen ? (
          <span className="text-sm text-amber-800">
            {verlagingenOpen === 1 ? "Bevestig eerst de tariefverlaging hierboven." : `Bevestig eerst de ${verlagingenOpen} tariefverlagingen hierboven.`}
          </span>
        ) : null}
        {momentFout ? <span className="text-sm text-amber-800">Controleer de dag en maand bij de indexatie (zie de melding bij het veld).</span> : null}
        <Button onClick={submit} disabled={pending || alreadyApproved || !contract.nummer || keuzeOpen || verlagingOpen || momentFout}>
          {pending ? "Bezig…" : alreadyApproved ? "Al afgehandeld" : "Goedkeuren: contract en inzetten opslaan"}
        </Button>
        {result ? (
          <span className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
            {result.message}
            {result.ok && result.contractId ? (
              <>
                {" "}
                <a href={`/contracten/${result.contractId}`} className="underline">
                  Naar contract
                </a>
              </>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
