"use client";

import { useState, useTransition } from "react";
import { bedragNl } from "@/lib/rules/tekst";
import { useRouter } from "next/navigation";
import type { InzetafspraakProposal } from "@/lib/review/inzetafspraak-proposal";
import type { ApplyInzetafspraakPayload } from "@/lib/review/apply-inzetafspraak";
import { applyInzetafspraakAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EINDDATUM_TYPE_LABELS } from "@/lib/labels";
import { BedragInvoer, EinddatumVeld } from "./velden";

const NIEUW = "__nieuw__";

interface Option {
  id: string;
  label: string;
}

type Persoon = ApplyInzetafspraakPayload["personen"][number];

const SOORT_LABELS: Record<ApplyInzetafspraakPayload["verwachtContractSoort"], string> = {
  nadere_overeenkomst: "Nadere overeenkomst (NOVK)",
  overeenkomst_van_opdracht: "Overeenkomst van opdracht",
  inhuur: "Werkopdracht via broker",
  overig: "Overig",
};

export function InzetafspraakPanel({
  emailId,
  proposal,
  options,
  alreadyApplied,
}: {
  emailId: string;
  proposal: InzetafspraakProposal;
  options: { klanten: Option[]; medewerkers: Option[]; users: Option[] };
  alreadyApplied: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [klantId, setKlantId] = useState<string | null>(proposal.klantId);
  const [nieuweKlantNaam, setNieuweKlantNaam] = useState(proposal.afspraak.opdrachtgever ?? "");
  const [project, setProject] = useState(proposal.afspraak.project);
  const [contactToevoegen, setContactToevoegen] = useState(Boolean(proposal.afzender.email) && !proposal.afzender.alBekend);
  const [soort, setSoort] = useState<ApplyInzetafspraakPayload["verwachtContractSoort"]>(proposal.afspraak.verwachtContractSoort);
  const [actiehouderUserId, setActiehouderUserId] = useState<string | null>(options.users[0]?.id ?? null);
  const [personen, setPersonen] = useState<Persoon[]>(
    proposal.personen.map((p) => ({
      naam: p.naam,
      medewerkerId: p.medewerkerId,
      bestaandeInzetId: p.bestaandeInzetId,
      functie: p.functie,
      startdatum: p.startdatum,
      startdatumVoorlopig: p.startdatumVoorlopig,
      einddatum: p.einddatum,
      einddatumType: p.einddatumType as Persoon["einddatumType"],
      inzetOmvang: p.inzetOmvang,
      tarief: p.totaalTarief,
      opslag: p.opslag,
      opslagToelichting: p.opslagToelichting,
      overslaan: false,
    })),
  );
  // Medewerkerkeuze: id, NIEUW of "" (nog niet gekozen; alleen de achternaam kwam overeen) (B-065).
  const [medewerkerKeuze, setMedewerkerKeuze] = useState<string[]>(proposal.personen.map((p) => p.medewerkerId ?? (p.medewerkerKeuzeNodig ? "" : NIEUW)));
  const keuzeOpen = personen.some((p, i) => !p.overslaan && medewerkerKeuze[i] === "");
  // Een lager tarief dan dat van de gekozen bestaande inzet vraagt een uitdrukkelijk vinkje; de server weigert het anders (B1).
  const [verlagingAkkoord, setVerlagingAkkoord] = useState<boolean[]>(proposal.personen.map(() => false));
  const huidigTariefVan = (idx: number) => proposal.personen[idx].bestaandeInzetten.find((i) => i.id === personen[idx].bestaandeInzetId)?.huidigTarief ?? null;
  // De server kan een verlaging weigeren die hier niet te zien is (bv. lager dan een tarief dat al gepland staat): dan
  // komt het vinkje er alsnog, zolang de invoer hetzelfde blijft.
  const [serverVerlaging, setServerVerlaging] = useState<Record<number, { sleutel: string; tekst: string }>>({});
  const sleutelVan = (idx: number) => [personen[idx].bestaandeInzetId, personen[idx].tarief, personen[idx].startdatum].join("|");
  const serverTekst = (idx: number) => (serverVerlaging[idx]?.sleutel === sleutelVan(idx) ? serverVerlaging[idx].tekst : null);
  const lagerDanHuidig = (idx: number) => {
    const h = huidigTariefVan(idx);
    const p = personen[idx];
    return h !== null && p.tarief !== null && p.tarief < h;
  };
  const isVerlaging = (idx: number) => !personen[idx].overslaan && (lagerDanHuidig(idx) || serverTekst(idx) !== null);
  const verlagingenOpen = personen.filter((_, i) => isVerlaging(i) && !verlagingAkkoord[i]).length;
  const str = (v: string) => (v.trim() === "" ? null : v);
  const select = "h-8 w-full rounded-md border border-input bg-background px-2 text-xs";

  function submit() {
    const payload: ApplyInzetafspraakPayload = {
      emailId,
      klantId,
      nieuweKlantNaam: klantId ? null : str(nieuweKlantNaam),
      project,
      contactpersoon: proposal.afzender.email
        ? { toevoegen: contactToevoegen, naam: proposal.afzender.naam ?? proposal.afzender.email, email: proposal.afzender.email, rol: "Inhuur/coördinatie" }
        : null,
      contractVolgtTekst: proposal.afspraak.contractVolgtTekst,
      verwachtContractSoort: soort,
      actiehouderUserId,
      personen: personen.map((p, i) => ({ ...p, medewerkerId: medewerkerKeuze[i] && medewerkerKeuze[i] !== NIEUW ? medewerkerKeuze[i] : null, verlagingAkkoord: isVerlaging(i) && verlagingAkkoord[i] })),
    };
    startTransition(async () => {
      const r = await applyInzetafspraakAction(payload);
      setResult(r ?? { ok: false, message: "Geen antwoord" });
      const v = r?.verlaging;
      if (v?.soort === "persoon") {
        setServerVerlaging((m) => ({ ...m, [v.index]: { sleutel: sleutelVan(v.index), tekst: r?.message ?? "" } }));
        setVerlagingAkkoord((l) => l.map((x, i) => (i === v.index ? false : x)));
      }
      if (r?.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {proposal.parseFout ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">De mail kon niet helemaal worden gelezen ({proposal.parseFout}); controleer het voorstel extra goed.</div>
      ) : null}

      <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
        De inzet is per e-mail afgesproken; het contract volgt nog. De inzetten worden aangemaakt met status <strong>Contract afwachten</strong> en zonder contractnummer, met een
        actie om de overeenkomst op te vragen. Zodra het contract binnenkomt kun je het bij de beoordeling aan deze inzet koppelen.
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Afspraak</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{proposal.afspraak.samenvatting}</p>
          {proposal.afspraak.contractVolgtTekst ? (
            <p className="rounded-md bg-muted/50 p-2 italic">“{proposal.afspraak.contractVolgtTekst}”</p>
          ) : null}
          {proposal.afspraak.openpunten.length ? (
            <div>
              <div className="text-xs text-muted-foreground">Nog uit te zoeken</div>
              <ul className="list-disc pl-5">
                {proposal.afspraak.openpunten.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {proposal.afspraak.afspraken.length ? (
            <div>
              <div className="text-xs text-muted-foreground">Overige afspraken</div>
              <ul className="list-disc pl-5">
                {proposal.afspraak.afspraken.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {proposal.afspraak.onzekerheden.length ? (
            <ul className="list-disc rounded-md bg-amber-50 p-2 pl-6 text-amber-900">
              {proposal.afspraak.onzekerheden.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              Klant (herkend: {proposal.afspraak.opdrachtgever ?? "onbekend"})
              <select value={klantId ?? ""} onChange={(ev) => setKlantId(str(ev.target.value))} className={select}>
                <option value="">Nieuwe klant aanmaken</option>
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
              {!klantId ? <Input className="mt-1 h-8 text-xs" value={nieuweKlantNaam} onChange={(ev) => setNieuweKlantNaam(ev.target.value)} placeholder="Naam nieuwe klant" /> : null}
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Project
              <Input className="h-8 text-xs" value={project.naam ?? ""} onChange={(ev) => setProject({ ...project, naam: str(ev.target.value) })} />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Welk contract volgt er?
              <select value={soort} onChange={(ev) => setSoort(ev.target.value as ApplyInzetafspraakPayload["verwachtContractSoort"])} className={select}>
                {Object.entries(SOORT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Actiehouder
              <select value={actiehouderUserId ?? ""} onChange={(ev) => setActiehouderUserId(str(ev.target.value))} className={select}>
                <option value="">—</option>
                {options.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </label>
            {proposal.afzender.email ? (
              <label className="flex items-center gap-2 self-end text-xs text-muted-foreground md:col-span-2">
                <input type="checkbox" checked={contactToevoegen} onChange={(ev) => setContactToevoegen(ev.target.checked)} disabled={proposal.afzender.alBekend} />
                {proposal.afzender.alBekend
                  ? "Afzender is al contactpersoon"
                  : `Afzender ${proposal.afzender.naam ?? ""} <${proposal.afzender.email}> als contactpersoon toevoegen en aan de inzet koppelen`}
              </label>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Inzetten ({personen.filter((p) => !p.overslaan).length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {personen.map((p, idx) => {
            const v = proposal.personen[idx];
            const set = (patch: Partial<Persoon>) => setPersonen((l) => l.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
            return (
              <div key={idx} className={`rounded-md border p-3 ${p.overslaan ? "opacity-50" : ""}`}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">{p.naam}</div>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={p.overslaan} onChange={(ev) => set({ overslaan: ev.target.checked })} /> overslaan
                  </label>
                </div>
                {v.waarschuwing ? <p className="mb-2 text-xs text-amber-800">{v.waarschuwing}</p> : null}
                <div className="grid gap-3 md:grid-cols-3">
                  <F label="Medewerker">
                    <select
                      value={medewerkerKeuze[idx]}
                      onChange={(ev) => {
                        const k = ev.target.value;
                        setMedewerkerKeuze((l) => l.map((x, i) => (i === idx ? k : x)));
                        set({ medewerkerId: k && k !== NIEUW ? k : null, bestaandeInzetId: null });
                      }}
                      className={`${select} ${medewerkerKeuze[idx] === "" ? "border-amber-500" : ""}`}
                    >
                      {medewerkerKeuze[idx] === "" ? <option value="">Kies medewerker…</option> : null}
                      <option value={NIEUW}>Nieuwe medewerker: {p.naam}</option>
                      {v.medewerkerKandidaten.map((k) => (
                        <option key={k.id} value={k.id}>
                          ★ {k.label}
                        </option>
                      ))}
                      {options.medewerkers
                        .filter((m) => !v.medewerkerKandidaten.some((k) => k.id === m.id))
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                    </select>
                  </F>
                  <F label="Nieuwe inzet of bestaande bijwerken">
                    <select value={p.bestaandeInzetId ?? ""} onChange={(ev) => set({ bestaandeInzetId: str(ev.target.value) })} className={select}>
                      <option value="">Nieuwe inzet aanmaken</option>
                      {(medewerkerKeuze[idx] && medewerkerKeuze[idx] === v.voorgesteldeMedewerkerId ? v.bestaandeInzetten : []).map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.id === v.bestaandeInzetId ? "★ " : ""}
                          {i.label}
                        </option>
                      ))}
                    </select>
                  </F>
                  <F label="Functie">
                    <Input className="h-8 text-xs" value={p.functie ?? ""} onChange={(ev) => set({ functie: str(ev.target.value) })} />
                  </F>
                  <F label="Startdatum">
                    <Input type="date" className="h-8 text-xs" value={p.startdatum ?? ""} onChange={(ev) => set({ startdatum: str(ev.target.value) })} />
                    <label className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <input type="checkbox" checked={p.startdatumVoorlopig} onChange={(ev) => set({ startdatumVoorlopig: ev.target.checked })} /> nog niet definitief
                    </label>
                  </F>
                  <F label="Soort einde">
                    <select value={p.einddatumType} onChange={(ev) => set({ einddatumType: ev.target.value as Persoon["einddatumType"] })} className={select}>
                      {Object.entries(EINDDATUM_TYPE_LABELS).map(([k, val]) => (
                        <option key={k} value={k}>
                          {val}
                        </option>
                      ))}
                    </select>
                  </F>
                  <F label="Einddatum">
                    <EinddatumVeld klein soort={p.einddatumType} waarde={p.einddatum} onChange={(v) => set({ einddatum: v })} />
                  </F>
                  <F label="Tarief per uur (incl. opslag)">
                    <BedragInvoer className="h-8 text-xs" waarde={p.tarief} onChange={(n) => set({ tarief: n })} ariaLabel="Tarief per uur" />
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
                    {v.basisTarief !== null && v.opslag ? (
                      <p className="text-xs text-muted-foreground">
                        {bedragNl(v.basisTarief)} + {bedragNl(v.opslag)} {v.opslagToelichting ?? "opslag"}
                      </p>
                    ) : null}
                  </F>
                  <F label="Waarvan opslag">
                    <div className="flex gap-2">
                      <BedragInvoer className="h-8 w-20 text-xs" wrapperClassName="inline-block" waarde={p.opslag} onChange={(n) => set({ opslag: n })} ariaLabel="Opslag" />
                      <Input className="h-8 text-xs" value={p.opslagToelichting ?? ""} onChange={(ev) => set({ opslagToelichting: str(ev.target.value) })} placeholder="bv. ICT" />
                    </div>
                  </F>
                  <F label="Omvang">
                    <Input className="h-8 text-xs" value={p.inzetOmvang ?? ""} onChange={(ev) => set({ inzetOmvang: str(ev.target.value) })} />
                  </F>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        {keuzeOpen ? <span className="text-sm text-amber-800">Kies eerst bij elke medewerker wie het is (bestaand of nieuw).</span> : null}
        {verlagingenOpen ? <span className="text-sm text-amber-800">Bevestig eerst de tariefverlaging hierboven.</span> : null}
        <Button onClick={submit} disabled={pending || alreadyApplied || keuzeOpen || verlagingenOpen > 0 || !personen.some((p) => !p.overslaan)}>
          {pending ? "Bezig…" : alreadyApplied ? "Al afgehandeld" : "Goedkeuren: inzet aanmaken, contract afwachten"}
        </Button>
        {result ? <span className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{result.message}</span> : null}
      </div>
    </div>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
