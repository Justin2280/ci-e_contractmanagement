"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { IndexatieProposal } from "@/lib/review/indexatie-proposal";
import type { ApplyIndexatiePayload } from "@/lib/review/apply-indexatie";
import { applyIndexatieAction } from "../actions";
import { cbsPercentageAction } from "@/app/(app)/acties/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmtAantal, fmtMoney } from "@/lib/format";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AFSLUITING, AFSLUITKNOP, KEUZE, MELDING, VELD } from "./stijl";

interface Option {
  id: string;
  label: string;
}

type Regel = ApplyIndexatiePayload["regels"][number] & { medewerkerId: string | null };

const money = (v: number | null | undefined) => fmtMoney(v);

export function IndexatiePanel({
  emailId,
  proposal,
  options,
  alreadyApplied,
}: {
  emailId: string;
  proposal: IndexatieProposal;
  options: { klanten: Option[]; medewerkers: Option[] };
  alreadyApplied: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [klantId, setKlantId] = useState<string | null>(proposal.klantId);
  const [percentage, setPercentage] = useState(proposal.percentage !== null ? String(proposal.percentage).replace(".", ",") : "");
  const [ingangsdatum, setIngangsdatum] = useState(proposal.ingangsdatum);
  const [akkoordOp, setAkkoordOp] = useState(proposal.extractie.documentDatum ?? "");
  const [cbs, setCbs] = useState<{ ok: boolean; message: string; url: string } | null>(null);
  const [regels, setRegels] = useState<Regel[]>(
    proposal.regels.map((r) => {
      // Een lager tarief dan het huidige wordt niet vanzelf aangevinkt (B-112/B-113).
      const huidigT = r.inzetten.find((i) => i.id === r.inzetId)?.huidigTarief ?? null;
      const lager = huidigT !== null && r.nieuwTarief !== null && r.nieuwTarief < huidigT;
      return { naam: r.naam, medewerkerId: r.medewerkerId, inzetId: r.inzetId, nieuwTarief: r.nieuwTarief, toepassen: Boolean(r.inzetId && r.nieuwTarief !== null) && !lager };
    }),
  );
  const str = (v: string) => (v.trim() === "" ? null : v);
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
  const pct = num(percentage);

  async function haalCbs() {
    const r = await cbsPercentageAction(proposal.jaar, 2);
    setCbs(r);
  }

  function submit() {
    if (pct === null || !Number.isFinite(pct)) {
      setResult({ ok: false, message: "Vul het percentage in" });
      return;
    }
    const payload: ApplyIndexatiePayload = {
      emailId,
      klantId,
      percentage: pct,
      ingangsdatum,
      akkoordOp: str(akkoordOp),
      periodeTmWeek: proposal.periodeTmWeek,
      correcties: proposal.correcties,
      regels: regels.map(({ naam, inzetId, nieuwTarief, toepassen }, idx) => {
        // Een aangevinkte regel met een lager tarief is een bewuste keuze van de beoordelaar; zonder dit past de server hem niet toe.
        const huidigT = proposal.regels[idx]?.inzetten.find((i) => i.id === inzetId)?.huidigTarief ?? null;
        const lager = huidigT !== null && nieuwTarief !== null && nieuwTarief < huidigT;
        return { naam, inzetId, nieuwTarief, toepassen, verlagingAkkoord: toepassen && lager };
      }),
    };
    startTransition(async () => {
      const r = await applyIndexatieAction(payload);
      setResult(r ?? { ok: false, message: "Geen antwoord" });
      if (r?.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {proposal.parseFout ? (
        <div className={MELDING.letOp}>De extractie week af van het verwachte formaat ({proposal.parseFout}).</div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Indexatie-akkoord {proposal.jaar}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{proposal.extractie.samenvatting}</p>
          {proposal.extractie.onzekerheden.length ? (
            <ul className={`${MELDING.letOp} list-disc pl-8`}>
              {proposal.extractie.onzekerheden.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          ) : null}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <label className={VELD}>
              Klant (herkend: {proposal.extractie.opdrachtgever ?? "onbekend"})
              <select value={klantId ?? ""} onChange={(ev) => setKlantId(str(ev.target.value))} className={KEUZE}>
                <option value="">—</option>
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
            </label>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)]">
              <label className={VELD}>
                Percentage
                <Input value={percentage} onChange={(ev) => setPercentage(ev.target.value)} placeholder="3,0" />
              </label>
              <label className={VELD}>
                Ingangsdatum
                <Input type="date" value={ingangsdatum} onChange={(ev) => setIngangsdatum(ev.target.value)} />
              </label>
              <label className={VELD}>
                Akkoord op
                <Input type="date" value={akkoordOp} onChange={(ev) => setAkkoordOp(ev.target.value)} />
              </label>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Button type="button" size="sm" variant="outline" onClick={haalCbs}>
              CBS-percentage {proposal.jaar} controleren
            </Button>
            {cbs ? (
              <span className={cbs.ok ? "text-muted-foreground" : "text-amber-800"}>
                {cbs.message}{" "}
                <a href={cbs.url} target="_blank" rel="noreferrer" className="underline">
                  StatLine
                </a>
              </span>
            ) : null}
          </div>
          {proposal.correcties.length ? (
            <div className="rounded-md border bg-muted/30 px-3 py-2">
              <div className="font-medium">
                Correctie{proposal.periodeTmWeek ? ` t/m ${proposal.periodeTmWeek.replace(/^(\d{4})-W(\d{1,2})$/, "week $2/$1")}` : ""}: {money(proposal.totaalCorrectie)}
              </div>
              <div className="text-xs text-muted-foreground">
                {proposal.correcties.map((c) => `${c.project}: ${money(c.bedrag)}`).join(" · ")}. Na verwerken komt er een actie om deze correctie te factureren.
              </div>
            </div>
          ) : null}
          {proposal.extractie.akkoordDoor ? <div className="text-xs text-muted-foreground">Akkoord/bon van: {proposal.extractie.akkoordDoor}</div> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Nieuwe tarieven per medewerker ({regels.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Vaste kolommen: tekst loopt door op een volgende regel, zodat de keuzelijsten en het tarief in beeld blijven. */}
          <Table className="min-w-[53rem] table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-26">Toepassen</TableHead>
                <TableHead>Op de bon</TableHead>
                <TableHead className="w-50">Medewerker</TableHead>
                <TableHead className="w-40">Inzet</TableHead>
                <TableHead className="w-22">Huidig</TableHead>
                <TableHead className="w-31">Nieuw tarief</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {regels.map((r, idx) => {
                const v = proposal.regels[idx];
                const set = (patch: Partial<Regel>) => setRegels((l) => l.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
                // Alleen inzetten bij de klant van de bon (B-112); bij alleen dezelfde achternaam niets voorgeselecteerd (B-065).
                const inzetKeuzes = r.medewerkerId && r.medewerkerId === v.voorgesteldeMedewerkerId ? v.inzetten.filter((i) => !klantId || i.klantId === klantId) : [];
                const gekozen = inzetKeuzes.find((i) => i.id === r.inzetId);
                return (
                  <TableRow key={idx} className={r.toepassen ? "" : "opacity-60"}>
                    <TableCell className="align-top">
                      <input type="checkbox" className="mt-2.5 block" checked={r.toepassen} onChange={(ev) => set({ toepassen: ev.target.checked })} />
                    </TableCell>
                    <TableCell className="pt-4.5 align-top whitespace-normal">
                      <div className="font-medium">{v.naam}</div>
                      <div className="text-xs text-muted-foreground">
                        {[v.project, v.oudTarief !== null ? `oud ${money(v.oudTarief)}` : null, v.uren !== null ? `${fmtAantal(v.uren)} uur` : null, v.correctieBedrag !== null ? `correctie ${money(v.correctieBedrag)}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      {v.waarschuwing ? <div className="text-xs text-amber-800">{v.waarschuwing}</div> : null}
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <select value={r.medewerkerId ?? ""} onChange={(ev) => set({ medewerkerId: str(ev.target.value), inzetId: null })} className={KEUZE}>
                        <option value="">—</option>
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
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <select value={r.inzetId ?? ""} onChange={(ev) => set({ inzetId: str(ev.target.value) })} className={KEUZE}>
                        <option value="">—</option>
                        {inzetKeuzes.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.id === v.inzetId ? "★ " : ""}
                            {i.label}
                          </option>
                        ))}
                      </select>
                      {r.medewerkerId && r.medewerkerId !== v.voorgesteldeMedewerkerId ? (
                        <div className="mt-1 text-xs text-muted-foreground">Andere medewerker gekozen: kies de herkende medewerker of pas het tarief aan via de inzetpagina.</div>
                      ) : null}
                    </TableCell>
                    <TableCell className="pt-4.5 align-top tabular-nums">{money(gekozen?.huidigTarief)}</TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <Input className="w-24" value={r.nieuwTarief ?? ""} onChange={(ev) => set({ nieuwTarief: num(ev.target.value) })} />
                      {gekozen?.huidigTarief != null && r.nieuwTarief !== null && r.nieuwTarief < gekozen.huidigTarief ? (
                        <div className="mt-1 text-xs font-medium text-amber-800">{r.toepassen ? "Lager dan nu: je verlaagt dit tarief bewust." : "Lager dan nu; niet vanzelf aangevinkt."}</div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className={AFSLUITING}>
        <Button onClick={submit} className={AFSLUITKNOP} disabled={pending || alreadyApplied || !regels.some((r) => r.toepassen)}>
          {pending ? "Bezig…" : alreadyApplied ? "Al afgehandeld" : "Goedkeuren: nieuwe tarieven toepassen"}
        </Button>
        {result ? <span className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{result.message}</span> : null}
      </div>
    </div>
  );
}
