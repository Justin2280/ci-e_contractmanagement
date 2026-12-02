import { describe, expect, it } from "vitest";
import { aantal, eindeTekst, label, INDEXATIE_LABELS, TARIEF_REDEN_LABELS } from "@/lib/labels";
import { fmtDateShort } from "@/lib/format";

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

  it("kiest enkelvoud of meervoud", () => {
    expect(aantal(1, "inzet", "inzetten")).toBe("1 inzet");
    expect(aantal(0, "inzet", "inzetten")).toBe("0 inzetten");
    expect(aantal(3, "mens", "mensen")).toBe("3 mensen");
  });
});
