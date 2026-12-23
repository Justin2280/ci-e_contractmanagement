"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDateShort, fmtMoney, parseBedrag } from "@/lib/format";
import { tariefOpDatum } from "@/lib/inzetten/tarief-stand";
import type { TariefOverzicht, TariefRegel } from "@/lib/queries/inzetten";
import type { ToeslagStand } from "@/lib/inzetten/toeslag-db";
import { wijzigTarief, zetToeslag } from "../actions";
import { TariefNalopenKnoppen } from "../tarief-nalopen-knoppen";

/**
 * Vinkje "Zonder ICT-toeslag (geen apparatuur)". Het tarief op de inzet is één bedrag: standaard inclusief toeslag, met
 * het vinkje aan het kale tarief. Omzetten toont eerst wat er met het tarief gebeurt en legt het dan vast via de
 * tariefhistorie.
 */
function ToeslagKeuze({ inzetId, today, toeslag, tarief }: { inzetId: string; today: string; toeslag: ToeslagStand; tarief: string | null }) {
  const router = useRouter();
  const [keuze, setKeuze] = useState<boolean | null>(null);
  const [per, setPer] = useState(today);
  const [bezig, start] = useTransition();
  const bekend = toeslag.bedrag !== null;
  const nieuw = bekend && tarief !== null && keuze !== null ? Number(tarief) + (keuze ? -toeslag.bedrag! : toeslag.bedrag!) : null;
  const leg = () =>
    start(async () => {
      const r = await zetToeslag({ inzetId, zonder: keuze!, per });
      if (r.ok) {
        toast.success(r.message);
        setKeuze(null);
        router.refresh();
      } else toast.error(r.message);
    });
  return (
    <div className="space-y-2 text-sm" data-testid="toeslag-keuze">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={keuze ?? toeslag.zonder} disabled={!bekend || bezig} onChange={(e) => setKeuze(e.target.checked === toeslag.zonder ? null : e.target.checked)} />
        <span>
          Zonder {toeslag.naam} <span className="text-muted-foreground">(geen apparatuur van CI-Engineers)</span>
        </span>
      </label>
      {!bekend ? (
        <p className="text-xs text-muted-foreground">De hoogte van de toeslag is niet bekend. Wijzig het tarief met ‘Tarief wijzigen’ als de toeslag weer geldt.</p>
      ) : keuze === null ? (
        <p className="text-xs text-muted-foreground">
          {toeslag.zonder ? `Het tarief is zonder ${toeslag.naam} (${fmtMoney(toeslag.bedrag!)} per uur).` : `Het tarief is inclusief ${fmtMoney(toeslag.bedrag!)} ${toeslag.naam}.`}
        </p>
      ) : (
        <div className="space-y-2 rounded-md border border-sky-200 bg-sky-50/60 p-3" data-testid="toeslag-bevestigen">
          <p>
            {nieuw !== null
              ? `Het tarief wordt ${fmtMoney(nieuw)} per uur (nu ${fmtMoney(tarief!)}): ${fmtMoney(toeslag.bedrag!)} ${toeslag.naam} ${keuze ? "eraf" : "erbij"}. Een tarief dat al gepland staat gaat mee.`
              : `De inzet wordt ${keuze ? "zonder" : "met"} ${toeslag.naam}.`}
          </p>
          {per && per < today ? (
            <p className="text-xs text-amber-800" data-testid="toeslag-terugwerkend">
              Let op: dit past het tarief met terugwerkende kracht aan, vanaf {fmtDateShort(per)} (of vanaf de start van de inzet als die later is).
            </p>
          ) : per > today ? (
            <p className="text-xs text-amber-800">Kies vandaag of een eerdere datum. Gaat het pas later in, leg het dan op die dag vast.</p>
          ) : null}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="toeslag-per" className="text-xs">
                Per
              </Label>
              <Input id="toeslag-per" type="date" className="h-8 w-40" max={today} value={per} onChange={(e) => setPer(e.target.value)} />
            </div>
            <Button type="button" size="sm" disabled={bezig || !per || per > today} onClick={leg}>
              {bezig ? "Bezig…" : "Vastleggen"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={bezig} onClick={() => setKeuze(null)}>
              Annuleren
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Redenen in gewone woorden; opgeslagen als indexatie / verlenging / handmatig. */
export const TARIEF_REDEN_KEUZES = [
  { waarde: "indexatie", label: "Indexatie (jaarlijkse verhoging)" },
  { waarde: "verlenging", label: "Verlenging of nieuwe afspraak" },
  { waarde: "handmatig", label: "Correctie of andere reden" },
] as const;

/** Regels in volgorde, met een volgnummer als "aangemaakt" zodat de rekenregels dezelfde volgorde houden. */
export const alsRijen = (regels: TariefRegel[]) => regels.map((r, i) => ({ ...r, createdAt: new Date(i) }));

/**
 * Het tarief op de inzetpagina (B1): als tekst ("€ 101,00 per uur sinds 01-01-2025"), een gepland tarief eronder, een
 * waarschuwing als het tarief niet klopt met de historie, en de knop "Tarief wijzigen". Het formulier heeft geen
 * tariefveld meer: dit is de enige weg om het tarief te wijzigen.
 */
export function TariefBlok({ inzetId, wie, today, overzicht, toeslag }: { inzetId: string; wie: string; today: string; overzicht: TariefOverzicht; toeslag?: ToeslagStand | null }) {
  const [open, setOpen] = useState(false);
  const { kopie, regels, afwijking } = overzicht;
  const gepland = regels.filter((r) => r.stand === "gepland");
  const geldt = regels.find((r) => r.stand === "geldt");
  return (
    <div className="space-y-2" data-testid="tarief-blok">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs text-muted-foreground">Uurtarief</div>
          <div className="text-base font-medium tabular-nums" data-testid="tarief-tekst">
            {kopie.bedrag === null ? (
              <span className="text-muted-foreground">Nog geen tarief</span>
            ) : (
              <>
                {fmtMoney(kopie.bedrag)} per uur
                {kopie.geldigVanaf ? <span className="font-normal text-muted-foreground"> {kopie.geldigVanaf > today ? "vanaf" : "sinds"} {fmtDateShort(kopie.geldigVanaf)}</span> : null}
              </>
            )}
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          Tarief wijzigen
        </Button>
      </div>
      {toeslag && (toeslag.bedrag !== null || toeslag.zonder) ? <ToeslagKeuze inzetId={inzetId} today={today} toeslag={toeslag} tarief={kopie.bedrag} /> : null}
      {gepland.map((g) => (
        <p key={g.id} className="text-sm text-sky-900" data-testid="tarief-gepland">
          Gepland: vanaf {fmtDateShort(g.geldigVanaf)}: {fmtMoney(g.bedrag)}
          {g.id === gepland[0].id && geldt ? <span className="text-muted-foreground"> (tot dan {fmtMoney(geldt.bedrag)})</span> : null}
        </p>
      ))}
      {afwijking ? (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert" data-testid="tarief-afwijking">
          <p className="flex gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Dit tarief klopt niet met de historie.{" "}
              {afwijking.verwacht
                ? `Volgens de historie geldt ${fmtMoney(afwijking.verwacht.bedrag)} sinds ${fmtDateShort(afwijking.verwacht.geldigVanaf)}.`
                : "Er is geen historie en geen datum om het tarief aan te hangen."}{" "}
              Facturen gebruiken {fmtMoney(kopie.bedrag)}. Kies welke klopt; er verandert niets tot je kiest.
            </span>
          </p>
          <TariefNalopenKnoppen inzetId={inzetId} wie={wie} kopie={afwijking.kopie} verwacht={afwijking.verwacht} kopieKloptPer={afwijking.kopieKloptPer} />
        </div>
      ) : null}
      <TariefWijzigenVenster open={open} setOpen={setOpen} inzetId={inzetId} today={today} overzicht={overzicht} />
    </div>
  );
}

function TariefWijzigenVenster({ open, setOpen, inzetId, today, overzicht }: { open: boolean; setOpen: (o: boolean) => void; inzetId: string; today: string; overzicht: TariefOverzicht }) {
  const [bedrag, setBedrag] = useState("");
  const [datum, setDatum] = useState(today);
  const [reden, setReden] = useState<string>("indexatie");
  const [toelichting, setToelichting] = useState("");
  const [omlaag, setOmlaag] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [serverVerlaging, setServerVerlaging] = useState(false);
  const [pending, start] = useTransition();
  const rijen = useMemo(() => alsRijen(overzicht.regels), [overzicht.regels]);

  const n = parseBedrag(bedrag);
  const geldigBedrag = n !== null && Number.isFinite(n) && n > 0;
  // Wat er gebeurt, al tijdens het typen: begrensd op de start, gepland, verbetering van een regel, of een verlaging.
  const start_ = overzicht.startdatum;
  const ingang = start_ && datum && datum < start_ ? start_ : datum;
  const vorig = ingang ? tariefOpDatum(rijen, start_, ingang) : null;
  const lager = geldigBedrag && vorig !== null && n! < Number(vorig);
  const zelfde = overzicht.regels.filter((r) => r.geldigVanaf === ingang).pop();
  const verlagingNodig = lager || serverVerlaging;

  function reset() {
    setBedrag("");
    setDatum(today);
    setReden("indexatie");
    setToelichting("");
    setOmlaag(false);
    setFout(null);
    setServerVerlaging(false);
  }

  function verstuur(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await wijzigTarief(null, fd);
      if (r?.ok) {
        toast.success(r.message ?? "Vastgelegd.");
        setOpen(false);
        reset();
      } else {
        setFout(r?.message ?? "Tarief wijzigen mislukt.");
        if (r?.verlaging) setServerVerlaging(true);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tarief wijzigen</DialogTitle>
          <DialogDescription>
            Nu: {overzicht.kopie.bedrag === null ? "nog geen tarief" : `${fmtMoney(overzicht.kopie.bedrag)} per uur`}. Het nieuwe tarief komt in de tariefhistorie en geldt vanaf de ingangsdatum.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={verstuur} className="space-y-3" noValidate>
          <input type="hidden" name="inzetId" value={inzetId} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="tw-bedrag" className="text-xs text-muted-foreground">
                Nieuw tarief (€ per uur)
              </Label>
              <Input id="tw-bedrag" name="bedrag" inputMode="decimal" placeholder="bv. 95,50" value={bedrag} onChange={(e) => setBedrag(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tw-datum" className="text-xs text-muted-foreground">
                Ingangsdatum
              </Label>
              <Input id="tw-datum" name="geldigVanaf" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tw-reden" className="text-xs text-muted-foreground">
              Reden
            </Label>
            <select id="tw-reden" name="reden" value={reden} onChange={(e) => setReden(e.target.value)} className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm">
              {TARIEF_REDEN_KEUZES.map((k) => (
                <option key={k.waarde} value={k.waarde}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tw-toelichting" className="text-xs text-muted-foreground">
              Toelichting (niet verplicht)
            </Label>
            <Input id="tw-toelichting" name="toelichting" placeholder="bv. tarievenbrief 2027" value={toelichting} onChange={(e) => setToelichting(e.target.value)} />
          </div>
          <div className="space-y-1 text-xs" aria-live="polite">
            {start_ && datum && datum < start_ ? <p className="text-amber-800">De inzet start pas op {fmtDateShort(start_)}: de ingangsdatum wordt die startdatum.</p> : null}
            {ingang && ingang > today ? (
              <p className="text-muted-foreground">
                Gaat in op {fmtDateShort(ingang)} (gepland). Tot dan blijft {overzicht.kopie.bedrag === null ? "het huidige tarief" : fmtMoney(overzicht.kopie.bedrag)} gelden.
              </p>
            ) : null}
            {zelfde ? (
              <p className="text-muted-foreground">
                Op {fmtDateShort(ingang)} staat al {fmtMoney(zelfde.bedrag)}: die regel wordt verbeterd.
              </p>
            ) : null}
          </div>
          {verlagingNodig ? (
            <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm font-medium text-amber-900">
              <input type="checkbox" name="verlagingAkkoord" checked={omlaag} onChange={(e) => setOmlaag(e.target.checked)} className="mt-0.5" />
              <span>
                Ja, het tarief gaat omlaag{lager ? ` (van ${fmtMoney(vorig)} naar ${fmtMoney(n)})` : ""}.
              </span>
            </label>
          ) : null}
          {fout ? (
            <p role="alert" className="text-sm text-destructive">
              {fout}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Annuleren</DialogClose>
            <Button type="submit" disabled={pending || (lager && !omlaag)}>
              {pending ? "Bezig…" : "Tarief vastleggen"}
            </Button>
          </DialogFooter>
          {lager && !omlaag ? <p className="text-right text-xs text-amber-800">Bevestig eerst dat het tarief omlaag gaat.</p> : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
