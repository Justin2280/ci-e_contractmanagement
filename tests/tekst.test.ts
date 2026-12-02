import { describe, expect, it } from "vitest";
import { bedragNl, datumNl, isoDatumsNaarNl, naamVoorAchter } from "@/lib/rules/tekst";

describe("notatie voor mensen (B-097, B-110, B-119)", () => {
  it("datums en bedragen", () => {
    expect(datumNl("2026-11-22")).toBe("22-11-2026");
    expect(datumNl(null)).toBe("?");
    expect(bedragNl(118)).toBe("€ 118,00");
    expect(bedragNl(1234.5)).toBe("€ 1.234,50");
    expect(isoDatumsNaarNl("week 44 (periode 11, afgesloten 2026-11-04)")).toBe("week 44 (periode 11, afgesloten 04-11-2026)");
  });

  it("afzendernamen als voornaam achternaam (3C-F26)", () => {
    expect(naamVoorAchter("Weert, Justin de")).toBe("Justin de Weert");
    expect(naamVoorAchter("Hage, Nancy")).toBe("Nancy Hage");
    expect(naamVoorAchter("Jong, Han de")).toBe("Han de Jong");
    expect(naamVoorAchter("Nancy Hage")).toBe("Nancy Hage");
    expect(naamVoorAchter("Magnit Global")).toBe("Magnit Global");
    // Geen persoonsnaam: niet omdraaien.
    expect(naamVoorAchter("Bouwbedrijf Jansen, B.V.")).toBe("Bouwbedrijf Jansen, B.V.");
    expect(naamVoorAchter("Epker, A. (Andre)")).toBe("Epker, A. (Andre)");
    expect(naamVoorAchter("a, b, c")).toBe("a, b, c");
    expect(naamVoorAchter(null)).toBeNull();
  });
});
