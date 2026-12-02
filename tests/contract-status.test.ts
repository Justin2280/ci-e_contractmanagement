import { describe, expect, it } from "vitest";
import { berekenContractStatus, CONTRACT_STATUS_KEUZES, contractStatusKeuzes } from "@/lib/contracts/status";

/**
 * Vervolg-vereenvoudiging A1: de getoonde contractstatus wordt uitgerekend uit de opgeslagen status, de einddatum
 * en de soort einde. Alleen "concept" en "beëindigd" zet een mens; "verlopen" rekent de app zelf uit.
 */
describe("contractstatus uitrekenen", () => {
  const VANDAAG = "2026-12-02";
  const s = (status: string, einddatum: string | null, einddatumType: string | null = "vast") => berekenContractStatus({ status, einddatum, einddatumType }, VANDAAG);

  it("concept blijft Concept, ook met een verstreken einddatum", () => {
    expect(s("concept", null)).toMatchObject({ soort: "concept", tekst: "Concept" });
    expect(s("concept", "2025-01-31")).toMatchObject({ soort: "concept", tekst: "Concept" });
  });

  it("met de hand beëindigd blijft Beëindigd, ook met een einddatum in de toekomst", () => {
    expect(s("beeindigd", "2027-06-30")).toMatchObject({ soort: "beeindigd", tekst: "Beëindigd" });
    expect(s("beeindigd", "2025-06-30")).toMatchObject({ soort: "beeindigd", tekst: "Beëindigd" });
  });

  it("een vaste einddatum die voorbij is: Verlopen op dd-mm-jjjj (ook als de opgeslagen status actief is)", () => {
    expect(s("actief", "2026-12-01")).toEqual({ soort: "verlopen", tekst: "Verlopen op 01-12-2026", einddatum: "2026-12-01" });
    expect(s("verlopen", "2025-03-31")).toMatchObject({ soort: "verlopen", tekst: "Verlopen op 31-03-2025" });
  });

  it("einddatum is vandaag: dan loopt hij nog", () => {
    expect(s("actief", VANDAAG)).toMatchObject({ soort: "loopt", tekst: "Loopt", einddatum: VANDAAG });
  });

  it("een vaste einddatum in de toekomst: Loopt, met de einddatum erbij voor wie hem wil tonen", () => {
    expect(s("actief", "2027-12-31")).toEqual({ soort: "loopt", tekst: "Loopt", einddatum: "2027-12-31" });
  });

  it("zonder einddatum: Loopt", () => {
    expect(s("actief", null)).toEqual({ soort: "loopt", tekst: "Loopt", einddatum: null });
  });

  it("soort einde onbepaald, n.t.b. of einde opdracht met een oude datum in het veld: NIET verlopen", () => {
    for (const type of ["onbepaald", "ntb", "einde_opdracht"]) {
      expect(s("actief", "2020-01-01", type)).toEqual({ soort: "loopt", tekst: "Loopt", einddatum: null });
    }
  });

  it("zonder soort einde maar met een datum telt de datum (zoals eindeTekst)", () => {
    expect(s("actief", "2026-01-01", null)).toMatchObject({ soort: "verlopen", tekst: "Verlopen op 01-01-2026" });
  });

  it("de oude, met de hand gezette waarde verlopen zonder (verstreken) vaste einddatum: Verlopen", () => {
    expect(s("verlopen", null)).toEqual({ soort: "verlopen", tekst: "Verlopen", einddatum: null });
    expect(s("verlopen", "2027-12-31")).toEqual({ soort: "verlopen", tekst: "Verlopen", einddatum: null });
    expect(s("verlopen", "2020-01-01", "onbepaald")).toEqual({ soort: "verlopen", tekst: "Verlopen", einddatum: null });
  });

  it("rekent standaard met de Nederlandse datum van vandaag", () => {
    expect(berekenContractStatus({ status: "actief", einddatum: "2000-01-01", einddatumType: "vast" }).soort).toBe("verlopen");
    expect(berekenContractStatus({ status: "actief", einddatum: "2999-01-01", einddatumType: "vast" }).soort).toBe("loopt");
  });
});

describe("keuzes in het contractformulier", () => {
  it("biedt alleen wat een mens zet: Loopt (actief), Concept, Beëindigd", () => {
    expect(CONTRACT_STATUS_KEUZES).toEqual([
      ["actief", "Loopt (verlopen na de einddatum)"],
      ["concept", "Concept"],
      ["beeindigd", "Beëindigd"],
    ]);
    expect(contractStatusKeuzes("actief")).toEqual(CONTRACT_STATUS_KEUZES);
    expect(contractStatusKeuzes("concept")).toEqual(CONTRACT_STATUS_KEUZES);
  });

  it("houdt de oude waarde verlopen als extra keuze, zodat opslaan niets stil verandert", () => {
    expect(contractStatusKeuzes("verlopen")).toEqual([...CONTRACT_STATUS_KEUZES, ["verlopen", "Verlopen (met de hand gezet)"]]);
  });
});
