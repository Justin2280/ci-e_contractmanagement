"use client";

import { useActionState, useState, useTransition } from "react";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Settings } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { MaandDagVeld } from "@/components/app/maand-dag-veld";
import { addVoorbeeld, fetchSentCandidates, importSentAsVoorbeelden, renewSubscription, updateRegels, updateStijl, updateTevredenheid, updateUser, verstuurMaandoverzicht, type SentCandidate } from "./actions";
import type { ActionState } from "../inzetten/actions";

const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/** Velden in twee kolommen; onderaan uitgelijnd, zodat de invoervelden naast elkaar op één lijn staan als een label over twee regels loopt. */
const VELDEN = "grid grid-cols-[minmax(0,1fr)] items-end gap-x-4 gap-y-3 sm:grid-cols-2 [&_select]:h-8 [&_select:disabled]:bg-input/50 [&_select:disabled]:opacity-50";

const Msg = ({ state }: { state: ActionState }) => (state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>{state.message}</span> : null);

function F({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** Zichtbare reden onder een knop die uit staat omdat de koppeling met de mailbox ontbreekt (B-089, 3C-F16). */
const NietBeschikbaar = () => <p className="w-full text-xs text-amber-800">Niet beschikbaar: de koppeling met de mailbox is niet ingesteld (vraag de beheerder).</p>;

const AlleenBeheerder = () => <p className="text-xs text-muted-foreground">Alleen een beheerder kan dit wijzigen.</p>;

export function RegelsForm({ settings, isAdmin }: { settings: Settings; isAdmin: boolean }) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateRegels);
  const v = formulierWaarden(state);
  const d = (naam: keyof Settings) => v.tekst(naam, String(settings[naam]));
  return (
    <form action={action} noValidate>
      {/* key: na elke actie opnieuw opbouwen, bij een fout met de ingevulde waarden (B-104). */}
      <div key={versie} className={VELDEN}>
      <F label="Verlenging uitvragen (dagen vóór einddatum)">
        <Input name="verlengingDagenVooraf" type="number" defaultValue={d("verlengingDagenVooraf")} />
      </F>
      <F label="Indexatie aanvragen (weken vóór indexatiemoment)">
        <Input name="indexatieWekenVooraf" type="number" defaultValue={d("indexatieWekenVooraf")} />
      </F>
      <F label="Indexatie achteraf: aanvraagmoment (dag en maand, CBS-cijfers bekend)">
        <MaandDagVeld naam="indexatieAchterafAanvraagMoment" waarde={v.maandDag("indexatieAchterafAanvraagMoment", settings.indexatieAchterafAanvraagMoment)} />
      </F>
      <F label="Tariefverhoging voorstellen na (maanden zonder wijziging, geen clausule)">
        <Input name="indexatieVoorstelNaMaanden" type="number" defaultValue={d("indexatieVoorstelNaMaanden")} />
      </F>
      <F label="Herinnering na verstuurde mail zonder reactie (dagen)">
        <Input name="opvolgenNaDagen" type="number" defaultValue={d("opvolgenNaDagen")} />
      </F>
      <F label="Contract opvragen (dagen na start zonder contract)">
        <Input name="contractOpvragenDagenNaStart" type="number" defaultValue={d("contractOpvragenDagenNaStart")} />
      </F>
      <F label="Einde beoordelen: beslissen binnen (dagen na de einddatum)">
        <Input name="eindeBeoordelenDagenNa" type="number" min={0} max={90} defaultValue={d("eindeBeoordelenDagenNa")} />
      </F>
      <F label="Weekdag van de wekelijkse herinneringsmail (1 = ma … 7 = zo)">
        <Input name="reminderWeekdag" type="number" min={1} max={7} defaultValue={d("reminderWeekdag")} />
      </F>
      <F label="Maandoverzicht inzetten: ontvangers (komma-gescheiden)">
        <Input name="maandoverzichtOntvangers" defaultValue={d("maandoverzichtOntvangers")} placeholder="directie@ci-engineers.com" disabled={!isAdmin} />
      </F>
      <F label="Maandoverzicht: dag van de maand">
        <Input name="maandoverzichtDag" type="number" min={1} max={28} defaultValue={d("maandoverzichtDag")} disabled={!isAdmin} />
      </F>
      <div className="space-y-2 pt-1 text-sm sm:col-span-2">
        <label className="flex items-start gap-2 [&>input]:mt-1 [&>input]:shrink-0">
          <input type="checkbox" name="einddatumControleKwartaal" defaultChecked={v.vinkje("einddatumControleKwartaal", settings.einddatumControleKwartaal)} /> Kwartaalcheck bij inzet zonder vaste einddatum
        </label>
        <label className="flex items-start gap-2 [&>input]:mt-1 [&>input]:shrink-0">
          <input type="checkbox" name="maandoverzichtActief" defaultChecked={v.vinkje("maandoverzichtActief", settings.maandoverzichtActief)} disabled={!isAdmin} /> Maandoverzicht van lopende en toekomstige inzetten
          mailen
        </label>
        {isAdmin ? null : <p className="text-xs text-muted-foreground">De instellingen van het maandoverzicht kan alleen een beheerder wijzigen.</p>}
      </div>
      <div className="flex items-center gap-2 pt-1 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          Opslaan
        </Button>
        <Msg state={state} />
      </div>
      </div>
    </form>
  );
}

