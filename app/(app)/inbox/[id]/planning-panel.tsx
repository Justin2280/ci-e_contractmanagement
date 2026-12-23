"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PlanningProposal } from "@/lib/review/planning-proposal";
import type { ApplyPlanningPayload } from "@/lib/review/apply-planning";
import { applyPlanningAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmtDateShort, todayIso } from "@/lib/format";
import { AFSLUITING, AFSLUITKNOP, KEUZE, MELDING, VELD } from "./stijl";

interface Option {
  id: string;
  label: string;
}

type Regel = ApplyPlanningPayload["regels"][number] & { medewerkerId: string | null };

export function PlanningPanel({
  emailId,
  proposal,
  options,
  alreadyApplied,
}: {
  emailId: string;
  proposal: PlanningProposal;
  options: { klanten: Option[]; medewerkers: Option[] };
  alreadyApplied: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);
  const [klantId, setKlantId] = useState<string | null>(proposal.klantId);
  const [contactToevoegen, setContactToevoegen] = useState(Boolean(proposal.afzender.email) && !proposal.afzender.alBekend);
  const [regels, setRegels] = useState<Regel[]>(
    proposal.regels.map((r) => ({
      naam: r.naam,
      medewerkerId: r.medewerkerId,
      inzetId: r.inzetId,
      nieuweEinddatum: r.nieuweEinddatum,
      verlengingZonderDatum: r.verlengingZonderDatum,
      eindIndicatie: r.eindIndicatie,
      toepassen: Boolean(r.inzetId && (r.nieuweEinddatum || r.verlengingZonderDatum)),
    })),
  );
  const str = (v: string) => (v.trim() === "" ? null : v);
  const vandaag = todayIso();

  function submit() {
    const payload: ApplyPlanningPayload = {
      emailId,
      klantId,
      contactpersoon: proposal.afzender.email
        ? { toevoegen: contactToevoegen, naam: proposal.afzender.naam ?? proposal.afzender.email, email: proposal.afzender.email, rol: "Planning" }
        : null,
      regels: regels.map(({ naam, inzetId, nieuweEinddatum, toepassen, verlengingZonderDatum, eindIndicatie }) => ({ naam, inzetId, nieuweEinddatum, toepassen, verlengingZonderDatum, eindIndicatie })),
      addendumGevraagd: proposal.addendumGevraagd,
    };
    startTransition(async () => {
      const r = await applyPlanningAction(payload);
      setResult(r ?? { ok: false, message: "Geen antwoord" });
      if (r?.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {proposal.parseFout ? (
        <div className={MELDING.letOp}>De mail kon niet helemaal worden gelezen ({proposal.parseFout}); controleer het voorstel extra goed.</div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Planning-update</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{proposal.planning.samenvatting}</p>
          {proposal.planning.onzekerheden.length ? (
            <ul className={`${MELDING.letOp} list-disc pl-8`}>
              {proposal.planning.onzekerheden.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          ) : null}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
            <label className={VELD}>
              Klant (herkend: {proposal.planning.opdrachtgever ?? proposal.afzender.email ?? "onbekend"})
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
            {proposal.afzender.email ? (
              <label className="flex min-h-8 items-center gap-2 self-end text-xs text-muted-foreground">
                <input type="checkbox" checked={contactToevoegen} onChange={(ev) => setContactToevoegen(ev.target.checked)} disabled={!klantId || proposal.afzender.alBekend} />
                {proposal.afzender.alBekend ? "Afzender is al contactpersoon" : `Afzender ${proposal.afzender.naam ?? ""} <${proposal.afzender.email}> als contactpersoon toevoegen`}
              </label>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Nieuwe einddata per medewerker ({regels.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Eén blok per medewerker in plaats van een brede tabel: leesbaar op 1400 px en op een telefoon (B-119, 3C-F21). */}
          <div className="divide-y">
            {regels.map((r, idx) => {
              const v = proposal.regels[idx];
              const set = (patch: Partial<Regel>) => setRegels((l) => l.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
              // Bij alleen dezelfde achternaam is niets voorgeselecteerd; kies de medewerker om zijn inzetten te zien (B-065).
              const inzetKeuzes = r.medewerkerId && r.medewerkerId === v.voorgesteldeMedewerkerId ? v.inzetten : [];
              const k = inzetKeuzes.find((i) => i.id === r.inzetId);
              return (
                <div key={idx} className={`space-y-2 py-4 first:pt-0 last:pb-0 ${r.toepassen ? "" : "opacity-60"}`}>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={r.toepassen} onChange={(ev) => set({ toepassen: ev.target.checked })} aria-label={`${v.naam} toepassen`} />
                    <span className="min-w-0">
                      <span className="font-medium">{v.naam}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[v.functie, v.eindWeek ? `t/m ${v.eindWeek.replace(/^(\d{4})-W(\d{1,2})$/, "week $2 van $1")}` : null, v.opmerking].filter(Boolean).join(" · ")}
                      </span>
                      {v.waarschuwing ? <span className="block text-xs text-amber-800">{v.waarschuwing}</span> : null}
                    </span>
                  </label>
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-3 pl-[21px] sm:grid-cols-3">
                    <label className={VELD}>
                      Medewerker
                      <select value={r.medewerkerId ?? ""} onChange={(ev) => set({ medewerkerId: str(ev.target.value), inzetId: null })} className={KEUZE}>
                        <option value="">—</option>
                        {v.medewerkerKandidaten.map((m) => (
                          <option key={m.id} value={m.id}>
                            ★ {m.label}
                          </option>
                        ))}
                        {options.medewerkers
                          .filter((m) => !v.medewerkerKandidaten.some((c) => c.id === m.id))
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className={VELD}>
                      Inzet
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
                        <span className="block">Andere medewerker gekozen: sla op via de inzetpagina, of kies de herkende medewerker.</span>
                      ) : null}
                    </label>
                    <label className={VELD}>
                      Nieuwe einddatum
                      <Input type="date" value={r.nieuweEinddatum ?? ""} onChange={(ev) => set({ nieuweEinddatum: str(ev.target.value) })} />
                      {k?.einddatum ? <span className="block">Nu: {fmtDateShort(k.einddatum)}</span> : null}
                      {r.toepassen && r.nieuweEinddatum && r.nieuweEinddatum < vandaag ? (
                        <span className="block text-amber-800">Ligt in het verleden: de inzet blijft lopend tot je het einde vastlegt.</span>
                      ) : null}
                      {k?.contractEinddatum && r.nieuweEinddatum && k.contractEinddatum < r.nieuweEinddatum ? (
                        <span className="block text-amber-800">Contract loopt tot {fmtDateShort(k.contractEinddatum)}: er komt een actie om een verlenging op te vragen.</span>
                      ) : !r.nieuweEinddatum && r.verlengingZonderDatum ? (
                        <span className="block text-amber-800">Zonder datum: inzet op n.t.b.; actie om het verlengingscontract/addendum te bewaken.</span>
                      ) : proposal.addendumGevraagd && r.nieuweEinddatum ? (
                        <span className="block text-amber-800">Er is om een addendum gevraagd: er komt een actie om dat te bewaken.</span>
                      ) : null}
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className={AFSLUITING}>
        <Button onClick={submit} className={AFSLUITKNOP} disabled={pending || alreadyApplied || !regels.some((r) => r.toepassen)}>
          {pending ? "Bezig…" : alreadyApplied ? "Al afgehandeld" : "Goedkeuren: einddatums bijwerken"}
        </Button>
        {result ? <span className={result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{result.message}</span> : null}
      </div>
    </div>
  );
}
