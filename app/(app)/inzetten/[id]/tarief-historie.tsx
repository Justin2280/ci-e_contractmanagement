"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtBedragInvoer, fmtDateShort, fmtMoney, parseBedrag } from "@/lib/format";
import { TARIEF_REDEN_LABELS, label } from "@/lib/labels";
import type { TariefRegel } from "@/lib/queries/inzetten";
import { trekTariefIn, verbeterTarief } from "../actions";

/**
 * Tariefhistorie op de inzetpagina (B1): per regel datum, bedrag, reden en bron; de regel die nu geldt is gemarkeerd en
 * geplande regels staan apart. Een typefout is te herstellen met "Verbeteren"; een gepland tarief kan worden
 * ingetrokken. De enige regel kan niet weg.
 */
export function TariefHistorie({ inzetId, regels, today }: { inzetId: string; regels: TariefRegel[]; today: string }) {
  const [bewerk, setBewerk] = useState<TariefRegel | null>(null);
  const gepland = regels.filter((r) => r.stand === "gepland");
  const rest = regels.filter((r) => r.stand !== "gepland").reverse();
  const enige = regels.length === 1;
  if (!regels.length) return <p className="text-sm text-muted-foreground">Nog geen historie. Leg een tarief vast met ‘Tarief wijzigen’.</p>;
  return (
    <div className="space-y-4 text-sm">
      {gepland.length ? (
        <section className="space-y-2" aria-label="Gepland">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Gepland</h3>
          <ul className="space-y-2">
            {gepland.map((r) => (
              <Regel key={r.id} regel={r} inzetId={inzetId} onVerbeter={() => setBewerk(r)} kanIntrekken={!enige} today={today} />
            ))}
          </ul>
        </section>
      ) : null}
      <section className="space-y-2" aria-label="Historie">
        {gepland.length ? <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Geldt nu en eerder</h3> : null}
        <ul className="space-y-2">
          {rest.map((r) => (
            <Regel key={r.id} regel={r} inzetId={inzetId} onVerbeter={() => setBewerk(r)} kanIntrekken={false} today={today} />
          ))}
        </ul>
      </section>
      {bewerk ? <VerbeterVenster key={bewerk.id} inzetId={inzetId} regel={bewerk} sluit={() => setBewerk(null)} /> : null}
    </div>
  );
}

/** De bron zoals mensen hem lezen: zonder interne kenmerken ("e-mail 9a89ea99-…" wordt "e-mail"). */
const bronTekst = (bron: string) => bron.replace(/\s*[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "");

function Regel({ regel: r, inzetId, onVerbeter, kanIntrekken, today }: { regel: TariefRegel; inzetId: string; onVerbeter: () => void; kanIntrekken: boolean; today: string }) {
  const [pending, start] = useTransition();
  const [vraag, setVraag] = useState(false);
  return (
    <li className={`rounded-md border px-3 py-2 ${r.stand === "geldt" ? "border-emerald-300 bg-emerald-50/60" : r.stand === "gepland" ? "border-sky-200 bg-sky-50/60" : ""}`} data-testid="tariefregel">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="tabular-nums">{fmtDateShort(r.geldigVanaf)}</span>
          <span className="font-medium tabular-nums">{fmtMoney(r.bedrag)}</span>
          {r.stand === "geldt" ? <span className="rounded bg-emerald-100 px-1.5 text-xs font-medium text-emerald-900">{r.geldigVanaf > today ? "begintarief" : "geldt nu"}</span> : null}
          {r.stand === "gepland" ? <span className="rounded bg-sky-100 px-1.5 text-xs font-medium text-sky-900">gepland</span> : null}
        </div>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={onVerbeter} aria-label={`Verbeteren: ${fmtMoney(r.bedrag)} per ${fmtDateShort(r.geldigVanaf)}`}>
            Verbeteren
          </Button>
          {kanIntrekken ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-destructive" disabled={pending} onClick={() => setVraag(true)}>
              Intrekken
            </Button>
          ) : null}
        </div>
      </div>
      <div className="text-xs text-muted-foreground">
        {label(TARIEF_REDEN_LABELS, r.reden)}
        {r.bron ? ` · ${bronTekst(r.bron)}` : ""}
      </div>
      {kanIntrekken ? (
        <Dialog open={vraag} onOpenChange={setVraag}>
          <DialogContent showCloseButton={false} className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Gepland tarief intrekken?</DialogTitle>
              <DialogDescription>
                {fmtMoney(r.bedrag)} vanaf {fmtDateShort(r.geldigVanaf)} gaat dan niet in. Het huidige tarief blijft gelden.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Annuleren</DialogClose>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await trekTariefIn({ inzetId, regelId: r.id });
                    setVraag(false);
                    if (res.ok) toast.success(res.message);
                    else toast.error(res.message);
                  })
                }
              >
                Ja, intrekken
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </li>
  );
}

function VerbeterVenster({ inzetId, regel, sluit }: { inzetId: string; regel: TariefRegel; sluit: () => void }) {
  const [bedrag, setBedrag] = useState(fmtBedragInvoer(regel.bedrag));
  const [datum, setDatum] = useState(regel.geldigVanaf);
  const [omlaag, setOmlaag] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = parseBedrag(bedrag);
  const lager = n !== null && Number.isFinite(n) && n > 0 && n < Number(regel.bedrag);

  function verstuur(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const r = await verbeterTarief(null, fd);
      if (r?.ok) {
        toast.success(r.message ?? "Verbeterd.");
        sluit();
      } else setFout(r?.message ?? "Verbeteren mislukt.");
    });
  }

  return (
    <Dialog open onOpenChange={(o) => (o ? null : sluit())}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tariefregel verbeteren</DialogTitle>
          <DialogDescription>
            Nu: {fmtMoney(regel.bedrag)} per {fmtDateShort(regel.geldigVanaf)} ({label(TARIEF_REDEN_LABELS, regel.reden).toLowerCase()}). Herstel een typefout in het bedrag of de datum.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={verstuur} className="space-y-3" noValidate>
          <input type="hidden" name="inzetId" value={inzetId} />
          <input type="hidden" name="regelId" value={regel.id} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="vb-bedrag" className="text-xs text-muted-foreground">
                Bedrag (€)
              </Label>
              <Input id="vb-bedrag" name="bedrag" inputMode="decimal" value={bedrag} onChange={(e) => setBedrag(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vb-datum" className="text-xs text-muted-foreground">
                Datum
              </Label>
              <Input id="vb-datum" name="geldigVanaf" type="date" value={datum} onChange={(e) => setDatum(e.target.value)} />
            </div>
          </div>
          {lager ? (
            <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm font-medium text-amber-900">
              <input type="checkbox" name="verlagingAkkoord" checked={omlaag} onChange={(e) => setOmlaag(e.target.checked)} className="mt-0.5" />
              <span>
                Ja, het tarief gaat omlaag (van {fmtMoney(regel.bedrag)} naar {fmtMoney(n)}).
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
              {pending ? "Bezig…" : "Verbetering opslaan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
