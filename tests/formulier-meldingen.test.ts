import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formulierMelding, bedragVeld, waardenUit } from "@/lib/formulier-meldingen";
import { fmtBedragInvoer, fmtGetal, fmtMoney, parseBedrag } from "@/lib/format";

describe("bedragen lezen en tonen", () => {
  it("accepteert komma, punt, euroteken en duizendtallen", () => {
    expect(parseBedrag("95,50")).toBe(95.5);
    expect(parseBedrag("95.50")).toBe(95.5);
    expect(parseBedrag("€ 95,50")).toBe(95.5);
    expect(parseBedrag("1.000,50")).toBe(1000.5);
    expect(parseBedrag("1,000.50")).toBe(1000.5);
    expect(parseBedrag("1.000")).toBe(1000);
    expect(parseBedrag("95,-")).toBe(95);
    expect(parseBedrag(" 92 ")).toBe(92);
  });

  it("geeft null bij leeg en NaN bij onzin", () => {
    expect(parseBedrag("")).toBeNull();
    expect(parseBedrag("   ")).toBeNull();
    expect(parseBedrag("abc")).toBeNaN();
    expect(parseBedrag("9,5,5")).toBeNaN();
  });

  it("toont bedragen met komma, in formulieren zonder euroteken", () => {
    expect(fmtMoney("95.5").replace(/\s/g, " ")).toBe("€ 95,50");
    expect(fmtMoney(1000.5).replace(/\s/g, " ")).toBe("€ 1.000,50");
    expect(fmtBedragInvoer("95.50")).toBe("95,50");
    expect(fmtBedragInvoer("118")).toBe("118,00");
    expect(fmtBedragInvoer(null)).toBe("");
  });

  it("toont gemiddelden met een komma", () => {
    expect(fmtGetal(3.6875, 1)).toBe("3,7");
    expect(fmtGetal(4, 2)).toBe("4,00");
    expect(fmtGetal(null, 1)).toBe("—");
  });
});

describe("foutmeldingen in gewoon Nederlands", () => {
  const schema = z.object({
    tarief: bedragVeld({ verplicht: true, min: 0.01 }),
    email: z.string().email(),
    aantal: z.coerce.number().int().min(7),
    soort: z.enum(["a", "b"]),
    datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    klantId: z.string().uuid(),
    naam: z.string().trim().min(1),
  });
  const labels = {
    tarief: { label: "Uurtarief", hint: "vul een bedrag in, bijvoorbeeld 95,50" },
    email: "E-mailadres",
    aantal: "Dagen vooraf",
    soort: "Soort",
    datum: "Startdatum",
    klantId: "Klant",
    naam: "Naam",
  };

  it("noemt het veld zoals op het scherm en zegt wat er moet", () => {
    const r = schema.safeParse({ tarief: "abc", email: "geen-mail", aantal: "3", soort: "x", datum: "1-1-2026", klantId: "", naam: " " });
    expect(r.success).toBe(false);
    const m = formulierMelding(r.error!, labels);
    expect(m).toContain("Uurtarief: vul een bedrag in, bijvoorbeeld 95,50");
    expect(m).toContain("E-mailadres: geen geldig e-mailadres");
    expect(m).toContain("Dagen vooraf: moet minimaal 7 zijn");
    expect(m).toContain("Soort: maak een keuze");
    expect(m).toContain("Startdatum: vul een geldige datum in");
    expect(m).toContain("Klant: maak een keuze");
    expect(m).toContain("Naam: vul dit in");
    expect(m).not.toMatch(/Invalid|expected|received|pattern|Too small/i);
  });

  it("geeft een eigen melding uit het schema ongewijzigd door", () => {
    const s = z.object({ einde: z.string() }).refine(() => false, { message: "De einddatum ligt vóór de startdatum.", path: ["einde"] });
    const r = s.safeParse({ einde: "x" });
    expect(formulierMelding(r.error!, { einde: "Einddatum" })).toBe("Einddatum: de einddatum ligt vóór de startdatum.");
  });

  it("leest een bedrag via bedragVeld", () => {
    const s = z.object({ t: bedragVeld() });
    expect(s.parse({ t: "1.000,50" }).t).toBe(1000.5);
    expect(s.parse({ t: "" }).t).toBeNull();
    expect(s.safeParse({ t: "-5" }).success).toBe(false);
    expect(z.object({ t: bedragVeld({ verplicht: true }) }).safeParse({ t: "" }).success).toBe(false);
  });

  it("geeft de ingevulde formulierwaarden terug (zonder bestanden)", () => {
    const fd = new FormData();
    fd.set("tarief", "abc");
    fd.set("vinkje", "on");
    expect(waardenUit(fd)).toEqual({ tarief: "abc", vinkje: "on" });
  });
});
