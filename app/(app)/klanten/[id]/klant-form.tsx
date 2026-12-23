"use client";

import { startTransition, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { addContactpersoon, deleteContactpersoon, updateContactpersoon, updateKlant } from "../actions";
import type { ActionState } from "../../inzetten/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";
import { KLANT_SOORT_LABELS } from "@/lib/labels";

type Klant = {
  id: string;
  naam: string;
  soort: string;
  aliassen: string[];
  kvk: string | null;
  factuurEmail: string | null;
  factuurEisen: string | null;
  portal: string | null;
  notities: string | null;
};

export function KlantForm({ klant }: { klant: Klant }) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateKlant);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={klant.id} />
      <KlantVelden key={versie} klant={klant} state={state} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Opslaan…" : "Opslaan"}
        </Button>
        {state ? (
          <span role="status" className={state.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}

function KlantVelden({ klant, state }: { klant: Klant; state: ActionState }) {
  const v = formulierWaarden(state);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
      <F label="Naam" htmlFor="k-naam">
        <Input id="k-naam" name="naam" defaultValue={v.tekst("naam", klant.naam)} required />
      </F>
      <F label="Soort" htmlFor="k-soort">
        <select id="k-soort" name="soort" defaultValue={v.tekst("soort", klant.soort)} className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm">
          {Object.entries(KLANT_SOORT_LABELS).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </F>
      <F label="Andere namen (met komma's; helpt bij het herkennen van mails en contracten)" htmlFor="k-aliassen">
        <Input id="k-aliassen" name="aliassen" defaultValue={v.tekst("aliassen", klant.aliassen.join(", "))} placeholder="bv. VHB, VHB Infra" />
      </F>
      <F label="KvK-nummer" htmlFor="k-kvk" className="md:self-end">
        <Input id="k-kvk" name="kvk" inputMode="numeric" defaultValue={v.tekst("kvk", klant.kvk)} placeholder="8 cijfers" />
      </F>
      <F label="Factuur-e-mail" htmlFor="k-factuurEmail">
        <Input id="k-factuurEmail" name="factuurEmail" type="email" defaultValue={v.tekst("factuurEmail", klant.factuurEmail)} />
      </F>
      <F label="Portal / urenregistratie" htmlFor="k-portal">
        <Input id="k-portal" name="portal" defaultValue={v.tekst("portal", klant.portal)} placeholder="bv. Portal RHDHV" />
      </F>
      <div className="md:col-span-2">
        <F label="Factuureisen (staat ook als hint bij Facturatie)" htmlFor="k-factuurEisen">
          <Textarea id="k-factuurEisen" name="factuurEisen" rows={3} defaultValue={v.tekst("factuurEisen", klant.factuurEisen)} placeholder="Ontvangstbon meesturen, referentie vermelden, één pdf…" />
        </F>
      </div>
      <div className="md:col-span-2">
        <F label="Notities" htmlFor="k-notities">
          <Textarea id="k-notities" name="notities" rows={3} defaultValue={v.tekst("notities", klant.notities)} />
        </F>
      </div>
    </div>
  );
}

/** "Contactpersoon toevoegen" als knop die een net formulier onder elkaar opent (D9, B-110). */
export function ContactToevoegen({ klantId }: { klantId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending, versie] = useFormulierActie<ActionState>(addContactpersoon);
  if (!open) {
    return (
      <div className="space-y-1">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden /> Contactpersoon toevoegen
        </Button>
        {state?.ok ? <p className="text-xs text-emerald-700">{state.message}</p> : null}
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2 rounded-md border p-3">
      <input type="hidden" name="klantId" value={klantId} />
      <ContactVelden key={versie} state={state?.ok ? null : state} idPrefix="nieuw" />
      {state && !state.ok ? (
        <p role="alert" className="text-xs text-destructive">
          {state.message}
        </p>
      ) : null}
      {state?.ok ? <p className="text-xs text-emerald-700">{state.message} Je kunt er nog een toevoegen.</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Toevoegen…" : "Toevoegen"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Sluiten
        </Button>
      </div>
    </form>
  );
}

type Contact = { id: string; naam: string; email: string | null; telefoon: string | null; rol: string | null; enqueteJaarlijks: boolean };

function ContactVelden({ state, contact, idPrefix }: { state: ActionState; contact?: Contact; idPrefix: string }) {
  const v = formulierWaarden(state);
  return (
    <div className="space-y-2">
      <F label="Naam" htmlFor={`${idPrefix}-naam`}>
        <Input id={`${idPrefix}-naam`} name="naam" required defaultValue={v.tekst("naam", contact?.naam)} className="h-8" />
      </F>
      <F label="E-mail" htmlFor={`${idPrefix}-email`}>
        <Input id={`${idPrefix}-email`} name="email" type="email" defaultValue={v.tekst("email", contact?.email)} className="h-8" />
      </F>
      <F label="Telefoon" htmlFor={`${idPrefix}-telefoon`}>
        <Input id={`${idPrefix}-telefoon`} name="telefoon" defaultValue={v.tekst("telefoon", contact?.telefoon)} className="h-8" />
      </F>
      <F label="Rol (bv. projectleider)" htmlFor={`${idPrefix}-rol`}>
        <Input id={`${idPrefix}-rol`} name="rol" defaultValue={v.tekst("rol", contact?.rol)} className="h-8" />
      </F>
    </div>
  );
}

/**
 * Eén contactpersoon met zichtbare knoppen "Bewerken" en "Verwijderen" (D9, B-093, B-107).
 * Verwijderen vraagt eerst om bevestiging en noemt de inzetten waar het contact nog aan hangt.
 */
export function ContactRij({
  klantId,
  contact,
  inzetten,
  huidigeJaarlijks,
}: {
  klantId: string;
  contact: Contact;
  /** Namen van de medewerkers bij wie dit contact contactpersoon of projectleider is. */
  inzetten: string[];
  /** Wie nu het jaarlijkse formulier krijgt (als dat iemand anders is). */
  huidigeJaarlijks: string | null;
}) {
  const [modus, setModus] = useState<"kijken" | "bewerken" | "verwijderen">("kijken");
  const [state, action, pending, versie] = useFormulierActie<ActionState>(async (vorige, formData) => {
    const r = await updateContactpersoon(vorige, formData);
    // Na een await is een state-update geen deel meer van de transitie; zie de Next.js-gids "interactive apps".
    if (r?.ok) startTransition(() => setModus("kijken"));
    return r;
  });
  const [jaarlijksAan, setJaarlijksAan] = useState(contact.enqueteJaarlijks);

  return (
    <div className="space-y-2 border-b pb-3 text-sm last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <div className="min-w-48 flex-1">
          <div className="font-medium">
            {contact.naam}
            {contact.enqueteJaarlijks ? <span className="ml-2 whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal" title="Krijgt het jaarlijkse tevredenheidsformulier">jaarlijks formulier</span> : null}
          </div>
          <div className="break-words text-xs text-muted-foreground">{[contact.rol, contact.email ?? "geen e-mail", contact.telefoon].filter(Boolean).join(" · ")}</div>
        </div>
        {modus === "kijken" ? (
          <div className="-mx-2 flex shrink-0 gap-1">
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setModus("bewerken")} aria-label={`${contact.naam} bewerken`}>
              <Pencil className="size-3.5" aria-hidden /> Bewerken
            </Button>
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setModus("verwijderen")}>
              Verwijderen
            </Button>
          </div>
        ) : null}
      </div>
      {modus === "kijken" && state?.ok ? <p className="text-xs text-emerald-700">{state.message}</p> : null}

      {modus === "bewerken" ? (
        <form action={action} className="space-y-2 rounded-md border p-3">
          <input type="hidden" name="id" value={contact.id} />
          <input type="hidden" name="klantId" value={klantId} />
          <ContactVelden key={versie} state={state} contact={contact} idPrefix={`c-${contact.id}`} />
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" name="enqueteJaarlijks" defaultChecked={contact.enqueteJaarlijks} onChange={(e) => setJaarlijksAan(e.target.checked)} className="mt-0.5" />
            <span>
              Krijgt het jaarlijkse tevredenheidsformulier
              {jaarlijksAan && huidigeJaarlijks ? <span className="block text-amber-800">{huidigeJaarlijks} krijgt het dan niet meer (één persoon per klant).</span> : null}
            </span>
          </label>
          {state && !state.ok ? (
            <p role="alert" className="text-xs text-destructive">
              {state.message}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Opslaan…" : "Opslaan"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setModus("kijken")}>
              Annuleren
            </Button>
          </div>
        </form>
      ) : null}

      {modus === "verwijderen" ? (
        <form action={deleteContactpersoon} className="space-y-2 rounded-md border border-destructive/30 p-3 text-xs">
          <input type="hidden" name="id" value={contact.id} />
          <input type="hidden" name="klantId" value={klantId} />
          <p>
            {contact.naam} verwijderen?
            {inzetten.length > 0 ? (
              <>
                {" "}
                {contact.naam} is nog contactpersoon of projectleider bij {inzetten.length === 1 ? "de inzet van" : `${inzetten.length} inzetten:`} <strong>{inzetten.join(", ")}</strong>. Daar
                komt dan niemand meer te staan.
              </>
            ) : null}
          </p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="destructive">
              Ja, verwijderen
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setModus("kijken")}>
              Annuleren
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function F({ label, htmlFor, className, children }: { label: string; htmlFor?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
