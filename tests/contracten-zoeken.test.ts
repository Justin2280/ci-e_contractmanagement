import { describe, expect, it } from "vitest";
import { zoekContracten } from "@/lib/queries/contracten-zoeken";

/** Hertest C, punt 2: eenvoudig zoeken op /contracten (nummer, titel, klant), net zo vergevingsgezind als /inzetten (B-099). */
describe("zoeken in Contracten", () => {
  const rows = [
    { nummer: "21116-037C", titel: "Inhuurovereenkomst OVT", nummerAlternatieven: [], klant: { naam: "Bouwcombinatie Nieuw-Zuid" } },
    { nummer: "VHB-RAM-2022-005", titel: "Raamovereenkomst inhuur", nummerAlternatieven: ["InfraNL-RAM-2022-005"], klant: { naam: "Van Hattum en Blankevoort b.v." } },
    { nummer: "JOB161110", titel: "Werkopdracht Revit Modelleur (André Epker)", nummerAlternatieven: [], klant: null },
  ];
  const nummers = (q: string | undefined) => zoekContracten(rows, q).map((c) => c.nummer);

  it("zonder zoekterm: alles", () => {
    expect(nummers(undefined)).toHaveLength(3);
    expect(nummers("   ")).toHaveLength(3);
  });

  it("vindt op (een deel van) het nummer, ongevoelig voor streepjes, spaties en hoofdletters", () => {
    expect(nummers("21116-037c")).toEqual(["21116-037C"]);
    expect(nummers("vhb ram")).toEqual(["VHB-RAM-2022-005"]);
    expect(nummers("infranl")).toEqual(["VHB-RAM-2022-005"]);
  });

  it("vindt op titel (ook zonder accenten) en op klant", () => {
    expect(nummers("andre epker")).toEqual(["JOB161110"]);
    expect(nummers("nieuw zuid")).toEqual(["21116-037C"]);
    expect(nummers("Hattum")).toEqual(["VHB-RAM-2022-005"]);
    expect(nummers("bestaat niet")).toEqual([]);
  });
});
