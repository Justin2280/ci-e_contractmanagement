"use client";

import { useState } from "react";
import Link from "next/link";
import { createInzet, type ActionState } from "./actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formulierWaarden, useFormulierActie } from "@/components/app/formulier-waarden";

interface Option {
  id: string;
  label: string;
}

const selectClass = "h-8 w-full rounded-lg border border-input bg-background px-2 text-sm";

/** Klein formulier "Nieuwe inzet" (R11): zonder mail of Excel een inzet vastleggen. Opent via de knop op Inzetten (?nieuw=1). */
export function NieuweInzet({
  medewerkers,
  klanten,
  projecten,
}: {
  medewerkers: string[];
  klanten: Option[];
  projecten: Array<Option & { klantId: string | null }>;
}) {
  const [state, action, pending, versie] = useFormulierActie<ActionState>(createInzet);

  return (
    <Card className="mb-6 w-full">
      <CardHeader>
        <CardTitle>Nieuwe inzet</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-4">
          <NieuweInzetVelden key={versie} state={state} medewerkers={medewerkers} klanten={klanten} projecten={projecten} />

          {state && !state.ok ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Opslaan…" : "Inzet aanmaken"}
            </Button>
            <Link href="/inzetten" className={buttonVariants({ variant: "ghost" })}>
              Annuleren
            </Link>
          </div>
          <p className="text-xs text-muted-foreground">De rest (contactpersoon, projectleider, contract, notities) vul je daarna aan op de pagina van de inzet.</p>
        </form>
      </CardContent>
    </Card>
  );
}

type VeldenProps = {
  state: ActionState;
  medewerkers: string[];
  klanten: Option[];
  projecten: Array<Option & { klantId: string | null }>;
};

/** De velden, opnieuw opgebouwd na elke actie (zie useFormulierActie): na een fout staan de ingevulde waarden er weer. */
function NieuweInzetVelden({ state, medewerkers, klanten, projecten }: VeldenProps) {
  const v = formulierWaarden(state);
  const [klantId, setKlantId] = useState(v.tekst("klantId", ""));
  const [naam, setNaam] = useState(v.tekst("medewerker", ""));
  const [einde, setEinde] = useState(v.tekst("einddatumType", "einde_opdracht"));
  const bestaat = medewerkers.some((m) => m.toLowerCase() === naam.trim().toLowerCase());
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="ni-medewerker" className="text-xs text-muted-foreground">
            Medewerker
          </Label>
          <Input
            autoFocus
            id="ni-medewerker"
            name="medewerker"
            list="ni-medewerkers"
            required
            autoComplete="off"
            placeholder="Kies of typ een naam"
            defaultValue={v.tekst("medewerker", "")}
            onChange={(e) => setNaam(e.target.value)}
          />
          <datalist id="ni-medewerkers">
            {medewerkers.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">
            {naam.trim() && !bestaat ? "Nieuwe naam: de medewerker wordt aangemaakt (tenzij dezelfde persoon al bestaat)." : "Kies een bestaande medewerker of typ een nieuwe naam."}
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ni-klant" className="text-xs text-muted-foreground">
            Klant
          </Label>
          <select id="ni-klant" name="klantId" required defaultValue={klantId} onChange={(e) => setKlantId(e.target.value)} className={selectClass}>
            <option value="">Kies een klant…</option>
            {klanten.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ni-start" className="text-xs text-muted-foreground">
            Startdatum
          </Label>
          <Input id="ni-start" type="date" name="startdatum" required defaultValue={v.tekst("startdatum", "")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ni-tarief" className="text-xs text-muted-foreground">
            Uurtarief (€)
          </Label>
          <Input id="ni-tarief" name="tarief" inputMode="decimal" required placeholder="bv. 95,50" defaultValue={v.tekst("tarief", "")} />
        </div>
        <div className="space-y-1 md:col-span-2">
          <Label htmlFor="ni-einde" className="text-xs text-muted-foreground">
            Einde
          </Label>
          <div className="flex flex-wrap gap-2">
            <select id="ni-einde" name="einddatumType" defaultValue={einde} onChange={(e) => setEinde(e.target.value)} className="h-8 rounded-lg border border-input bg-background px-2 text-sm">
              <option value="einde_opdracht">Tot einde opdracht</option>
              <option value="ntb">Nog niet bekend (n.t.b.)</option>
              <option value="vast">Vaste einddatum</option>
              <option value="onbepaald">Onbepaalde tijd</option>
            </select>
            {einde === "vast" ? <Input type="date" name="einddatum" aria-label="Einddatum" required className="w-44" defaultValue={v.tekst("einddatum", "")} /> : null}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="ni-project" className="text-xs text-muted-foreground">
            Project <span className="font-normal">(optioneel)</span>
          </Label>
          <select id="ni-project" name="projectId" defaultValue={v.tekst("projectId", "")} className={selectClass} disabled={!klantId}>
            <option value="">{klantId ? "—" : "Kies eerst een klant"}</option>
            {projecten
              .filter((p) => p.klantId === klantId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ni-nieuwproject" className="text-xs text-muted-foreground">
            Of een nieuw project <span className="font-normal">(optioneel)</span>
          </Label>
          <Input id="ni-nieuwproject" name="nieuwProject" placeholder="naam van het project" defaultValue={v.tekst("nieuwProject", "")} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ni-functie" className="text-xs text-muted-foreground">
            Functie <span className="font-normal">(optioneel)</span>
          </Label>
          <Input id="ni-functie" name="functie" placeholder="bv. Werkvoorbereider" defaultValue={v.tekst("functie", "")} />
        </div>
      </div>

    </>
  );
}
