"use client";

import { useState } from "react";
import { updateInzet, type ActionState } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { INZET_STATUS_LABELS } from "@/components/app/status-badge";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";
import { EINDDATUM_TYPE_LABELS } from "@/lib/labels";
import { fmtBedragInvoer } from "@/lib/format";

interface Option {
  id: string;
  label: string;
}

const selectClass = "h-9 w-full rounded-md border bg-background px-2 text-sm";

type Props = {
  inzet: {
    id: string;
    status: string;
    startdatum: string | null;
    startdatumVoorlopig: boolean;
    tariefOpslag: string | null;
    tariefOpslagToelichting: string | null;
    einddatum: string | null;
    einddatumType: string;
    functie: string | null;
    inzetOmvang: string | null;
    tarief: string | null;
    tariefGeldigVanaf: string | null;
    actiehouderUserId: string | null;
    contactpersoonId: string | null;
    enqueteContactpersoonId?: string | null;
    leidinggevende: string | null;
    contractnummerTekst: string | null;
    notities: string | null;
    klantId: string | null;
    projectId: string | null;
  };
  users: Option[];
  contactpersonen: Option[];
  klanten: Option[];
  projecten: Array<Option & { klantId: string | null }>;
};

/**
 * Inzetformulier (M1): in beeld de velden die je echt gebruikt; de rest staat onder "Meer velden".
 * Er verdwijnt niets: alle velden worden nog steeds meegestuurd en opgeslagen.
 */
export function InzetForm(props: Props) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateInzet);
  // "Meer velden" staat open als er iets staat dat je moet kunnen lezen (notities, een tariefopslag).
  const [meerOpen, setMeerOpen] = useState(!!(props.inzet.notities?.trim() || props.inzet.tariefOpslag));
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={props.inzet.id} />
      {/* Na elke actie opnieuw opbouwen: bij een fout met de ingevulde waarden, bij succes met de opgeslagen gegevens. */}
      <InzetVelden key={versie} {...props} state={state} meerOpen={meerOpen} setMeerOpen={setMeerOpen} />
      <div className="flex flex-wrap items-center gap-3">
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

