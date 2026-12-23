"use client";

import { useActionState, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { pasAanhefAan } from "@/lib/tevredenheid/mail";
import { generateConcept, markeerVerstuurdVanuitOutlook, saveConcept } from "./actions";
import type { ActionState } from "../../../inzetten/actions";

export function GenerateForm({ actieId, enabled, hasDraft, defaultInstructie }: { actieId: string; enabled: boolean; hasDraft: boolean; defaultInstructie?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(generateConcept, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="actieId" value={actieId} />
      <Textarea name="instructie" rows={defaultInstructie ? 3 : 2} defaultValue={defaultInstructie} placeholder="Optionele aanwijzing, bv. 'noem dat we ook een tweede constructeur kunnen leveren'" />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending || !enabled}>
          {pending ? "Schrijven…" : hasDraft ? "Nieuw concept genereren" : "Concept genereren"}
        </Button>
        {state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null}
      </div>
      {enabled ? null : (
        <p className="text-xs text-amber-800">Automatisch schrijven is niet beschikbaar: de koppeling met Claude is niet ingesteld. Vraag de beheerder, of schrijf de mail zelf.</p>
      )}
    </form>
  );
}

/** Eén of meer adressen (gescheiden door komma of puntkomma), elk met een geldige vorm. */
function ontvangerGeldig(aan: string): boolean {
  const adressen = aan
    .split(/[,;]/)
    .map((a) => a.trim())
    .filter(Boolean);
  return adressen.length > 0 && adressen.every((a) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(a));
}

export function ConceptForm({
  mail,
  actieId,
  graph,
  mailbox,
  sharedMailbox,
  suggesties,
}: {
  mail: { id: string; aan: string; cc: string | null; onderwerp: string; body: string; status: string; outlookMailbox: string | null };
  actieId: string;
  graph: boolean;
  mailbox: string;
  sharedMailbox: string;
  suggesties: Array<{ naam: string; email: string }>;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveConcept, null);
  const [outlookState, outlookAction, outlookPending] = useActionState<ActionState, FormData>(markeerVerstuurdVanuitOutlook, null);
  const [aan, setAan] = useState(mail.aan);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const sent = mail.status === "verstuurd";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Conceptmail{" "}
          <span className="font-sans text-sm font-normal text-muted-foreground">
            {mail.status === "in_outlook" ? `— staat in Outlook (${mail.outlookMailbox})` : sent ? (mail.outlookMailbox ? `— verstuurd vanuit ${mail.outlookMailbox}` : "— verstuurd") : ""}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-4">
          <input type="hidden" name="id" value={mail.id} />
          <input type="hidden" name="actieId" value={actieId} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Aan</Label>
              <Input name="aan" value={aan} onChange={(e) => setAan(e.target.value)} disabled={sent} aria-invalid={!sent && !ontvangerGeldig(aan)} aria-describedby="aan-waarschuwing" />
              {!sent && !ontvangerGeldig(aan) ? (
                <p id="aan-waarschuwing" className="text-xs text-amber-800">
                  Ontvanger ontbreekt of is geen geldig e-mailadres. Opslaan kan wel; versturen pas als hier een geldig adres staat.
                </p>
              ) : null}
              {suggesties.length ? (
                <div className="flex flex-wrap gap-1.5 pt-0.5 text-xs">
                  {suggesties.map((s) => (
                    <button key={s.email} type="button" className="rounded-md border bg-background px-2 py-0.5 hover:bg-muted" onClick={() => {
                        // Andere ontvanger: de aanhef meteen mee laten gaan ("Goedemiddag Erik," → "Goedemiddag Sanne,"), zodat
                        // je ziet wat je verstuurt (B-088). Alleen als de eerste regel nog de standaardaanhef met de vorige naam is.
                        const vorige = suggesties.find((x) => x.email.toLowerCase() === aan.trim().toLowerCase());
                        if (bodyRef.current && vorige) bodyRef.current.value = pasAanhefAan(bodyRef.current.value, vorige.naam, s.naam);
                        setAan(s.email);
                      }}
                    >
                      {s.naam}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Cc</Label>
              <Input name="cc" defaultValue={mail.cc ?? ""} disabled={sent} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Onderwerp</Label>
            <Input name="onderwerp" defaultValue={mail.onderwerp} disabled={sent} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Bericht</Label>
            {/* key: na opslaan (bv. aangepaste aanhef) de opgeslagen tekst tonen */}
            <Textarea ref={bodyRef} key={mail.body} name="body" rows={16} defaultValue={mail.body} disabled={sent} className="font-sans" />
          </div>
          {!sent ? (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="bewaarStijl" /> Bewaar deze (bewerkte) tekst als stijlvoorbeeld
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" name="mode" value="save" variant="secondary" disabled={pending}>
                  Opslaan
                </Button>
                <Button type="submit" name="mode" value="outlook" variant="outline" disabled={pending || !graph} title={graph ? `Concept in Outlook van ${mailbox}` : undefined}>
                  Als concept in mijn Outlook
                </Button>
                <Button type="submit" name="mode" value="send" disabled={pending || !graph} title={graph ? `Versturen vanuit ${mailbox}` : undefined}>
                  Verstuur vanuit {mailbox || "mijn mailbox"}
                </Button>
                {state ? <span className={state.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{state.message}</span> : null}
              </div>
              {graph ? null : (
                <p className="text-xs text-amber-800">
                  ‘Als concept in mijn Outlook’ en ‘Verstuur’ werken pas als de koppeling met de mailbox is ingesteld (vraag de beheerder). Tot dan: sla op, kopieer de
                  tekst en verstuur hem zelf vanuit Outlook.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Externe mails gaan altijd vanuit jouw eigen mailbox. De gedeelde mailbox {sharedMailbox} leest alleen contracten in en stuurt interne herinneringen.
              </p>
            </>
          ) : null}
        </form>
        {!sent ? (
          <form action={outlookAction} className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-4">
            <input type="hidden" name="id" value={mail.id} />
            <Button type="submit" variant="outline" disabled={outlookPending}>
              Verstuurd vanuit Outlook
            </Button>
            <span className="text-xs text-muted-foreground">
              Klik hierop nadat je de mail zelf vanuit Outlook hebt verstuurd; dan volgt de app hem op. Sla wijzigingen in de tekst eerst op.
            </span>
            {outlookState ? <span className={outlookState.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>{outlookState.message}</span> : null}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
