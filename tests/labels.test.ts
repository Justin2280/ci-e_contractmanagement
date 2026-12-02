import { describe, expect, it } from "vitest";
import { aantal, eindeKort, eindeTekst, label, maandDagTekst, INDEXATIE_LABELS, TARIEF_REDEN_LABELS } from "@/lib/labels";
import { fmtAantal, fmtDateShort } from "@/lib/format";

describe("labels in plaats van ruwe waarden (B-097)", () => {
  it("geeft het label, en bij een onbekende waarde nooit de code met underscores", () => {
    expect(label(INDEXATIE_LABELS, "jaarlijks_cbs")).toBe("Jaarlijks (CBS/index)");
    expect(label(TARIEF_REDEN_LABELS, "initieel")).toBe("Begintarief");
    expect(label({}, "contract_wachten")).toBe("Contract wachten");
    expect(label(INDEXATIE_LABELS, null)).toBe("—");
  });

  it("schrijft het einde uit", () => {
    expect(eindeTekst("einde_opdracht", null, fmtDateShort)).toBe("Tot einde opdracht");
    expect(eindeTekst("ntb", null, fmtDateShort)).toBe("N.t.b.");
    expect(eindeTekst("onbepaald", null, fmtDateShort)).toBe("Onbepaald");
    expect(eindeTekst("vast", "2026-11-01", fmtDateShort)).toBe("01-11-2026");
    expect(eindeTekst(null, "2026-11-01", fmtDateShort)).toBe("01-11-2026");
  });

  it("schrijft het einde kort voor in een keuzelijst, zonder ruwe waarde of ISO-datum", () => {
    expect(eindeKort("vast", "2027-01-16")).toBe("tot 16-01-2027");
    expect(eindeKort("einde_opdracht", null)).toBe("tot einde opdracht");
    expect(eindeKort("ntb", null)).toBe("einde n.t.b.");
    expect(eindeKort("onbepaald", null)).toBe("onbepaald");
    expect(eindeKort("vast", null)).toBe("einddatum onbekend");
  });

  it("schrijft aantallen en jaarlijkse datums zoals een Nederlander ze leest", () => {
    expect(fmtAantal(634.25)).toBe("634,25");
    expect(fmtAantal(928)).toBe("928");
    expect(fmtAantal(1234.5)).toBe("1.234,5");
    expect(maandDagTekst("07-01")).toBe("1 juli");
    expect(maandDagTekst("01-01")).toBe("1 januari");
  });

  it("kiest enkelvoud of meervoud", () => {
    expect(aantal(1, "inzet", "inzetten")).toBe("1 inzet");
    expect(aantal(0, "inzet", "inzetten")).toBe("0 inzetten");
    expect(aantal(3, "mens", "mensen")).toBe("3 mensen");
  });
});
