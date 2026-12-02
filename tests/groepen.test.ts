import { describe, expect, it } from "vitest";
import { groepVan, groepeerActies, HANDMATIGE_SOORTEN, isTevredenheid, kaartenPerOnderwerp, splitsActies } from "@/lib/acties/groepen";
import { indexatieReferentie } from "@/lib/indexatie/kwartaal";
import { bewakingSamenvatting } from "@/lib/acties/weergave";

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

describe("één kaart per inzet (3D-M3)", () => {
  const today = "2026-12-02";
  const r = (id: string, soort: string, status: string, vervaldatum: string | null, k: { inzetId?: string; contractId?: string; klantId?: string } = {}, opvolgenOp: string | null = null) => ({
    id,
    soort,
    status,
    vervaldatum,
    opvolgenOp,
    inzetId: k.inzetId ?? null,
    contractId: k.contractId ?? null,
    klantId: k.klantId ?? null,
  });

  it("bundelt de acties van één inzet in één kaart, in de groep van de dringendste actie", () => {
    const { kaarten } = kaartenPerOnderwerp(
      [
        r("epker-verlenging", "verlenging_uitvragen", "verstuurd", "2026-11-12", { inzetId: "epker" }, "2026-11-29"),
        r("epker-tarief", "indexatie_voorstellen", "open", "2026-12-02", { inzetId: "epker", contractId: "job" }),
        r("epker-einde", "einde_beoordelen", "open", "2026-12-06", { inzetId: "epker" }),
        r("boris", "verlenging_uitvragen", "open", "2026-12-17", { inzetId: "boris" }),
        r("index", "indexatie_aanvragen", "open", "2026-12-18", { contractId: "vhb" }),
        r("klaar", "einde_beoordelen", "afgerond", "2026-12-01", { inzetId: "jelle" }),
      ],
      today,
    );
    expect(kaarten.nu.map((k) => k.sleutel)).toEqual(["inzet:epker"]);
    // Binnen de kaart: eerst wat nu moet, op datum; wat wacht op reactie onderaan.
    expect(kaarten.nu[0].acties.map((a) => a.id)).toEqual(["epker-tarief", "epker-einde", "epker-verlenging"]);
    expect(kaarten.binnenkort.map((k) => k.sleutel)).toEqual(["inzet:boris", "contract:vhb"]);
    expect(kaarten.wacht).toEqual([]);
  });

  it("zet acties zonder inzet bij hun contract of klant, en losse acties apart", () => {
    const { kaarten } = kaartenPerOnderwerp(
      [
        r("a", "indexatie_aanvragen", "open", "2026-12-03", { contractId: "c1" }),
        r("b", "indexatie_verwerken", "open", "2026-12-04", { contractId: "c1" }),
        r("c", "handmatig", "open", "2026-12-04", { klantId: "k1" }),
        r("d", "handmatig", "open", "2026-12-05"),
        r("e", "handmatig", "open", "2026-12-05"),
        r("f", "verlenging_uitvragen", "verstuurd", "2026-11-01", { inzetId: "i9" }, "2026-12-20"),
      ],
      today,
    );
    expect(kaarten.nu.map((k) => [k.sleutel, k.acties.length])).toEqual([
      ["contract:c1", 2],
      ["klant:k1", 1],
      ["actie:d", 1],
      ["actie:e", 1],
    ]);
    expect(kaarten.wacht.map((k) => k.sleutel)).toEqual(["inzet:i9"]);
  });

  it("haalt de kwartaalcontroles eruit als één afvinklijst, in de groep van de dringendste", () => {
    const res = kaartenPerOnderwerp(
      [
        r("k1", "einddatum_controleren", "open", "2026-10-15", { inzetId: "paul" }),
        r("k2", "einddatum_controleren", "open", "2026-12-20", { inzetId: "sander" }),
        r("t", "contract_opvragen", "open", "2026-12-02", { inzetId: "paul" }),
        r("k3", "einddatum_controleren", "genegeerd", "2026-10-15", { inzetId: "jens" }),
      ],
      today,
    );
    expect(res.kwartaalcontrole.map((a) => a.id)).toEqual(["k1", "k2"]);
    expect(res.kwartaalGroep).toBe("nu");
    expect(res.kaarten.nu.map((k) => k.sleutel)).toEqual(["inzet:paul"]);
    expect(res.kaarten.nu[0].acties.map((a) => a.id)).toEqual(["t"]);
    expect(kaartenPerOnderwerp([], today)).toEqual({ kaarten: { nu: [], binnenkort: [], wacht: [] }, kwartaalcontrole: [], kwartaalGroep: null });
  });
});

describe("bewaking indexatie en CBS in één zin (3C-F13)", () => {
  const rij = (cijfer: number | null, status: string) => ({ cijfer, status });
  it("noemt hoeveel cijfers bekend zijn en wat kan worden aangevraagd", () => {
    expect(bewakingSamenvatting([rij(4.6, "kan_worden_uitgevraagd"), rij(null, "wacht_op_cbs")])).toBe(
      "CBS-cijfer bekend voor 1 van 2 contracten; 1 indexatie kan worden aangevraagd.",
    );
    expect(bewakingSamenvatting([rij(4.6, "kan_worden_uitgevraagd"), rij(5, "kan_worden_uitgevraagd"), rij(5, "verwerkt")])).toBe(
      "CBS-cijfer bekend voor 3 van 3 contracten; 2 indexaties kunnen worden aangevraagd.",
    );
    expect(bewakingSamenvatting([rij(null, "wacht_op_cbs")])).toBe("CBS-cijfer bekend voor 0 van 1 contract; er hoeft nu niets te worden aangevraagd.");
    expect(bewakingSamenvatting([])).toBe("Geen contracten met indexatie volgens CBS.");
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