export function TevredenheidForm({ settings, isAdmin }: { settings: Settings; isAdmin: boolean }) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateTevredenheid);
  const v = formulierWaarden(state);
  const d = (naam: keyof Settings) => v.tekst(naam, String(settings[naam]));
  const jaarlijks = v.heeftFout ? null : settings.tevredenheidJaarlijksDatum;
  return (
    <form action={action} noValidate>
      {/* Forms-links en uitnodigingen gaan naar klanten: alleen een beheerder wijzigt ze. key: zie RegelsForm. */}
      <fieldset key={versie} disabled={!isAdmin} className={VELDEN}>
      <F label="Link naar het medewerkerformulier (Microsoft Forms)">
        <Input name="tevredenheidFormMedewerker" defaultValue={d("tevredenheidFormMedewerker")} />
      </F>
      <F label="Link naar het jaarlijkse algemene formulier (Microsoft Forms)">
        <Input name="tevredenheidFormJaarlijks" defaultValue={d("tevredenheidFormJaarlijks")} />
      </F>
      <F label="Jaarlijks formulier versturen op (dag en maand)">
        <div className="flex gap-2">
          <Input name="tevredenheidJaarlijksDag" type="number" min={1} max={31} className="w-20" defaultValue={jaarlijks ? String(Number(jaarlijks.slice(3, 5))) : v.tekst("tevredenheidJaarlijksDag", "")} aria-label="Dag" />
          <select
            name="tevredenheidJaarlijksMaand"
            defaultValue={jaarlijks ? String(Number(jaarlijks.slice(0, 2))) : v.tekst("tevredenheidJaarlijksMaand", "1")}
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            aria-label="Maand"
          >
            {MAANDEN.map((m, i) => (
              <option key={m} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </F>
      <F label="Gemiste rondes nog inhalen tot (dagen)">
        <Input name="tevredenheidInhaalDagen" type="number" min={0} max={365} defaultValue={d("tevredenheidInhaalDagen")} />
      </F>
      <div className="space-y-2 pt-1 text-sm sm:col-span-2">
        <label className="flex items-start gap-2 [&>input]:mt-1 [&>input]:shrink-0">
          <input type="checkbox" name="tevredenheidActief" defaultChecked={v.vinkje("tevredenheidActief", settings.tevredenheidActief)} /> Uitnodigingen automatisch klaarzetten (een maand na de start, daarna jaarlijks; en het
          jaarlijkse formulier)
        </label>
        <label className="flex items-start gap-2 [&>input]:mt-1 [&>input]:shrink-0">
          <input type="checkbox" name="tevredenheidMedewerkerVragen" defaultChecked={v.vinkje("tevredenheidMedewerkerVragen", settings.tevredenheidMedewerkerVragen)} /> Medewerker vooraf (intern) vragen wie de projectleider
          is, als die nog niet bekend is
        </label>
      </div>
      <div className="flex items-center gap-2 pt-1 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          Opslaan
        </Button>
        <Msg state={state} />
        {isAdmin ? null : <AlleenBeheerder />}
      </div>
      </fieldset>
    </form>
  );
}

export function StijlForm({ settings, isAdmin }: { settings: Settings; isAdmin: boolean }) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(updateStijl);
  const v = formulierWaarden(state);
  const d = (naam: keyof Settings) => v.tekst(naam, String(settings[naam]));
  return (
    <form action={action}>
      <div key={versie} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {/* De stijltekst is lang en wordt zelden aangepast: ingeklapt (M5). Ingeklapt wordt hij wel gewoon meegestuurd. */}
      <details className="rounded-md border" open={v.heeftFout || undefined}>
        <summary className="cursor-pointer select-none px-3 py-2 text-sm">
          <span className="font-medium">Stijlinstructies</span>
          <span className="ml-2 text-xs text-muted-foreground">hoe de app voor jou schrijft (aanhef, toon, lengte) — klik om te bekijken of aan te passen</span>
        </summary>
        <div className="border-t p-3">
        <Textarea
          name="stijlInstructies"
          aria-label="Stijlinstructies"
          rows={14}
          className="field-sizing-fixed"
          defaultValue={d("stijlInstructies")}
          placeholder={"Bv. Informeel maar zakelijk. Aanhef 'Hoi <voornaam>,' bij bekende contacten, anders 'Beste <voornaam>,'. Korte alinea's, geen bullets. Afsluiten met 'Met vriendelijke groet, Justin'."}
        />
        <p className="mt-1 text-xs text-muted-foreground">Leeg laten = de standaardstijl van Justin.</p>
        </div>
      </details>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-3 sm:grid-cols-2 sm:grid-rows-[auto_1fr]">
        <F label="Afzendernaam">
          <Input name="afzenderNaam" defaultValue={d("afzenderNaam")} />
        </F>
        <F label="Handtekening (wordt onderaan gebruikt)" className="sm:row-span-2">
          <Textarea name="handtekening" rows={8} defaultValue={d("handtekening")} placeholder={"Met vriendelijke groet,\nJustin de Weert\nCI-Engineers B.V. · 06 …"} />
        </F>
        <F label="Standaard cc bij externe mails (optioneel)">
          <Input name="standaardCc" defaultValue={d("standaardCc")} placeholder="directie@ci-engineers.com" disabled={!isAdmin} />
          {isAdmin ? null : <AlleenBeheerder />}
        </F>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={pending}>
          Opslaan
        </Button>
        <Msg state={state} />
      </div>
      </div>
    </form>
  );
}

export function VoorbeeldForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(addVoorbeeld, null);
  return (
    <form action={action} className="space-y-2 rounded-md border p-3">
      <div className="text-sm font-medium">Voorbeeld toevoegen</div>
      <div className="flex flex-wrap gap-2">
        <Input name="titel" className="min-w-40 flex-1" placeholder="Titel / onderwerp" />
        <select name="soort" className="h-8 rounded-md border border-input bg-background px-2 text-sm" defaultValue="algemeen">
          <option value="algemeen">Algemeen</option>
          <option value="verlenging">Verlenging</option>
          <option value="indexatie">Indexatie</option>
          <option value="contract_opvragen">Contract opvragen</option>
        </select>
      </div>
      <Textarea name="tekst" rows={6} placeholder="Plak hier een mail die je zelf hebt geschreven" />
      <div className="flex items-center gap-2">
        <Button type="submit" variant="secondary" disabled={pending}>
          Toevoegen
        </Button>
        <Msg state={state} />
      </div>
    </form>
  );
}