function InzetVelden({
  inzet,
  users,
  contactpersonen,
  klanten,
  projecten,
  state,
  meerOpen,
  setMeerOpen,
}: Props & { state: ActionState; meerOpen: boolean; setMeerOpen: (open: boolean) => void }) {
  const v = formulierWaarden(state);
  const [klantId, setKlantId] = useState(v.tekst("klantId", inzet.klantId));
  const projectenVanKlant = projecten.filter((p) => p.klantId === klantId);
  // Andere klant gekozen: de contacten in de lijst horen bij de oude klant en worden bij opslaan losgekoppeld (B-101).
  const klantGewijzigd = klantId !== (inzet.klantId ?? "");
  const contactKeuzes = klantGewijzigd ? [] : contactpersonen;
  const geenContactTekst = klantGewijzigd ? "— kies na het opslaan (andere klant)" : null;
  // Gevulde velden onder "Meer velden" staan als korte samenvatting in de kop van het blok.
  const contactNaam = contactpersonen.find((c) => c.id === inzet.contactpersoonId)?.label.replace(/\s*\(.*\)$/, "");
  const samenvatting = [
    contactNaam ? `contactpersoon ${contactNaam}` : null,
    inzet.leidinggevende ? `leidinggevende ${inzet.leidinggevende}` : null,
    inzet.contractnummerTekst ? `contractnr. ${inzet.contractnummerTekst}` : null,
    inzet.inzetOmvang ? inzet.inzetOmvang : null,
    inzet.tariefOpslag ? "opslag" : null,
    inzet.notities ? "notities" : null,
  ].filter(Boolean);

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Klant" htmlFor="klantId">
          <select id="klantId" name="klantId" defaultValue={klantId} onChange={(e) => setKlantId(e.target.value)} className={selectClass}>
            <option value="">—</option>
            {klanten.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          {klantId !== (inzet.klantId ?? "") ? <p className="text-xs text-amber-800">Klant wijzigt; het project en de contactpersoon worden opnieuw gekozen.</p> : null}
        </Field>
        <Field label="Project" htmlFor="projectId">
          <select id="projectId" name="projectId" defaultValue={v.tekst("projectId", inzet.projectId)} className={selectClass}>
            <option value="">—</option>
            {projectenVanKlant.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Functie" htmlFor="functie">
          <Input id="functie" name="functie" defaultValue={v.tekst("functie", inzet.functie)} />
        </Field>
        <Field label="Status" htmlFor="status">
          <select id="status" name="status" defaultValue={v.tekst("status", inzet.status)} className={selectClass}>
            {Object.entries(INZET_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Uurtarief (€)" htmlFor="tarief">
          <div className="flex gap-2">
            <Input id="tarief" name="tarief" inputMode="decimal" placeholder="bv. 95,50" className="w-32" defaultValue={v.tekst("tarief", fmtBedragInvoer(inzet.tarief))} />
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Label htmlFor="tariefGeldigVanaf" className="shrink-0 text-xs font-normal text-muted-foreground">
                geldig vanaf
              </Label>
              <Input id="tariefGeldigVanaf" type="date" name="tariefGeldigVanaf" defaultValue={v.tekst("tariefGeldigVanaf", inzet.tariefGeldigVanaf)} />
            </div>
          </div>
        </Field>
        <Field label="Startdatum" htmlFor="startdatum">
          <Input id="startdatum" type="date" name="startdatum" defaultValue={v.tekst("startdatum", inzet.startdatum)} />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" name="startdatumVoorlopig" defaultChecked={v.vinkje("startdatumVoorlopig", inzet.startdatumVoorlopig)} /> startdatum nog niet
            definitief
          </label>
        </Field>
        <Field label="Einddatum" htmlFor="einddatumType">
          <div className="flex gap-2">
            <select id="einddatumType" name="einddatumType" aria-label="Soort einddatum" defaultValue={v.tekst("einddatumType", inzet.einddatumType)} className="h-9 w-40 shrink-0 rounded-md border bg-background px-2 text-sm">
              {Object.entries(EINDDATUM_TYPE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {k === "vast" ? "Vaste datum" : l}
                </option>
              ))}
            </select>
            <Input type="date" name="einddatum" aria-label="Einddatum (bij vaste datum)" className="min-w-0" defaultValue={v.tekst("einddatum", inzet.einddatum)} />
          </div>
          <p className="text-xs text-muted-foreground">De datum telt alleen bij &lsquo;Vaste datum&rsquo;.</p>
        </Field>
        <Field label="Actiehouder" htmlFor="actiehouderUserId">
          <select id="actiehouderUserId" name="actiehouderUserId" defaultValue={v.tekst("actiehouderUserId", inzet.actiehouderUserId)} className={selectClass}>
            <option value="">—</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Projectleider" htmlFor="enqueteContactpersoonId">
          <select id="enqueteContactpersoonId" name="enqueteContactpersoonId" defaultValue={v.tekst("enqueteContactpersoonId", inzet.enqueteContactpersoonId)} className={selectClass}>
            <option value="">{geenContactTekst ?? "— automatisch (leidinggevende / contactpersoon)"}</option>
            {contactKeuzes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">Krijgt het tevredenheidsformulier over deze inzet.</p>
        </Field>
      </div>

      <details className="group rounded-md border" open={meerOpen} onToggle={(e) => setMeerOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer select-none px-3 py-2 text-sm">
          <span className="font-medium">Meer velden</span>
          {samenvatting.length > 0 ? <span className="ml-2 text-xs text-muted-foreground">{samenvatting.join(" · ")}</span> : null}
        </summary>
        <div className="grid gap-4 border-t p-3 md:grid-cols-2">
          <Field label="Contactpersoon klant" htmlFor="contactpersoonId">
            <select id="contactpersoonId" name="contactpersoonId" defaultValue={v.tekst("contactpersoonId", inzet.contactpersoonId)} className={selectClass}>
              <option value="">{geenContactTekst ?? "—"}</option>
              {contactKeuzes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leidinggevende bij klant" htmlFor="leidinggevende">
            <Input id="leidinggevende" name="leidinggevende" defaultValue={v.tekst("leidinggevende", inzet.leidinggevende)} />
          </Field>
          <Field label="Contractnummer (tekst)" htmlFor="contractnummerTekst">
            <Input id="contractnummerTekst" name="contractnummerTekst" defaultValue={v.tekst("contractnummerTekst", inzet.contractnummerTekst)} />
          </Field>
          <Field label="Omvang (bv. 2-3 dagen per week)" htmlFor="inzetOmvang">
            <Input id="inzetOmvang" name="inzetOmvang" defaultValue={v.tekst("inzetOmvang", inzet.inzetOmvang)} />
          </Field>
          <Field label="Waarvan opslag (€) en waarvoor" htmlFor="tariefOpslag">
            <div className="flex gap-2">
              <Input id="tariefOpslag" name="tariefOpslag" inputMode="decimal" className="w-24" defaultValue={v.tekst("tariefOpslag", fmtBedragInvoer(inzet.tariefOpslag))} />
              <Input name="tariefOpslagToelichting" aria-label="Waarvoor is de opslag" defaultValue={v.tekst("tariefOpslagToelichting", inzet.tariefOpslagToelichting)} placeholder="bv. ICT-opslag" />
            </div>
          </Field>
          <Field label="Nieuw project (als het nog niet in de lijst staat)" htmlFor="nieuwProject">
            <Input id="nieuwProject" name="nieuwProject" placeholder="naam van het project" defaultValue={v.tekst("nieuwProject", "")} />
          </Field>
          <div className="md:col-span-2">
            <Field label="Notities" htmlFor="notities">
              <Textarea id="notities" name="notities" rows={4} defaultValue={v.tekst("notities", inzet.notities)} />
            </Field>
          </div>
        </div>
      </details>
    </>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
