import { describe, expect, it } from "vitest";
import { evalueerRegels, type RegelInzet } from "@/lib/rules/engine";
import { planEnquetes, type PlanInzet } from "@/lib/tevredenheid/planning";
import { looptijdVoorFacturatie } from "@/lib/facturatie/periodes";
import { DEFAULT_SETTINGS } from "@/lib/settings-schema";

// A2: de opgeslagen status zegt alleen nog of er een besluit over het einde is (beëindigd). Regels, uitnodigingen en
// facturatie moeten voor dezelfde inzetten blijven ontstaan als vroeger; de oude statussen "verlengen", "in contact"
// en "contract afwachten" gedragen zich als "actief". Wat bewust anders is, staat erbij.

const OUD_LOPEND = ["actief", "verlengen", "in_contact", "contract_wachten"] as const;

function inzet(over: Partial<RegelInzet> = {}): RegelInzet {
  return {
    id: "i1",
    medewerkerId: "m1",
    medewerkerNaam: "Walter",
    klantNaam: "Klant",
    projectNaam: null,
    status: "actief",
    startdatum: "2026-03-01",
    einddatum: "2026-12-31",
    einddatumType: "vast",
    contractId: "c1",
    contractnummerTekst: null,
    actiehouderUserId: null,
    contract: { id: "c1", nummer: "C1", indexatie: "geen", indexatieMoment: null, opzegtermijnDagen: 0, reviewStatus: "goedgekeurd", heeftDocument: true },
    ...over,
  };
}
const regels = (today: string, i: RegelInzet) => evalueerRegels({ today, settings: DEFAULT_SETTINGS, inzetten: [i] }).map((a) => a.soort);

describe("regels-engine met de oude statussen", () => {
  it("verlenging uitvragen: voor elke status zonder besluit, niet na een besluit (ook niet als het einde nog moet komen)", () => {
    for (const status of OUD_LOPEND) expect(regels("2026-11-20", inzet({ status })), status).toContain("verlenging_uitvragen");
    expect(regels("2026-11-20", inzet({ status: "beeindigd" }))).not.toContain("verlenging_uitvragen");
  });

  it("einde beoordelen bij een verstreken einddatum: voor elke status zonder besluit", () => {
    for (const status of OUD_LOPEND) expect(regels("2027-01-05", inzet({ status })), status).toContain("einde_beoordelen");
    expect(regels("2027-01-05", inzet({ status: "beeindigd" }))).not.toContain("einde_beoordelen");
  });
});

describe("contract opvragen: 'geen contract' in plaats van de status 'contract afwachten'", () => {
  const zonder = { contractId: null, contract: null, contractnummerTekst: null, einddatumType: "ntb", einddatum: null };

  it("gestart en de ingestelde termijn verstreken zonder contract: voor elke status zonder besluit", () => {
    for (const status of OUD_LOPEND) expect(regels("2026-11-20", inzet({ ...zonder, status, startdatum: "2026-11-02" })), status).toContain("contract_opvragen");
    expect(regels("2026-11-20", inzet({ ...zonder, status: "beeindigd", startdatum: "2026-11-02" }))).not.toContain("contract_opvragen");
  });

  it("BEWUST ANDERS: een inzet op 'contract afwachten' krijgt de actie niet meer op de startdatum zelf, maar na de termijn (standaard 14 dagen), zoals elke inzet", () => {
    expect(DEFAULT_SETTINGS.contractOpvragenDagenNaStart).toBe(14);
    expect(regels("2026-11-02", inzet({ ...zonder, status: "contract_wachten", startdatum: "2026-11-02" }))).not.toContain("contract_opvragen");
    expect(regels("2026-11-15", inzet({ ...zonder, status: "contract_wachten", startdatum: "2026-11-02" }))).not.toContain("contract_opvragen");
    expect(regels("2026-11-16", inzet({ ...zonder, status: "contract_wachten", startdatum: "2026-11-02" }))).toContain("contract_opvragen");
  });

  it("BEWUST ANDERS: 'contract afwachten' met een gekoppeld contract of een contractnummer vraagt geen contract meer op", () => {
    expect(regels("2026-12-20", inzet({ status: "contract_wachten", startdatum: "2026-11-02", einddatumType: "ntb", einddatum: null }))).not.toContain("contract_opvragen");
    expect(regels("2026-12-20", inzet({ ...zonder, contractnummerTekst: "X-1", status: "contract_wachten", startdatum: "2026-11-02" }))).not.toContain("contract_opvragen");
  });

  it("nog niet gestart: geen actie (een afgesproken inzet heeft daarvoor 'overeenkomst opvragen')", () => {
    expect(regels("2026-11-20", inzet({ ...zonder, startdatum: "2026-12-01" }))).not.toContain("contract_opvragen");
  });

  it("de omschrijving noemt geen status meer", () => {
    const a = evalueerRegels({ today: "2026-11-20", settings: DEFAULT_SETTINGS, inzetten: [inzet({ ...zonder, status: "contract_wachten", startdatum: "2026-11-02" })] }).find((x) => x.soort === "contract_opvragen")!;
    expect(a.omschrijving).toBe("Inzet is gestart op 02-11-2026 maar er is geen contract(nummer) bekend.");
  });
});

