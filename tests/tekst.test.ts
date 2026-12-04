import { describe, expect, it } from "vitest";
import { bedragNl, dagenTot, datumNl, isoDatumsNaarNl, naamVoorAchter, toelichtingVoorWeergave } from "@/lib/rules/tekst";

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

describe("toelichting van een actie: het aantal dagen wordt bij het tonen uitgerekend", () => {
  const VANDAAG = "2026-12-03";

  it("een oude, opgeslagen tekst (jjjj-mm-dd en 'over 60 dagen' van 1 november) toont de datum en het aantal dagen van vandaag", () => {
    expect(toelichtingVoorWeergave("Inzet eindigt op 2026-12-31 (over 60 dagen).", VANDAAG)).toBe("Inzet eindigt op 31-12-2026 (over 28 dagen).");
    expect(toelichtingVoorWeergave("Inzet eindigt op 2026-12-31 (over 57 dagen). Opzegtermijn 14 dagen: uiterlijk 2026-12-17 duidelijkheid.", VANDAAG)).toBe(
      "Inzet eindigt op 31-12-2026 (over 28 dagen). Opzegtermijn 14 dagen: uiterlijk 17-12-2026 duidelijkheid.",
    );
  });

  it("de nieuwe opgeslagen tekst (zonder aantal dagen) krijgt het aantal dagen erbij", () => {
    expect(toelichtingVoorWeergave("Inzet eindigt op 31-12-2026.", VANDAAG)).toBe("Inzet eindigt op 31-12-2026 (over 28 dagen).");
    expect(toelichtingVoorWeergave("Inzet eindigt op 31-12-2026.", "2026-12-04")).toBe("Inzet eindigt op 31-12-2026 (over 27 dagen).");
  });

  it("morgen, vandaag, gisteren en geleden", () => {
    expect(dagenTot("2026-12-04", VANDAAG)).toBe("morgen");
    expect(dagenTot("2026-12-03", VANDAAG)).toBe("vandaag");
    expect(dagenTot("2026-12-02", VANDAAG)).toBe("gisteren");
    expect(dagenTot("2026-11-30", VANDAAG)).toBe("3 dagen geleden");
    expect(toelichtingVoorWeergave("Inzet eindigt op 30-11-2026 (over 0 dagen).", VANDAAG)).toBe("Inzet eindigt op 30-11-2026 (3 dagen geleden).");
  });

  it("andere toelichtingen blijven gelijk, op de datumnotatie na; leeg blijft leeg", () => {
    expect(toelichtingVoorWeergave("Tarieven worden per 01-01-2027 geïndexeerd (indexformule). Betreft: A, B.", VANDAAG)).toBe("Tarieven worden per 01-01-2027 geïndexeerd (indexformule). Betreft: A, B.");
    expect(toelichtingVoorWeergave("De inzet liep tot 2026-11-30 en staat nog op lopend.", VANDAAG)).toBe("De inzet liep tot 30-11-2026 en staat nog op lopend.");
    expect(toelichtingVoorWeergave(null, VANDAAG)).toBeNull();
    expect(toelichtingVoorWeergave("", VANDAAG)).toBeNull();
  });

  it("een handmatig getypte toelichting blijft staan: een datum die niet bestaat geeft geen 'NaN dagen', en '(over 3 dagen)' elders verdwijnt niet", () => {
    expect(toelichtingVoorWeergave("Inzet eindigt op 31-02-2026", VANDAAG)).toBe("Inzet eindigt op 31-02-2026");
    expect(toelichtingVoorWeergave("Inzet eindigt op 12-34-5678 (over 9 dagen).", VANDAAG)).toBe("Inzet eindigt op 12-34-5678 (over 9 dagen).");
    expect(toelichtingVoorWeergave("Bel de klant terug (over 3 dagen).", VANDAAG)).toBe("Bel de klant terug (over 3 dagen).");
    expect(toelichtingVoorWeergave("Inzet eindigt op 29-02-2028.", VANDAAG)).toBe("Inzet eindigt op 29-02-2028 (over 453 dagen).");
  });
});

