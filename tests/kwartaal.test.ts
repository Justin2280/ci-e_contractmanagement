import { describe, expect, it } from "vitest";
import { indexatieKwartaalBron, indexatieKwartaalVan, indexatieReferentieVoorActie, kwartaalUitToelichting } from "@/lib/indexatie/kwartaal";

describe("kwartaalUitToelichting", () => {
  it("reads the quarter from the clause text", () => {
    expect(kwartaalUitToelichting("CBS 71121 Ingenieurs, index 1e kwartaal t.o.v. 1e kwartaal vorig jaar")).toBe(1);
    expect(kwartaalUitToelichting("index van het eerste kwartaal (2015=100)")).toBe(1);
    expect(kwartaalUitToelichting("Dienstenprijzen 7112, Q2 jaarmutatie")).toBe(2);
    expect(kwartaalUitToelichting("kwartaal 3 van het voorgaande jaar")).toBe(3);
    expect(kwartaalUitToelichting("CBS 7112, twee kwartalen vertraagd, afronden op halve euro")).toBeNull();
    expect(kwartaalUitToelichting(null)).toBeNull();
  });

  it("leidt het kwartaal af uit het prijspeil in de clausule (contract 21116-037C artikel 11)", () => {
    const clausule = "De tarieven zijn vast tot 1 januari 2023 daarna kan jaarlijks geïndexeerd worden volgens de CBS-norm 71121, CPA 2015. Prijspeil van prijzen in art. 11.1 is januari 2022";
    expect(kwartaalUitToelichting(clausule)).toBe(1);
    expect(kwartaalUitToelichting("CBS 7112, prijspeil mei 2024")).toBe(2);
    expect(kwartaalUitToelichting("prijspeil: oktober 2023")).toBe(4);
    // Een uitdrukkelijk kwartaal wint van het prijspeil; zonder prijspeil blijft het onbekend.
    expect(kwartaalUitToelichting("index 3e kwartaal, prijspeil januari 2022")).toBe(3);
    expect(kwartaalUitToelichting("CBS 71121, CPA 2015, jaarlijks per 1 januari")).toBeNull();
  });
});

describe("indexatieKwartaalVan", () => {
  it("prefers the explicit contract value, then the clause, then the default", () => {
    expect(indexatieKwartaalVan({ indexatieKwartaal: 4, indexatieToelichting: "1e kwartaal" })).toBe(4);
    expect(indexatieKwartaalVan({ indexatieKwartaal: null, indexatieToelichting: "index 1e kwartaal" })).toBe(1);
    expect(indexatieKwartaalVan({ indexatieKwartaal: null, indexatieToelichting: "CBS 7112" })).toBe(2);
    expect(indexatieKwartaalVan(null)).toBe(2);
  });
});

describe("indexatieKwartaalBron", () => {
  it("onderscheidt ingesteld, clausule en standaard", () => {
    expect(indexatieKwartaalBron({ indexatieKwartaal: 1 })).toBe("ingesteld");
    expect(indexatieKwartaalBron({ indexatieToelichting: "prijspeil januari 2022" })).toBe("clausule");
    expect(indexatieKwartaalBron({ indexatieToelichting: "CBS 7112" })).toBe("standaard");
    expect(indexatieKwartaalBron(null)).toBe("standaard");
  });
});

describe("kwartaal uit vrije tekst: gangbare varianten (B-055)", () => {
  it("herkent Q 1, 4e kw en maandafkortingen bij het prijspeil", () => {
    expect(kwartaalUitToelichting("index Q 1 t.o.v. vorig jaar")).toBe(1);
    expect(kwartaalUitToelichting("index per 1-1, 4e kw")).toBe(4);
    expect(kwartaalUitToelichting("CBS 7112, 3e kw.")).toBe(3);
    expect(kwartaalUitToelichting("prijspeil: jan. 2022")).toBe(1);
    expect(kwartaalUitToelichting("prijspeil okt 2023")).toBe(4);
    expect(kwartaalUitToelichting("CBS-index K2")).toBe(2);
  });

  it("leest 'CAO K1' niet als kwartaal; zonder kwartaal is de bron 'standaard' (zichtbaar)", () => {
    expect(kwartaalUitToelichting("CAO K1 verhoging")).toBeNull();
    expect(indexatieKwartaalBron({ indexatieToelichting: "CAO K1 verhoging" })).toBe("standaard");
  });
});

describe("CBS-jaar bij een conceptmail voor een indexatie-aanvraag (B-051)", () => {
  const vooraf = { indexatieWijze: "vooraf", indexatieMoment: "01-01", indexatieKwartaal: 2 };
  it("vooraf: aangevraagd na het indexatiemoment gebruikt nog steeds het cijfer van het jaar ervoor", () => {
    // Actie voor indexatie per 01-01-2027, concept gemaakt op 05-01-2027: CBS 2e kwartaal 2026, niet 2027.
    expect(indexatieReferentieVoorActie(vooraf, "indexatie_aanvragen:c1:2027", "2027-01-05")).toEqual({ jaar: 2026, kwartaal: 2 });
    expect(indexatieReferentieVoorActie(vooraf, "indexatie_aanvragen:c1:2027", "2026-11-20")).toEqual({ jaar: 2026, kwartaal: 2 });
  });
  it("achteraf: het jaar van de aanvraag zelf; zonder jaar in de sleutel de gewone referentie", () => {
    const achteraf = { indexatieWijze: "achteraf_correctie", indexatieKwartaal: 1 };
    expect(indexatieReferentieVoorActie(achteraf, "indexatie_aanvragen:c1:2026", "2027-01-10")).toEqual({ jaar: 2026, kwartaal: 1 });
    expect(indexatieReferentieVoorActie(vooraf, null, "2026-11-20")).toEqual({ jaar: 2026, kwartaal: 2 });
  });
});
