import { describe, expect, it } from "vitest";
import { groepVan, groepeerActies, HANDMATIGE_SOORTEN, isTevredenheid, splitsActies } from "@/lib/acties/groepen";
import { indexatieReferentie } from "@/lib/indexatie/kwartaal";

const a = (id: string, status: string, vervaldatum: string | null, opvolgenOp: string | null = null) => ({ id, status, vervaldatum, opvolgenOp });

describe("acties per urgentie", () => {
  const today = "2026-10-02";
  it("deelt in op over tijd/binnen 7 dagen, later en verstuurd", () => {
    expect(groepVan(a("1", "open", "2026-10-01"), today)).toBe("nu"); // over tijd
    expect(groepVan(a("2", "open", "2026-10-09"), today)).toBe("nu"); // precies 7 dagen
    expect(groepVan(a("3", "open", "2026-10-10"), today)).toBe("binnenkort");
    expect(groepVan(a("4", "conceptmail_klaar", "2026-10-07"), today)).toBe("nu");
    expect(groepVan(a("5", "open", null), today)).toBe("binnenkort");
    expect(groepVan(a("6", "verstuurd", "2026-09-01"), today)).toBe("wacht");
    expect(groepVan(a("7", "afgerond", "2026-10-01"), today)).toBeNull();
    expect(groepVan(a("8", "genegeerd", "2026-10-01"), today)).toBeNull();
  });

  it("sorteert op datum en zet op te volgen mails bovenaan bij 'wacht'", () => {
    const g = groepeerActies(
      [
        a("later", "open", "2026-10-17"),
        a("indexatie", "open", "2026-10-07"),
        a("boris", "open", "2026-10-12"),
        a("w1", "verstuurd", "2026-09-01", "2026-10-20"),
        a("w2", "verstuurd", "2026-09-01", "2026-09-30"),
        a("klaar", "afgerond", "2026-10-01"),
      ],
      today,
    );
    expect(g.nu.map((x) => x.id)).toEqual(["indexatie"]);
    expect(g.binnenkort.map((x) => x.id)).toEqual(["boris", "later"]);
    expect(g.wacht.map((x) => x.id)).toEqual(["w2", "w1"]);
  });
});

describe("klanttevredenheid apart van de gewone acties", () => {
  it("splitst op soort en houdt de volgorde binnen elk deel", () => {
    const rows = [
      { id: "1", soort: "einde_beoordelen" },
      { id: "2", soort: "tevredenheid_medewerker" },
      { id: "3", soort: "handmatig" },
      { id: "4", soort: "tevredenheid_jaarlijks" },
      { id: "5", soort: "contract_opvragen" },
    ];
    const { gewoon, tevredenheid } = splitsActies(rows);
    expect(gewoon.map((r) => r.id)).toEqual(["1", "3", "5"]);
    expect(tevredenheid.map((r) => r.id)).toEqual(["2", "4"]);
    expect(isTevredenheid({ soort: "tevredenheid_jaarlijks" })).toBe(true);
    expect(isTevredenheid({ soort: "verlenging_uitvragen" })).toBe(false);
    expect(splitsActies([])).toEqual({ gewoon: [], tevredenheid: [] });
  });

  it("biedt bij een handmatige actie geen soorten die nooit worden aangemaakt of dubbel zijn (W5, D8)", () => {
    expect(HANDMATIGE_SOORTEN).toContain("handmatig");
    for (const weg of ["urenbon_opvragen", "review_extractie", "opzegtermijn_let_op", "overeenkomst_opvragen", "tevredenheid_medewerker"]) {
      expect(HANDMATIGE_SOORTEN as readonly string[]).not.toContain(weg);
    }
  });
});

describe("indexatieReferentie", () => {
  it("achteraf: cijfer van het lopende jaar en het kwartaal uit de clausule", () => {
    expect(indexatieReferentie({ indexatieWijze: "achteraf_correctie", indexatieToelichting: "index 1e kwartaal t.o.v. 1e kwartaal vorig jaar" }, "2026-10-02")).toEqual({ jaar: 2026, kwartaal: 1 });
    expect(indexatieReferentie({ indexatieWijze: "achteraf_correctie" }, "2026-10-02")).toEqual({ jaar: 2026, kwartaal: 2 });
  });
  it("vooraf: cijfer van het jaar vóór het eerstvolgende indexatiemoment", () => {
    expect(indexatieReferentie({ indexatieWijze: "vooraf", indexatieMoment: "01-01" }, "2026-10-02")).toEqual({ jaar: 2026, kwartaal: 2 }); // voor 1-1-2027
    expect(indexatieReferentie({ indexatieWijze: "vooraf", indexatieMoment: "07-01" }, "2026-03-01")).toEqual({ jaar: 2025, kwartaal: 2 }); // voor 1-7-2026
  });
});
