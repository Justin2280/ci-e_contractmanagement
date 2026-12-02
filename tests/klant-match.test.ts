import { describe, expect, it } from "vitest";
import { klantMatchSterk, scoreKlant } from "@/lib/review/proposal";
import { companyTokens } from "@/lib/normalize";

const vught = { naam: "Combinatie Vught Verdiept VOF", aliassen: [] as string[], kvk: null };
const nieuwZuid = { naam: "Bouwcombinatie Nieuw-Zuid", aliassen: ["Mobilis"], kvk: "84229764" };
const vhb = { naam: "VHB", aliassen: [] as string[], kvk: null };
const heijmans = { naam: "Heijmans Infra", aliassen: [] as string[], kvk: null };

describe("companyTokens", () => {
  it("drops legal forms and generic words", () => {
    expect(companyTokens("Bouwcombinatie Nieuw-Zuid")).toEqual(["nieuw", "zuid"]);
    expect(companyTokens("Combinatie Vught Verdiept VOF")).toEqual(["vught", "verdiept"]);
  });
});

describe("scoreKlant", () => {
  it("does not confuse two bouwcombinaties that only share a generic word", () => {
    expect(scoreKlant("Bouwcombinatie Nieuw-Zuid", vught)).toBe(0);
    expect(scoreKlant("Combinatie Nieuw-Zuid", vught)).toBe(0);
    expect(scoreKlant("Bouwcombinatie Nieuw-Zuid", nieuwZuid)).toBe(100);
  });
  it("matches on KvK regardless of the name", () => {
    expect(scoreKlant("Mobilis B.V.", nieuwZuid, "84229764")).toBe(100);
    // B-079: een afwijkende KvK sluit de klant uit; een exacte alias blijft alleen als suggestie (score 1, nooit automatisch).
    expect(scoreKlant("Mobilis B.V.", nieuwZuid, "12345678")).toBe(1);
    expect(klantMatchSterk("Mobilis B.V.", nieuwZuid, "12345678")).toBe(false);
    expect(scoreKlant("Onbekende Aannemer", nieuwZuid, "8422 9764")).toBe(100);
  });
  it("still matches abbreviations and shared distinctive words", () => {
    // B-079: een afkorting telt alleen als die letterlijk als alias bij de klant staat.
    expect(scoreKlant("Van Hattum en Blankevoort b.v.", vhb)).toBe(0);
    expect(scoreKlant("Van Hattum en Blankevoort b.v.", { naam: "Blankevoort", aliassen: ["VHB"], kvk: null })).toBeGreaterThanOrEqual(2);
    expect(scoreKlant("VHB", { naam: "Van Hattum en Blankevoort", aliassen: ["VHB"], kvk: null })).toBe(100);
    expect(scoreKlant("Heijmans", heijmans)).toBeGreaterThanOrEqual(2);
    expect(scoreKlant("Heijmans Infra B.V.", heijmans)).toBe(100);
    expect(scoreKlant("Boskalis Nederland", { naam: "Boskalis", aliassen: [], kvk: null })).toBeGreaterThanOrEqual(2);
  });
  it("does not match on a fuzzy token alone", () => {
    expect(scoreKlant("Mobilis Infra", { naam: "Mobilis Construction", aliassen: [], kvk: null })).toBeGreaterThanOrEqual(2);
    expect(scoreKlant("Dura Vermeer Infra", { naam: "Ballast Nedam Infra", aliassen: [], kvk: null })).toBe(0);
  });
});

describe("B-079: klant herkennen", () => {
  it("één gedeeld woord, een toevallige afkorting of een andere KvK is geen sterke treffer", () => {
    expect(klantMatchSterk("Gemeente Amsterdam", { naam: "Gemeente Rotterdam", aliassen: [] })).toBe(false);
    expect(klantMatchSterk("Provincie Utrecht", { naam: "Gemeente Utrecht", aliassen: [] })).toBe(false);
    expect(scoreKlant("Brouwer Aannemers Maastricht", { naam: "BAM", aliassen: [] })).toBe(0);
    expect(scoreKlant("Strukton Rail", { naam: "Strukton Civiel", aliassen: [], kvk: "12345678" }, "87654321")).toBe(0);
  });
  it("dezelfde distinctieve woorden, de KvK of de exacte naam is wel een sterke treffer", () => {
    expect(klantMatchSterk("GelreGroen Construction V.O.F.", { naam: "GelreGroen", aliassen: [] })).toBe(true);
    expect(klantMatchSterk("Onbekend", { naam: "X", aliassen: [], kvk: "84229764" }, "84229764")).toBe(true);
    expect(klantMatchSterk("Heijmans Infra B.V.", heijmans)).toBe(true);
  });
});
