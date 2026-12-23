"use client";

import { updateContract } from "../actions";
import type { ActionState } from "../../inzetten/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MaandDagVeld, MAANDNAMEN } from "@/components/app/maand-dag-veld";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";
import { contractStatusKeuzes } from "@/lib/contracts/status";
import { CONTRACT_SOORT_LABELS, EINDDATUM_TYPE_LABELS, INDEXATIE_LABELS, INDEXATIE_WIJZE_LABELS, label } from "@/lib/labels";

interface Option {
  id: string;
  label: string;
}

type Props = {
  contract: Record<string, string | number | null> & { id: string };
  klanten: Option[];
  projecten: Option[];
  contracten: Option[];
};

const INDEXATIE_VELDEN = ["indexatieMoment", "indexatieWijze", "indexatieAanvraagMoment", "indexatieToelichting", "indexatieKwartaal"];
const VOORWAARDEN_VELDEN = ["opzegtermijnToelichting", "verlengingAfspraak", "intermediair", "eindklant", "getekendOp", "betalingstermijnDagen", "facturatieFrequentie", "factuurEisen", "samenvatting", "notities"];

/**
 * Contractformulier (M2): de hoofdvelden in beeld; indexatie en facturatie/voorwaarden elk in een uitklapblok dat
 * open staat als er iets in is ingevuld. Er verdwijnt geen veld.
 */
export function ContractForm(props: Props) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateContract);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={props.contract.id} />
      <ContractVelden key={versie} {...props} state={state} />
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

function maandDagTekst(md: string): string | null {
  const m = md.match(/^(\d{2})-(\d{2})$/);
  if (!m) return null;
  const maand = MAANDNAMEN[Number(m[1]) - 1];
  return maand ? `${Number(m[2])} ${maand}` : null;
}