export function SentImport({ enabled }: { enabled: boolean }) {
  const [items, setItems] = useState<SentCandidate[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="text-sm font-medium">Importeren uit Verzonden items</div>
      <p className="text-xs text-muted-foreground">Haalt je recente verzonden mails op en laat de mails over contracten zien. Kies welke je als voorbeeld wilt bewaren.</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!enabled || pending}
        onClick={() =>
          start(async () => {
            const r = await fetchSentCandidates();
            setItems(r.items);
            setMsg(r.ok ? `${r.items.length} kandidaten gevonden` : r.message ?? null);
          })
        }
      >
        {pending ? "Ophalen…" : "Verzonden mails ophalen"}
      </Button>
      {enabled ? null : <NietBeschikbaar />}
      {msg ? <div className="text-xs text-muted-foreground">{msg}</div> : null}
      {items.length ? (
        <div className="max-h-80 space-y-1 overflow-auto">
          {items.map((it) => (
            <div key={it.id} className="flex items-start gap-2 rounded border p-2 text-xs">
              <select
                value={selected[it.id] ?? ""}
                onChange={(e) => setSelected((s) => ({ ...s, [it.id]: e.target.value }))}
                className="h-7 rounded-md border border-input bg-background px-1"
              >
                <option value="">Niet</option>
                <option value="algemeen">Algemeen</option>
                <option value="verlenging">Verlenging</option>
                <option value="indexatie">Indexatie</option>
                <option value="contract_opvragen">Contract opvragen</option>
              </select>
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer truncate">
                  <span className="font-medium">{it.onderwerp}</span> <span className="text-muted-foreground">→ {it.aan}</span>
                </summary>
                <pre className="mt-1 whitespace-pre-wrap font-sans text-muted-foreground">{it.tekst}</pre>
              </details>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            disabled={pending || !Object.values(selected).some(Boolean)}
            onClick={() =>
              start(async () => {
                const chosen = items.filter((it) => selected[it.id]).map((it) => ({ titel: it.onderwerp, tekst: it.tekst, soort: selected[it.id] }));
                const r = await importSentAsVoorbeelden(chosen);
                setMsg(r?.message ?? null);
                setItems([]);
                setSelected({});
              })
            }
          >
            Geselecteerde bewaren
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function UserForm({ user, canEdit }: { user: { id: string; naam: string | null; email: string; mailboxUpn: string | null; role: string; actief: boolean }; canEdit: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateUser, null);
  return (
    <form action={action} className="grid grid-cols-[minmax(0,1fr)] items-end gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_9rem_auto_auto]">
      <input type="hidden" name="id" value={user.id} />
      <F label="Naam">
        <Input name="naam" defaultValue={user.naam ?? ""} disabled={!canEdit} />
      </F>
      <F label="E-mail (login)">
        <Input name="email" defaultValue={user.email} disabled={!canEdit} />
      </F>
      <F label="Eigen mailbox (concepten & versturen)">
        <Input name="mailboxUpn" defaultValue={user.mailboxUpn ?? ""} disabled={!canEdit} />
      </F>
      <F label="Rol">
        <select name="role" defaultValue={user.role} disabled={!canEdit} className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm disabled:bg-input/50 disabled:opacity-50">
          <option value="admin">Beheerder</option>
          <option value="gebruiker">Gebruiker</option>
        </select>
      </F>
      <label className="flex h-8 items-center gap-2 text-sm">
        <input type="checkbox" name="actief" defaultChecked={user.actief} disabled={!canEdit} /> Actief
      </label>
      <div className="contents">
        <div className="flex h-8 items-center">
          <Button type="submit" size="sm" variant="secondary" disabled={pending || !canEdit}>
            Opslaan
          </Button>
        </div>
        {/* Op een eigen regel onder de velden: naast de knop drukt een melding de velden samen. */}
        {state ? (
          <div className="col-span-full -mt-1">
            <Msg state={state} />
          </div>
        ) : null}
      </div>
    </form>
  );
}

export function MaandoverzichtButton({ enabled, ontvangers, isAdmin }: { enabled: boolean; ontvangers: string; isAdmin: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(verstuurMaandoverzicht, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {/* Met een lang adres past de tekst op de telefoon niet op één regel. */}
      <Button type="submit" size="sm" variant="outline" className="h-auto min-h-7 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere" disabled={!enabled || !isAdmin || pending}>
        {pending ? "Versturen…" : `Maandoverzicht nu versturen naar ${ontvangers || "(geen ontvangers)"}`}
      </Button>
      <Msg state={state} />
      {isAdmin ? null : <span className="text-xs text-muted-foreground">Alleen een beheerder kan het maandoverzicht versturen.</span>}
      {enabled ? null : <NietBeschikbaar />}
    </form>
  );
}

export function RenewButton({ enabled, isAdmin }: { enabled: boolean; isAdmin: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(renewSubscription, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" variant="outline" disabled={!enabled || !isAdmin || pending}>
        Direct ontvangen opnieuw aanzetten
      </Button>
      <Msg state={state} />
      {isAdmin ? null : <span className="text-xs text-muted-foreground">Alleen voor beheerders.</span>}
      {enabled ? null : <NietBeschikbaar />}
    </form>
  );
}
