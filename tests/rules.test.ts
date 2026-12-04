import { periodeVoorDatum } from "@/lib/periods";
import { describe, expect, it } from "vitest";
import { evalueerRegels, volgendIndexatieMoment, type RegelInzet } from "@/lib/rules/engine";
import { DEFAULT_SETTINGS } from "@/lib/settings-schema";

function inzet(over: Partial<RegelInzet> = {}): RegelInzet {
  return {
    id: "i1",
    medewerkerId: "m1",
    medewerkerNaam: "Dhr. W.S. Terpstra",
    klantNaam: "GelreGroen",
    projectNaam: "ViaA15",
    status: "actief",
    startdatum: "2026-03-01",
    einddatum: "2026-09-30",
    einddatumType: "vast",
    contractId: "c1",
    contractnummerTekst: "041802483-010594",
    actiehouderUserId: "u1",
    contract: { id: "c1", nummer: "041802483-010594", indexatie: "vast", indexatieMoment: null, opzegtermijnDagen: 30, reviewStatus: "goedgekeurd", heeftDocument: true },
    ...over,
  };
}

const base = { settings: DEFAULT_SETTINGS };

describe("opzegtermijn langer dan de voorlooptijd (B-045)", () => {
  const lang = (today: string, einddatum = "2026-12-31") =>
    evalueerRegels({ ...base, today, inzetten: [inzet({ einddatum, contract: { ...inzet().contract!, opzegtermijnDagen: 90 } })] }).find((a) => a.soort === "verlenging_uitvragen");

  it("verschijnt opzegtermijn + 14 dagen voor het einde, met een uiterste datum die nog niet voorbij is", () => {
    // Instelling 60 dagen, opzegtermijn 90: drempel = max(60, 90 + 14) = 104 dagen.
    expect(lang("2026-09-17")).toBeUndefined();
    const v = lang("2026-09-18")!;
    expect(v).toBeTruthy();
    expect(v.omschrijving).toContain("uiterlijk 02-10-2026");
    expect(v.vervaldatum).toBe("2026-10-02");
  });

  it("noemt geen uiterste datum in het verleden als de inzet pas na de opzegdatum in beeld komt", () => {
    const v = lang("2026-11-20")!;
    expect(v.vervaldatum).toBe("2026-11-20");
    expect(v.omschrijving).not.toContain("uiterlijk 02-10-2026");
    expect(v.omschrijving).toContain("al verstreken");
  });
});

