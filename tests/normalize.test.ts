import { describe, expect, it } from "vitest";
import { normalizePersonName, personMatchKey, normalizeCompanyName, normalizeContractNumber, vergelijkPersoon } from "@/lib/normalize";

describe("normalize", () => {
  it("normalises person names from different sources", () => {
    expect(normalizePersonName("Dhr. W.S. Terpstra")).toBe("terpstra ws");
    expect(normalizePersonName("Dhr W.S. Terpstra ")).toBe("terpstra ws");
    expect(personMatchKey("Walter Terpstra")).toBe("terpstra w");
    expect(personMatchKey("Dhr. W.S. Terpstra")).toBe("terpstra w");
    expect(personMatchKey("Epker, A. (Andre)")).toBe("epker a");
    expect(personMatchKey("Dhr A. Epker ")).toBe("epker a");
    expect(personMatchKey("Fisseha Semere")).toBe("semere f");
    expect(personMatchKey("Dhr S. Fisseha ")).toBe("fisseha s");
    expect(personMatchKey("Dhr. K.J. van Dulst")).toBe("dulst k");
    expect(personMatchKey("Michel Storm")).toBe("storm m");
  });

  it("normalises company names and contract numbers", () => {
    expect(normalizeCompanyName("Boskalis Nederland B.V.")).toBe("boskalis nederland");
    expect(normalizeCompanyName("GelreGroen Construction V.O.F.")).toBe("gelregroen construction");
    expect(normalizeContractNumber(" VHB-RAM-2022-005 NOVK -004 ")).toBe("VHB-RAM-2022-005NOVK-004");
  });
});

describe("B-070: naamgenoten vallen niet samen", () => {
  it("de genormaliseerde naam is volledig: alleen echt gelijke namen botsen", () => {
    expect(normalizePersonName("Jan de Vries")).not.toBe(normalizePersonName("Johan de Vries"));
    expect(normalizePersonName("Jan de Vries")).not.toBe(normalizePersonName("J. de Vries"));
    expect(normalizePersonName("J. van den Berg")).not.toBe(normalizePersonName("J. van der Berg"));
    expect(normalizePersonName("de Vries")).not.toBe(normalizePersonName("Dirk Vries"));
    // Dezelfde persoon in andere schrijfwijze blijft gelijk.
    expect(normalizePersonName("Dhr. Jan de Vries")).toBe(normalizePersonName("jan  de vries"));
    expect(normalizePersonName("Vries, Jan de")).toBe(normalizePersonName("Jan de Vries"));
    expect(normalizePersonName("Hage, Nancy")).toBe(normalizePersonName("Nancy Hage"));
    expect(normalizePersonName("W. S. Terpstra")).toBe(normalizePersonName("W.S. Terpstra"));
  });
  it("tussenvoegsel 'de' telt niet als voorletter; de kandidaatsleutel blijft achternaam + eerste voorletter", () => {
    expect(personMatchKey("Jan de Vries")).toBe("vries j");
    expect(personMatchKey("de Vries")).toBe("vries");
    expect(personMatchKey("Jan van der Berg")).toBe("berg j");
    expect(personMatchKey("Weert, Justin de")).toBe("weert j");
  });
  it("vergelijkPersoon: alleen de achternaam is een zwakke treffer", () => {
    expect(vergelijkPersoon("Walter Terpstra", "Karin Terpstra")).toBe("zwak");
    expect(vergelijkPersoon("Walter Terpstra", "W.S. Terpstra")).toBe("sterk");
    expect(vergelijkPersoon("Walter Terpstra", "Dhr. Walter Terpstra")).toBe("zelfde");
    expect(vergelijkPersoon("Jan de Vries", "Johan de Vries")).toBe("zwak");
    expect(vergelijkPersoon("J. van den Berg", "Jan van der Berg")).toBe("zwak");
    expect(vergelijkPersoon("J. de Vries", "Jan de Vries")).toBe("sterk");
    expect(vergelijkPersoon("Terpstra", "Walter Terpstra")).toBe("zwak");
    expect(vergelijkPersoon("Walter Terpstra", "Walter Jansen")).toBe("geen");
  });
});
