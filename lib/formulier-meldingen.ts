import { z } from "zod";
import { parseBedrag } from "@/lib/format";

/**
 * Leesbare foutmeldingen voor formulieren (B-104, 3C-F14): de naam van het veld zoals die op het scherm staat,
 * gevolgd door wat de gebruiker moet doen. Geen Engelse zod-teksten, regex of veldnamen uit de code.
 */

export type VeldLabel = string | { label: string; hint?: string };
export type VeldLabels = Record<string, VeldLabel>;

const eersteKlein = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

function uitleg(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case "custom":
      return eersteKlein(issue.message.replace(/\.$/, "")) + (issue.message.endsWith(".") ? "." : "");
    case "invalid_type":
      if (issue.input === undefined || issue.input === null || issue.input === "") return "vul dit in";
      if (issue.expected === "number") return "vul een getal in";
      return "ongeldige invoer";
    case "too_small": {
      const min = Number(issue.minimum);
      if (issue.origin === "string") return min <= 1 ? "vul dit in" : `vul minimaal ${min} tekens in`;
      if (issue.origin === "number") return issue.inclusive === false ? `moet groter zijn dan ${String(min).replace(".", ",")}` : `moet minimaal ${String(min).replace(".", ",")} zijn`;
      return "vul dit in";
    }
    case "too_big": {
      const max = Number(issue.maximum);
      if (issue.origin === "string") return `mag hoogstens ${max} tekens lang zijn`;
      if (issue.origin === "number") return `mag hoogstens ${String(max).replace(".", ",")} zijn`;
      return "te veel";
    }
    case "invalid_format":
      if (issue.format === "email") return "geen geldig e-mailadres";
      if (issue.format === "uuid" || issue.format === "guid") return "maak een keuze uit de lijst";
      if (issue.format === "url") return "geen geldige link";
      if (issue.format === "date" || (issue.format === "regex" && "pattern" in issue && String(issue.pattern).includes("\\d{4}-\\d{2}-\\d{2}"))) return "vul een geldige datum in";
      return "controleer de invoer";
    case "invalid_value":
      return "maak een keuze uit de lijst";
    default:
      return "controleer de invoer";
  }
}

/** Zet de fouten van een zod-validatie om in één leesbare melding: "Uurtarief: vul een bedrag in, bijvoorbeeld 95,50." */
export function formulierMelding(error: z.ZodError, labels: VeldLabels = {}): string {
  const regels: string[] = [];
  const gezien = new Set<string>();
  for (const issue of error.issues) {
    const veld = String(issue.path[0] ?? "");
    if (gezien.has(veld)) continue; // één melding per veld
    gezien.add(veld);
    const l = labels[veld];
    const label = typeof l === "string" ? l : l?.label;
    const hint = typeof l === "object" ? l.hint : undefined;
    // De hint bij het veld zegt wat er wel mag; zonder hint een eigen melding uit het schema of de vertaling van de foutsoort.
    const tekst = hint ?? uitleg(issue);
    if (label) regels.push(`${label}: ${tekst}`);
    else if (issue.code === "custom") regels.push(issue.message);
    else regels.push(`${tekst[0].toUpperCase()}${tekst.slice(1)}`);
  }
  return regels.join(" · ");
}

/** Bedragveld: accepteert 95,50 / 95.50 / € 95,50 / 1.000,50; leeg wordt null (tenzij verplicht). */
export function bedragVeld(opts: { verplicht?: boolean; min?: number; max?: number } = {}) {
  const { verplicht = false, min = 0, max = 10000 } = opts;
  return z
    .string()
    .optional()
    .transform((v) => parseBedrag(v ?? ""))
    .refine((v) => (v === null ? !verplicht : Number.isFinite(v) && v >= min && v < max), {
      message: verplicht ? "Vul een bedrag in, bijvoorbeeld 95,50." : "Vul een bedrag in, bijvoorbeeld 95,50, of laat het leeg.",
    });
}

/** De ingevulde tekstwaarden uit een formulier, om ze bij een fout terug te zetten (bestanden blijven buiten). */
export function waardenUit(formData: FormData): Record<string, string> {
  const uit: Record<string, string> = {};
  for (const [k, v] of formData.entries()) {
    if (k.startsWith("$ACTION")) continue;
    if (typeof v === "string") uit[k] = v;
  }
  return uit;
}