describe("regels-engine", () => {
  it("vraagt verlenging uit binnen de termijn, met opzegtermijn verrekend", () => {
    const out = evalueerRegels({ ...base, today: "2026-08-15", inzetten: [inzet()] });
    const v = out.find((a) => a.soort === "verlenging_uitvragen")!;
    expect(v).toBeTruthy();
    expect(v.dedupeKey).toBe("verlenging_uitvragen:i1:2026-09-30");
    expect(v.vervaldatum).toBe("2026-08-31"); // einddatum - 30 dagen
    expect(v.toegewezenUserId).toBe("u1");
  });

  it("maakt bij een verstreken einddatum een einde-beoordeling in plaats van een verlengingsverzoek", () => {
    const out = evalueerRegels({ ...base, today: "2026-10-15", inzetten: [inzet({ contract: { ...inzet().contract!, einddatum: "2026-09-30" } })] });
    expect(out.filter((a) => a.soort === "verlenging_uitvragen")).toHaveLength(0);
    const e = out.find((a) => a.soort === "einde_beoordelen")!;
    expect(e.dedupeKey).toBe("einde_beoordelen:i1:2026-09-30");
    expect(e.vervaldatum).toBe("2026-10-15");
    expect(e.omschrijving).toContain("Ook het contract");
  });

  it("vraagt op de einddatum zelf nog verlenging uit en beoordeelt het einde pas daarna", () => {
    const out = evalueerRegels({ ...base, today: "2026-09-30", inzetten: [inzet()] });
    expect(out.some((a) => a.soort === "verlenging_uitvragen")).toBe(true);
    expect(out.some((a) => a.soort === "einde_beoordelen")).toBe(false);
  });

  it("doet niets als de einddatum ver weg is", () => {
    const out = evalueerRegels({ ...base, today: "2026-04-01", inzetten: [inzet()] });
    expect(out.filter((a) => a.soort === "verlenging_uitvragen")).toHaveLength(0);
  });

  it("maakt een kwartaalcheck voor inzetten zonder vaste einddatum", () => {
    const out = evalueerRegels({ ...base, today: "2026-05-10", inzetten: [inzet({ einddatum: null, einddatumType: "onbepaald" })] });
    const c = out.find((a) => a.soort === "einddatum_controleren")!;
    expect(c.dedupeKey).toBe("einddatum_controleren:i1:2026Q2");
    expect(c.vervaldatum).toBe("2026-04-15");
  });

  it("hertest B: geen kwartaalcheck voor een inzet die pas in dit kwartaal is begonnen of nog moet beginnen", () => {
    const check = (start: string, today: string) =>
      evalueerRegels({ ...base, today, inzetten: [inzet({ startdatum: start, einddatum: null, einddatumType: "ntb" })] }).filter((a) => a.soort === "einddatum_controleren");
    // Gestart op 2 november: de controle van 15 oktober (Q4) ligt vóór de start en zou meteen "over tijd" zijn.
    expect(check("2026-11-02", "2026-12-02")).toHaveLength(0);
    // Nog niet begonnen (ook zonder het vinkje "nog niet definitief").
    expect(check("2027-02-01", "2026-12-02")).toHaveLength(0);
    // Het kwartaal erna komt de controle gewoon.
    expect(check("2026-11-02", "2027-01-05").map((a) => a.dedupeKey)).toEqual(["einddatum_controleren:i1:2027Q1"]);
  });

  it("plant indexatie per contract vóór het indexatiemoment", () => {
    const c = { id: "c2", nummer: "VHB-RAM-2022-005", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", opzegtermijnDagen: null, reviewStatus: "goedgekeurd", heeftDocument: true };
    const out = evalueerRegels({
      ...base,
      today: "2026-11-25",
      inzetten: [inzet({ id: "a", contractId: "c2", contract: c, einddatum: null, einddatumType: "einde_opdracht" }), inzet({ id: "b", medewerkerId: "m2", medewerkerNaam: "Michel Storm", contractId: "c2", contract: c, einddatum: null, einddatumType: "einde_opdracht" })],
    });
    const idx = out.filter((a) => a.soort === "indexatie_aanvragen");
    expect(idx).toHaveLength(1);
    expect(idx[0].dedupeKey).toBe("indexatie_aanvragen:c2:2027");
    expect(idx[0].omschrijving).toContain("Michel Storm");
    expect(idx[0].vervaldatum).toBe("2026-12-18");
    expect(volgendIndexatieMoment("2026-11-25", "01-01")).toBe("2027-01-01");
    expect(volgendIndexatieMoment("2026-01-01", "01-01")).toBe("2026-01-01");
  });

  it("vraagt geen indexatie bij vaste prijzen", () => {
    const out = evalueerRegels({ ...base, today: "2026-12-20", inzetten: [inzet()] });
    expect(out.filter((a) => a.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("vraagt een contract op als een gestarte inzet geen contract heeft", () => {
    const out = evalueerRegels({ ...base, today: "2026-04-01", inzetten: [inzet({ contractId: null, contract: null, contractnummerTekst: null })] });
    expect(out.find((a) => a.soort === "contract_opvragen")?.dedupeKey).toBe("contract_opvragen:i1:2026");
  });

  it("negeert beëindigde inzetten", () => {
    const out = evalueerRegels({ ...base, today: "2026-09-15", inzetten: [inzet({ status: "beeindigd" })] });
    expect(out).toHaveLength(0);
  });
});

describe("indexatie achteraf (correctie, Mobilis-praktijk)", () => {
  const achteraf = (over: Partial<NonNullable<RegelInzet["contract"]>> = {}, inzetOver: Partial<RegelInzet> = {}) =>
    inzet({
      einddatumType: "einde_opdracht",
      einddatum: null,
      tarief: 92.6,
      startdatum: "2024-01-08",
      ...inzetOver,
      contract: {
        id: "c2",
        nummer: "21116-037C",
        indexatie: "jaarlijks_cbs",
        indexatieMoment: "01-01",
        indexatieWijze: "achteraf_correctie",
        indexatieAanvraagMoment: null,
        indexatieToelichting: "CBS 7112 (voorheen 71121)",
        startdatum: "2022-07-01",
        opzegtermijnDagen: 30,
        reviewStatus: "goedgekeurd",
        heeftDocument: true,
        ...over,
      },
    });

  const cbs2 = { tekst: "CBS 7112 jaarmutatie 2e kwartaal 2026: 5,0 %", percentage: 5 };

  it("vraagt de indexatie aan zodra het CBS-cijfer bekend is, niet eerder", () => {
    // Zonder gepubliceerd cijfer is er niets uit te vragen.
    expect(evalueerRegels({ ...base, today: "2026-09-01", inzetten: [achteraf()] }).filter((a) => a.soort === "indexatie_aanvragen")).toHaveLength(0);
    const out = evalueerRegels({ ...base, today: "2026-09-01", inzetten: [achteraf()], cbs: cbs2 });
    const a = out.find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a).toBeTruthy();
    expect(a.dedupeKey).toBe("indexatie_aanvragen:c2:2026");
    // Uiterlijk het einde van de lopende 4-wekenperiode (periode 9 loopt t/m 09-09).
    expect(a.vervaldatum).toBe(periodeVoorDatum("2026-09-01").einddatum);
    expect(a.vervaldatum).toBe("2026-09-09");
    expect(a.omschrijving).toContain("Stuur het verzoek voor 09-09-2026");
    expect(a.titel).toContain("Indexatie 2026");
    expect(a.omschrijving).toContain("CBS 7112");
    expect(a.omschrijving).toContain("€ 92,60");
  });

  it("schuift de uiterlijke datum mee met de lopende periode", () => {
    const a = evalueerRegels({ ...base, today: "2026-10-02", inzetten: [achteraf()], cbs: cbs2 }).find((x) => x.soort === "indexatie_aanvragen")!;
    expect(periodeVoorDatum("2026-10-02").nummer).toBe(10);
    expect(a.vervaldatum).toBe(periodeVoorDatum("2026-10-02").einddatum);
    expect(a.vervaldatum).toBe("2026-10-07");
    expect(a.omschrijving).toContain("Stuur het verzoek voor 07-10-2026");
    // Periode 10 loopt over 5 dagen af: de bon wordt opgemaakt als die is afgesloten (zoals 2024/2025: t/m week 40).
    expect(a.omschrijving).toContain("week 1 t/m week 40 (periode 10, loopt t/m 07-10-2026) en vanaf periode 11 (week 41)");
  });

  it("gebruikt het vaste aanvraagmoment alleen bij indexatie in overleg (geen CBS-reeks om op te wachten)", () => {
    const overleg = achteraf({ indexatie: "jaarlijks_overleg", indexatieAanvraagMoment: "10-01" });
    expect(evalueerRegels({ ...base, today: "2026-09-01", inzetten: [overleg] }).filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
    const a = evalueerRegels({ ...base, today: "2026-11-17", inzetten: [overleg] }).find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.vervaldatum).toBe("2026-11-17");
    expect(a.dedupeKey).toBe("indexatie_aanvragen:c2:2026");
  });

  it("slaat het startjaar van het contract over (tarief staat vast)", () => {
    const out = evalueerRegels({ ...base, today: "2026-10-01", inzetten: [achteraf({ startdatum: "2026-03-01" })] });
    expect(out.filter((a) => a.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("gebruikt het CBS-kwartaal van het contract, sluit wie dit jaar startte uit en noemt de correctieperiode", () => {
    const cbsPerKwartaal = { 1: { tekst: "CBS 7112 jaarmutatie 1e kwartaal 2026: 2,4 %", percentage: 2.4 }, 2: { tekst: "CBS 7112 jaarmutatie 2e kwartaal 2026: 3,1 %", percentage: 3.1 } };
    const oud = achteraf({ indexatieKwartaal: 1 });
    const nieuw = achteraf({ indexatieKwartaal: 1 }, { id: "i9", medewerkerId: "m9", medewerkerNaam: "Peter Broek", startdatum: "2026-02-01", tarief: 95 });
    const out = evalueerRegels({ ...base, today: "2026-09-16", inzetten: [oud, nieuw], cbsPerKwartaal });
    const a = out.find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.omschrijving).toContain("1e kwartaal 2026: 2,4 %");
    expect(a.omschrijving).not.toContain("3,1 %");
    // 16-09-2026 valt in periode 10; de laatst afgesloten periode is 9 (week 33–36).
    expect(a.omschrijving).toContain("Tarieven staan op prijspeil 01-01-2025; indexeren naar 01-01-2026.");
    expect(a.omschrijving).toContain("week 1 t/m week 36 (periode 9, afgesloten 09-09-2026) en vanaf periode 10 (week 37)");
    expect(a.omschrijving).toContain("Betreft: Dhr. W.S. Terpstra (€ 92,60).");
    expect(a.omschrijving).toContain("Niet indexeren (gestart in 2026, prijspeil 2026): Peter Broek (start 01-02-2026)");
    expect(a.inzetId).toBe("i1");

    // Alleen mensen die dit jaar startten: niets aan te vragen.
    expect(evalueerRegels({ ...base, today: "2026-09-16", inzetten: [nieuw], cbsPerKwartaal }).filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("laat wie al op het nieuwe prijspeil staat weg en stopt als iedereen is verwerkt", () => {
    const verwerkt = achteraf({}, { id: "i2", medewerkerId: "m2", medewerkerNaam: "Jelle Schenk", laatsteTariefwijziging: "2026-01-01", tarief: 95.24 });
    const nog = achteraf({}, { laatsteTariefwijziging: "2025-01-01" });
    const out = evalueerRegels({ ...base, today: "2026-09-16", inzetten: [verwerkt, nog], cbs: cbs2 });
    const a = out.find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.omschrijving).toContain("Betreft: Dhr. W.S. Terpstra (€ 92,60).");
    expect(a.omschrijving).toContain("Al op prijspeil 2026: Jelle Schenk.");
    expect(evalueerRegels({ ...base, today: "2026-09-16", inzetten: [verwerkt], cbs: cbs2 }).filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("maakt geen actie zolang het CBS-cijfer van het contractkwartaal ontbreekt", () => {
    const out = evalueerRegels({ ...base, today: "2026-09-16", inzetten: [achteraf({ indexatieKwartaal: 1 })], cbsPerKwartaal: { 1: null }, cbs: cbs2 });
    expect(out.filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("telt beëindigde inzetten niet mee, ook niet als hun einddatum op of na 1 januari staat", () => {
    const glenn = achteraf({}, { id: "i5", medewerkerId: "m5", medewerkerNaam: "Glenn Jadoenathmisier", status: "beeindigd", einddatum: "2027-03-28", einddatumType: "vast", tarief: 77.5 });
    const broek = achteraf({}, { id: "i6", medewerkerId: "m6", medewerkerNaam: "Peter Broek", status: "beeindigd", einddatum: "2026-11-01", einddatumType: "vast" });
    const lopend = achteraf({}, { id: "i7", medewerkerId: "m7", medewerkerNaam: "Walter Terpstra" });
    const a = evalueerRegels({ ...base, today: "2026-10-02", inzetten: [glenn, broek, lopend], cbs: cbs2 }).find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.omschrijving).toContain("Betreft: Walter Terpstra (€ 92,60).");
    expect(a.omschrijving).not.toContain("Glenn");
    expect(a.omschrijving).not.toContain("Broek");
    expect(a.inzetId).toBe("i7");
    // Alleen beëindigde inzetten: niets om te indexeren.
    expect(evalueerRegels({ ...base, today: "2026-10-02", inzetten: [glenn, broek], cbs: cbs2 }).filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("laat de vooraf-variant ongemoeid", () => {
    const out = evalueerRegels({ ...base, today: "2026-11-25", inzetten: [achteraf({ indexatieWijze: "vooraf" })] });
    const a = out.find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.dedupeKey).toBe("indexatie_aanvragen:c2:2027");
  });
});

describe("tariefverhoging voorstellen zonder indexatieclausule", () => {
  const zonderClausule = (over: Partial<RegelInzet> = {}): RegelInzet =>
    inzet({
      einddatum: "2029-12-31",
      einddatumType: "vast",
      tarief: 84.25,
      laatsteTariefwijziging: "2025-04-01",
      contract: { id: "c9", nummer: "JOB161110", indexatie: "geen", indexatieMoment: null, opzegtermijnDagen: 30, reviewStatus: "goedgekeurd", heeftDocument: true },
      ...over,
    });
  const cbs = { tekst: "CBS 7112 jaarmutatie 2e kwartaal 2026: 5,0 %", percentage: 5 };

  it("fires six weeks before the anniversary of the last tariff change, with the CBS figure and a proposal", () => {
    expect(evalueerRegels({ ...base, today: "2026-01-15", inzetten: [zonderClausule()] }).some((a) => a.soort === "indexatie_voorstellen")).toBe(false);
    const out = evalueerRegels({ ...base, today: "2026-03-01", inzetten: [zonderClausule()], cbs });
    const a = out.find((x) => x.soort === "indexatie_voorstellen")!;
    expect(a).toBeTruthy();
    expect(a.dedupeKey).toBe("indexatie_voorstellen:i1:2026");
    expect(a.vervaldatum).toBe("2026-04-01");
    expect(a.omschrijving).toContain("11 maanden geleden");
    expect(a.omschrijving).toContain("CBS 7112");
    expect(a.omschrijving).toContain("88,46"); // 84,25 + 5 %
  });

  it("fires immediately when a verlenging is already open, and mentions combining them", () => {
    const out = evalueerRegels({ ...base, today: "2029-11-15", inzetten: [zonderClausule({ einddatum: "2029-12-31" })], cbs });
    expect(out.some((a) => a.soort === "verlenging_uitvragen")).toBe(true);
    const a = out.find((x) => x.soort === "indexatie_voorstellen")!;
    expect(a).toBeTruthy();
    expect(a.omschrijving).toContain("combineer");
  });

  it("stays silent within the configured period and for contracts with a clause or fixed prices", () => {
    expect(evalueerRegels({ ...base, today: "2025-10-01", inzetten: [zonderClausule()] }).some((a) => a.soort === "indexatie_voorstellen")).toBe(false);
    for (const indexatie of ["vast", "jaarlijks_cbs", "jaarlijks_overleg"]) {
      const out = evalueerRegels({ ...base, today: "2026-03-01", inzetten: [zonderClausule({ contract: { ...zonderClausule().contract!, indexatie } })], cbs });
      expect(out.some((a) => a.soort === "indexatie_voorstellen")).toBe(false);
    }
  });
});

describe("indexatie achteraf: raamcontract met meerdere nadere overeenkomsten (B-041) en periode 13 (B-053)", () => {
  const cbs = { 1: { tekst: "CBS Q1 2026 4,6 %", percentage: 4.6 } };
  const novk = (id: string, naam: string, cid: string, cstart: string, start: string): RegelInzet => ({
    id,
    medewerkerId: id,
    medewerkerNaam: naam,
    klantNaam: "NZ",
    projectNaam: null,
    status: "actief",
    startdatum: start,
    einddatum: null,
    einddatumType: "einde_opdracht",
    contractId: cid,
    contractnummerTekst: null,
    actiehouderUserId: null,
    tarief: 100,
    laatsteTariefwijziging: start,
    contract: {
      id: cid,
      nummer: cid,
      indexatie: "jaarlijks_cbs",
      indexatieMoment: "01-01",
      indexatieWijze: "achteraf_correctie",
      indexatieKwartaal: 1,
      startdatum: cstart,
      indexatieStartdatum: "2020-01-01",
      indexatieContractId: "RAAM",
      indexatieContractNummer: "RAAM",
      opzegtermijnDagen: null,
      reviewStatus: "goedgekeurd",
      heeftDocument: true,
    },
  });
  const paul = novk("paul", "Paul", "NOVK-A", "2022-01-01", "2022-02-01");
  const jan = novk("jan", "Jan", "NOVK-B", "2026-03-01", "2026-03-01");
  // Piet werkte al langer, maar valt sinds dit jaar onder een nieuwe NOVK: alleen hij valt af, niet de hele aanvraag.
  const piet = novk("piet", "Piet", "NOVK-C", "2026-02-01", "2024-05-01");

  it("maakt de aanvraag ongeacht de volgorde; een NOVK van dit jaar sluit alleen die inzet uit", () => {
    for (const volgorde of [
      [paul, jan, piet],
      [jan, piet, paul],
      [piet, paul, jan],
    ]) {
      const a = evalueerRegels({ today: "2026-10-01", settings: DEFAULT_SETTINGS, cbsPerKwartaal: cbs, inzetten: volgorde }).filter((x) => x.soort === "indexatie_aanvragen");
      expect(a.map((x) => x.dedupeKey)).toEqual(["indexatie_aanvragen:RAAM:2026"]);
      expect(a[0].omschrijving).toContain("Betreft: Paul (€ 100,00).");
      expect(a[0].omschrijving).toContain("Jan");
      expect(a[0].omschrijving).toContain("Piet");
      expect(a[0].inzetId).toBe("paul");
    }
  });

  it("het eerste jaar van het raamcontract (niet van een NOVK) slaat de aanvraag over", () => {
    const nieuwRaam = { ...paul, contract: { ...paul.contract!, indexatieStartdatum: "2026-01-15" } };
    expect(evalueerRegels({ today: "2026-10-01", settings: DEFAULT_SETTINGS, cbsPerKwartaal: cbs, inzetten: [nieuwRaam] }).filter((x) => x.soort === "indexatie_aanvragen")).toHaveLength(0);
  });

  it("noemt in de laatste week van periode 13 periode 1 van het volgende jaar, niet periode 14 (week 53)", () => {
    const a = evalueerRegels({ today: "2026-12-28", settings: DEFAULT_SETTINGS, cbsPerKwartaal: cbs, inzetten: [paul] }).find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.omschrijving).not.toContain("periode 14");
    expect(a.omschrijving).not.toContain("week 53");
    expect(a.omschrijving).toContain("t/m week 52 (periode 13, loopt t/m 31-12-2026) en vanaf periode 1 van 2027 het nieuwe tarief");
  });
});

describe("toelichtingen in gewone notatie (B-097, B-110)", () => {
  const ISO = /\b\d{4}-\d{2}-\d{2}\b/;
  const BEDRAG_MET_PUNT = /€ \d+\.\d{2}\b/;

  it("verlenging: dd-mm-jjjj, ook bij de opzegdatum; de sleutel blijft gelijk", () => {
    const v = evalueerRegels({ ...base, today: "2026-08-15", inzetten: [inzet()] }).find((a) => a.soort === "verlenging_uitvragen")!;
    // Geen aantal dagen in de opgeslagen tekst: dat rekent het scherm uit (zie tests/tekst.test.ts).
    expect(v.omschrijving).toContain("Inzet eindigt op 30-09-2026. ");
    expect(v.omschrijving).not.toMatch(/over \d+ dagen/);
    expect(v.omschrijving).toContain("uiterlijk 31-08-2026 duidelijkheid");
    expect(v.omschrijving).not.toMatch(ISO);
    expect(v.dedupeKey).toBe("verlenging_uitvragen:i1:2026-09-30");
  });

  it("einde beoordelen: dd-mm-jjjj, ook voor het contract", () => {
    const e = evalueerRegels({ ...base, today: "2026-10-15", inzetten: [inzet({ contract: { ...inzet().contract!, einddatum: "2026-09-30" } })] }).find((a) => a.soort === "einde_beoordelen")!;
    expect(e.omschrijving).toContain("De inzet liep tot 30-09-2026 en staat nog op lopend.");
    expect(e.omschrijving).toContain("liep af op 30-09-2026");
    expect(e.omschrijving).not.toMatch(ISO);
    expect(e.dedupeKey).toBe("einde_beoordelen:i1:2026-09-30");
  });

  it("tariefvoorstel: datum dd-mm-jjjj en bedragen met komma", () => {
    const zonder = inzet({ einddatum: "2029-12-31", tarief: 118, laatsteTariefwijziging: "2024-01-01", contract: { ...inzet().contract!, indexatie: "geen" } });
    const cbs = { tekst: "CBS 7112 jaarmutatie 2e kwartaal 2026: 5,04 %", percentage: 5.04 };
    const a = evalueerRegels({ ...base, today: "2026-12-02", inzetten: [zonder], cbs }).find((x) => x.soort === "indexatie_voorstellen")!;
    expect(a.omschrijving).toContain("Laatste tariefwijziging 01-01-2024 (35 maanden geleden)");
    expect(a.omschrijving).toContain("huidig tarief € 118,00");
    expect(a.omschrijving).toContain("voorstel € 123,95");
    expect(a.omschrijving).not.toMatch(ISO);
    expect(a.omschrijving).not.toMatch(BEDRAG_MET_PUNT);
  });

  it("indexatie vooraf en achteraf: dd-mm-jjjj en bedragen met komma", () => {
    const c = { id: "c2", nummer: "VHB-RAM-2022-005", indexatie: "jaarlijks_cbs", indexatieMoment: "01-01", opzegtermijnDagen: null, reviewStatus: "goedgekeurd", heeftDocument: true };
    const vooraf = evalueerRegels({ ...base, today: "2026-11-25", inzetten: [inzet({ contract: c, einddatum: null, einddatumType: "einde_opdracht" })] }).find((a) => a.soort === "indexatie_aanvragen")!;
    expect(vooraf.omschrijving).toContain("Tarieven worden per 01-01-2027 geïndexeerd");
    expect(vooraf.dedupeKey).toBe("indexatie_aanvragen:c2:2027");

    const achteraf = inzet({
      einddatum: null,
      einddatumType: "einde_opdracht",
      tarief: 1234.5,
      startdatum: "2024-01-08",
      contract: { ...c, nummer: "21116-037C", indexatieWijze: "achteraf_correctie", startdatum: "2022-07-01" },
    });
    const nieuw = { ...achteraf, id: "i9", medewerkerId: "m9", medewerkerNaam: "Peter Broek", startdatum: "2026-02-01" };
    const cbs = { tekst: "CBS 7112 jaarmutatie 2e kwartaal 2026: 5,0 %", percentage: 5 };
    const a = evalueerRegels({ ...base, today: "2026-09-16", inzetten: [achteraf, nieuw], cbs }).find((x) => x.soort === "indexatie_aanvragen")!;
    expect(a.omschrijving).toContain("Tarieven staan op prijspeil 01-01-2025");
    expect(a.omschrijving).toContain("(€ 1.234,50)");
    expect(a.omschrijving).toContain("Peter Broek (start 01-02-2026)");
    expect(a.omschrijving).toContain("(periode 9, afgesloten 09-09-2026)");
    expect(a.omschrijving).not.toMatch(ISO);
    expect(a.omschrijving).not.toMatch(BEDRAG_MET_PUNT);
    expect(a.dedupeKey).toBe("indexatie_aanvragen:c2:2026");
  });

  it("contract opvragen: dd-mm-jjjj", () => {
    const zonderContract = { contractId: null, contract: null, contractnummerTekst: null };
    // A2: de status "contract afwachten" heeft geen eigen tekst meer; dezelfde inzet krijgt de gewone omschrijving.
    const wacht = evalueerRegels({ ...base, today: "2026-11-20", inzetten: [inzet({ ...zonderContract, status: "contract_wachten", startdatum: "2026-11-02" })] }).find((a) => a.soort === "contract_opvragen")!;
    expect(wacht.omschrijving).toContain("gestart op 02-11-2026");
    const zonder = evalueerRegels({ ...base, today: "2026-04-01", inzetten: [inzet(zonderContract)] }).find((a) => a.soort === "contract_opvragen")!;
    expect(zonder.omschrijving).toContain("Inzet is gestart op 01-03-2026");
    expect(zonder.dedupeKey).toBe("contract_opvragen:i1:2026");
  });
});