describe("klanttevredenheid met de oude statussen", () => {
  const plan = (over: Partial<PlanInzet>, today = "2026-04-01") =>
    planEnquetes(
      [
        {
          id: "i1",
          medewerkerId: "m1",
          medewerkerNaam: "Walter",
          klantId: "k1",
          klantNaam: "Klant",
          projectNaam: null,
          status: "actief",
          startdatum: "2026-03-01",
          einddatum: null,
          einddatumType: "ntb",
          actiehouderUserId: null,
          ...over,
        },
      ],
      { today, jaarlijksDatum: "01-15" },
    ).filter((v) => v.soort === "medewerker");

  it("medewerkerformulier: voor elke status zonder besluit, niet na een besluit", () => {
    for (const status of OUD_LOPEND) expect(plan({ status }), status).toHaveLength(1);
    expect(plan({ status: "beeindigd", einddatumType: "vast", einddatum: "2026-12-31" })).toHaveLength(0);
  });

  it("jaarlijks formulier: lopend of in het afgelopen jaar gestopt, net als vroeger", () => {
    const jaarlijks = (over: Partial<PlanInzet>) =>
      planEnquetes([{ id: "i1", medewerkerId: "m1", medewerkerNaam: "W", klantId: "k1", klantNaam: "K", projectNaam: null, status: "in_contact", startdatum: "2025-03-01", einddatum: null, einddatumType: "ntb", actiehouderUserId: null, ...over }], {
        today: "2027-01-10",
        jaarlijksDatum: "01-15",
      }).filter((v) => v.soort === "jaarlijks");
    expect(jaarlijks({})).toHaveLength(1);
    expect(jaarlijks({ status: "beeindigd", einddatumType: "vast", einddatum: "2026-06-30" })).toHaveLength(1);
    expect(jaarlijks({ status: "beeindigd", einddatumType: "vast", einddatum: "2025-06-30" })).toHaveLength(0);
  });
});

describe("facturatie: looptijd ongewijzigd", () => {
  const c = new Date("2026-01-01T10:00:00Z");
  it("oude statussen lopen tot de vaste einddatum of door; een besluit begrenst op de einddatum", () => {
    for (const status of OUD_LOPEND) {
      expect(looptijdVoorFacturatie({ status, startdatum: "2026-02-01", einddatum: "2026-06-30", einddatumType: "vast", createdAt: c })).toEqual({ van: "2026-02-01", tot: "2026-06-30" });
      expect(looptijdVoorFacturatie({ status, startdatum: "2026-02-01", einddatum: null, einddatumType: "ntb", createdAt: c })).toEqual({ van: "2026-02-01", tot: "9999-12-31" });
    }
    expect(looptijdVoorFacturatie({ status: "beeindigd", startdatum: "2026-02-01", einddatum: "2026-06-30", einddatumType: "ntb", createdAt: c })).toEqual({ van: "2026-02-01", tot: "2026-06-30" });
    expect(looptijdVoorFacturatie({ status: "beeindigd", startdatum: "2026-02-01", einddatum: null, einddatumType: "ntb", createdAt: c })).toBeNull();
  });
});
