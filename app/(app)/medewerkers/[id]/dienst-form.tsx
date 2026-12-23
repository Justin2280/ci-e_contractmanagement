"use client";

import { useActionState, useRef, useState } from "react";
import { StatusLabel } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDateShort } from "@/lib/format";
import { herstelInDienst, zetUitDienst } from "../actions";
import type { ActionState } from "../../inzetten/actions";
import { uitDienstGevolgen, type LopendeInzet } from "./uit-dienst-gevolgen";

const initial: ActionState = { ok: true };

const aantal = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

export function DienstForm({
  id,
  naam,
  actief,
  uitDienstOp,
  today,
  inzetten,
}: {
  id: string;
  naam: string;
  actief: boolean;
  uitDienstOp: string | null;
  today: string;
  /** Lopende inzetten van de medewerker, om vooraf te tonen wat uit dienst melden doet (B-102). */
  inzetten: LopendeInzet[];
}) {
  const [uitState, uitAction, uitPending] = useActionState(zetUitDienst, initial);
  const [inState, inAction, inPending] = useActionState(herstelInDienst, initial);
  // Na "uit dienst melden" staat de medewerker niet meer op actief: toon dan de melding van wat er net gebeurde
  // (welke inzetten zijn aangepast), en na "weer in dienst" die van het herstel.
  const state = actief ? (inState?.message ? inState : uitState) : uitState?.message ? uitState : inState;
  const formRef = useRef<HTMLFormElement>(null);
  const [datum, setDatum] = useState(today);
  const [open, setOpen] = useState(false);
  const gevolgen = uitDienstGevolgen(inzetten, datum);

  function vraagBevestiging() {
    // Eerst de datum controleren (verplicht veld); de browser toont dan zelf wat er mist.
    if (formRef.current && !formRef.current.reportValidity()) return;
    setOpen(true);
  }

  function bevestig() {
    setOpen(false);
    formRef.current?.requestSubmit();
  }

  return (
    <div className="space-y-2 text-sm">
      {actief ? (
        <>
          <form ref={formRef} action={uitAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <label className="grid gap-1 text-xs text-muted-foreground">
              Uit dienst per
              <Input type="date" name="uitDienstOp" value={datum} onChange={(e) => setDatum(e.target.value)} required className="w-40 bg-card text-foreground" />
            </label>
            <Button type="button" variant="outline" disabled={uitPending} onClick={vraagBevestiging}>
              {uitPending ? "Bezig…" : "Uit dienst melden…"}
            </Button>
          </form>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent showCloseButton={false} className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Uit dienst melden?</DialogTitle>
                <DialogDescription>
                  {naam} uit dienst per {fmtDateShort(datum)}.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                {gevolgen.beeindigd.length ? (
                  <div>
                    <p>{aantal(gevolgen.beeindigd.length, "lopende inzet wordt", "lopende inzetten worden")} op die datum beëindigd:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {gevolgen.beeindigd.map((i) => (
                        <li key={i.id}>
                          {i.label} <span className="text-muted-foreground">(nu {i.einddatumType === "vast" && i.einddatum ? `tot ${fmtDateShort(i.einddatum)}` : "zonder vaste einddatum"})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {gevolgen.gaatNietDoor.length ? (
                  <div>
                    <p>{aantal(gevolgen.gaatNietDoor.length, "inzet gaat", "inzetten gaan")} niet door, want die zou pas later starten:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {gevolgen.gaatNietDoor.map((i) => (
                        <li key={i.id}>
                          {i.label} <span className="text-muted-foreground">(start {fmtDateShort(i.startdatum)})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {gevolgen.ongewijzigd.length ? (
                  <p className="text-muted-foreground">
                    Blijft zoals het is, want eindigt al eerder: {gevolgen.ongewijzigd.map((i) => `${i.label} (tot ${fmtDateShort(i.einddatum)})`).join(", ")}.
                  </p>
                ) : null}
                {gevolgen.beeindigd.length + gevolgen.gaatNietDoor.length === 0 ? <p>Er zijn geen lopende inzetten die hierdoor veranderen.</p> : null}
                {gevolgen.beeindigd.length + gevolgen.gaatNietDoor.length > 0 ? (
                  <p className="text-muted-foreground">Open acties bij deze inzetten worden gesloten. Met ‘Weer in dienst’ zet je dit later terug.</p>
                ) : null}
              </div>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Annuleren</DialogClose>
                <Button type="button" onClick={bevestig}>
                  Ja, uit dienst melden
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <form action={inAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={id} />
          <StatusLabel toon="rustig">Uit dienst{uitDienstOp ? ` per ${fmtDateShort(uitDienstOp)}` : ""}</StatusLabel>
          <Button type="submit" variant="outline" disabled={inPending}>
            Weer in dienst
          </Button>
        </form>
      )}
      {state?.message ? <p className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</p> : null}
    </div>
  );
}