function ContractVelden({ contract, klanten, projecten, contracten, state }: Props & { state: ActionState }) {
  const f = formulierWaarden(state);
  const opgeslagen = (k: string) => (contract[k] === null || contract[k] === undefined ? "" : String(contract[k]));
  const v = (k: string) => f.tekst(k, opgeslagen(k));

  const gevuld = (k: string) => opgeslagen(k) !== "" && !(k === "indexatieWijze" && opgeslagen(k) === "vooraf");
  const indexatie = opgeslagen("indexatie");
  // Na een fout gaat een blok ook open als de melding over een veld daarin gaat.
  const melding = state && !state.ok ? (state.message ?? "") : "";
  const indexatieOpen = indexatie.startsWith("jaarlijks") || INDEXATIE_VELDEN.some(gevuld) || /Indexatie|Aanvraagmoment|CBS/.test(melding);
  const voorwaardenOpen = VOORWAARDEN_VELDEN.some(gevuld) || /toelichting|Verlenging|Intermediair|Eindklant|Getekend|Betalingstermijn|Facturatie|Factuureisen|Samenvatting|Notities/.test(melding);
  const indexatieSamenvatting = [
    label(INDEXATIE_LABELS, indexatie || "onbekend"),
    indexatie.startsWith("jaarlijks") ? (opgeslagen("indexatieWijze") === "achteraf_correctie" ? "achteraf" : "vooraf") : null,
    maandDagTekst(opgeslagen("indexatieMoment")),
    opgeslagen("indexatieKwartaal") ? `${opgeslagen("indexatieKwartaal")}e kwartaal` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const voorwaardenGevuld = VOORWAARDEN_VELDEN.filter(gevuld).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
        <F label="Contractnummer" htmlFor="c-nummer">
          <Input id="c-nummer" name="nummer" defaultValue={v("nummer")} required />
        </F>
        <F label="Titel / omschrijving" htmlFor="c-titel">
          <Input id="c-titel" name="titel" defaultValue={v("titel")} />
        </F>
        <F label="Soort" htmlFor="c-soort">
          <SelectField id="c-soort" name="soort" defaultValue={v("soort")} options={Object.entries(CONTRACT_SOORT_LABELS)} />
        </F>
        <F label="Status" htmlFor="c-status" uitleg="Of een contract verlopen is rekent de app zelf uit op basis van de einddatum; kies hier alleen Concept of Beëindigd als dat zo is.">
          <SelectField id="c-status" name="status" defaultValue={v("status")} options={contractStatusKeuzes(opgeslagen("status"))} />
        </F>
        <F label="Klant" htmlFor="c-klant">
          <SelectField id="c-klant" name="klantId" defaultValue={v("klantId")} options={klanten.map((k) => [k.id, k.label])} allowEmpty />
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <input type="checkbox" name="verhuisInzetten" defaultChecked={f.heeftFout ? f.vinkje("verhuisInzetten", true) : true} className="mt-0.5" /> Kies je een andere klant,
            dan gaan de inzetten en het project van dit contract mee naar die klant
          </label>
        </F>
        <F label="Project" htmlFor="c-project">
          <SelectField id="c-project" name="projectId" defaultValue={v("projectId")} options={projecten.map((p) => [p.id, p.label])} allowEmpty />
        </F>
        <F label="Valt onder (raam)contract" htmlFor="c-parent">
          <SelectField id="c-parent" name="parentContractId" defaultValue={v("parentContractId")} options={contracten.map((c) => [c.id, c.label])} allowEmpty />
        </F>
        <F label="Startdatum" htmlFor="c-start">
          <Input id="c-start" type="date" name="startdatum" defaultValue={v("startdatum")} />
        </F>
        <F label="Einde" htmlFor="c-eindtype">
          <div className="flex gap-2">
            <select id="c-eindtype" name="einddatumType" aria-label="Soort einddatum" defaultValue={v("einddatumType")} className="h-8 w-40 shrink-0 rounded-lg border border-input bg-background px-2 text-sm">
              {Object.entries(EINDDATUM_TYPE_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {k === "vast" ? "Vaste datum" : l}
                </option>
              ))}
            </select>
            <Input type="date" name="einddatum" aria-label="Einddatum (bij vaste datum)" className="min-w-0" defaultValue={v("einddatum")} />
          </div>
        </F>
        <F label="Opzegtermijn (dagen)" htmlFor="c-opzeg">
          <Input id="c-opzeg" name="opzegtermijnDagen" inputMode="numeric" placeholder="bv. 30" defaultValue={v("opzegtermijnDagen")} />
        </F>
      </div>

      <details className="rounded-md border" open={indexatieOpen}>
        <summary className="cursor-pointer select-none px-3 py-2 text-sm">
          <span className="font-medium">Indexatie</span>
          <span className="ml-2 text-xs text-muted-foreground">{indexatieSamenvatting}</span>
        </summary>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t p-3 md:grid-cols-2">
          <F label="Indexatie" htmlFor="c-indexatie" uitleg="Of en hoe het tarief elk jaar meestijgt. Bij ‘Jaarlijks’ zet de app op tijd een actie klaar.">
            <SelectField id="c-indexatie" name="indexatie" defaultValue={v("indexatie")} options={Object.entries(INDEXATIE_LABELS)} />
          </F>
          <F label="Indexatiemoment" uitleg="Vanaf welke datum het nieuwe tarief ingaat. Leeg = 1 januari.">
            <MaandDagVeld naam="indexatieMoment" waarde={f.maandDag("indexatieMoment", opgeslagen("indexatieMoment"))} leegToegestaan />
          </F>
          <F label="Indexatiewijze" htmlFor="c-wijze" uitleg="Vooraf: het nieuwe tarief geldt vanaf het indexatiemoment. Achteraf: je vraagt de verhoging later aan en verrekent die met een correctiefactuur.">
            <SelectField id="c-wijze" name="indexatieWijze" defaultValue={v("indexatieWijze") || "vooraf"} options={Object.entries(INDEXATIE_WIJZE_LABELS)} />
          </F>
          <F label="Aanvraagmoment (alleen bij achteraf)" uitleg="Wanneer je de verhoging aanvraagt, als de CBS-cijfers bekend zijn. Leeg = de datum uit Instellingen.">
            <MaandDagVeld naam="indexatieAanvraagMoment" waarde={f.maandDag("indexatieAanvraagMoment", opgeslagen("indexatieAanvraagMoment"))} leegToegestaan />
          </F>
          <F label="Toelichting (clausule)" htmlFor="c-indexatieToelichting" uitleg="De tekst over indexatie uit het contract, zodat je hem niet hoeft op te zoeken.">
            <Input id="c-indexatieToelichting" name="indexatieToelichting" defaultValue={v("indexatieToelichting")} placeholder="bv. CBS-index 1e kwartaal t.o.v. vorig jaar" />
          </F>
          <F label="CBS-kwartaal" htmlFor="c-kwartaal" uitleg="Welk kwartaalcijfer van het CBS telt. ‘Uit clausule’ = de app leest het uit de toelichting, anders het 2e kwartaal.">
            <SelectField id="c-kwartaal" name="indexatieKwartaal" defaultValue={v("indexatieKwartaal")} options={[["", "Uit clausule"], ["1", "1e kwartaal"], ["2", "2e kwartaal"], ["3", "3e kwartaal"], ["4", "4e kwartaal"]]} />
          </F>
        </div>
      </details>

      <details className="rounded-md border" open={voorwaardenOpen}>
        <summary className="cursor-pointer select-none px-3 py-2 text-sm">
          <span className="font-medium">Facturatie en voorwaarden</span>
          <span className="ml-2 text-xs text-muted-foreground">{voorwaardenGevuld ? `${voorwaardenGevuld} ${voorwaardenGevuld === 1 ? "veld" : "velden"} ingevuld` : "niets ingevuld"}</span>
        </summary>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t p-3 md:grid-cols-2">
          <F label="Opzegtermijn toelichting" htmlFor="c-opzegToel">
            <Input id="c-opzegToel" name="opzegtermijnToelichting" defaultValue={v("opzegtermijnToelichting")} placeholder="bv. 1 maand door klant, 3 maanden door ons" />
          </F>
          <F label="Verlengingsafspraak" htmlFor="c-verlenging">
            <Input id="c-verlenging" name="verlengingAfspraak" defaultValue={v("verlengingAfspraak")} placeholder="bv. klant meldt 1 maand vooraf" />
          </F>
          <F label="Intermediair (bv. Magnit) / eindklant" htmlFor="c-intermediair">
            <div className="flex gap-2">
              <Input id="c-intermediair" name="intermediair" defaultValue={v("intermediair")} placeholder="Intermediair" />
              <Input name="eindklant" aria-label="Eindklant" defaultValue={v("eindklant")} placeholder="Eindklant" />
            </div>
          </F>
          <F label="Getekend op" htmlFor="c-getekend">
            <Input id="c-getekend" type="date" name="getekendOp" defaultValue={v("getekendOp")} />
          </F>
          <F label="Betalingstermijn (dagen)" htmlFor="c-betaling">
            <Input id="c-betaling" name="betalingstermijnDagen" inputMode="numeric" placeholder="bv. 30" defaultValue={v("betalingstermijnDagen")} />
          </F>
          <F label="Facturatiefrequentie" htmlFor="c-frequentie">
            <Input id="c-frequentie" name="facturatieFrequentie" defaultValue={v("facturatieFrequentie")} placeholder="4-wekelijks / maandelijks" />
          </F>
          <div className="md:col-span-2">
            <F label="Factuureisen" htmlFor="c-factuurEisen">
              <Textarea id="c-factuurEisen" name="factuurEisen" rows={2} defaultValue={v("factuurEisen")} />
            </F>
          </div>
          <div className="md:col-span-2">
            <F label="Samenvatting" htmlFor="c-samenvatting">
              <Textarea id="c-samenvatting" name="samenvatting" rows={3} defaultValue={v("samenvatting")} />
            </F>
          </div>
          <div className="md:col-span-2">
            <F label="Notities" htmlFor="c-notities">
              <Textarea id="c-notities" name="notities" rows={2} defaultValue={v("notities")} />
            </F>
          </div>
        </div>
      </details>
    </div>
  );
}

function SelectField({
  id,
  name,
  defaultValue,
  options,
  allowEmpty,
}: {
  id?: string;
  name: string;
  defaultValue: string;
  options: Array<[string, string]>;
  allowEmpty?: boolean;
}) {
  return (
    <select id={id} name={name} defaultValue={defaultValue} className="h-8 w-full rounded-lg border border-input bg-background px-2 text-sm">
      {allowEmpty ? <option value="">—</option> : null}
      {options.map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
    </select>
  );
}

function F({ label, htmlFor, uitleg, children }: { label: string; htmlFor?: string; uitleg?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
      {uitleg ? <p className="text-xs text-muted-foreground">{uitleg}</p> : null}
    </div>
  );
}
