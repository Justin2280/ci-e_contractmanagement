import { describe, expect, it } from "vitest";
import { contractOntbreekt, faseDetail, faseUitleg, heeftEindbesluit, inzetFase, oudeStatusNalopen, type FaseGegevens } from "@/lib/inzetten/fase";

// Vereenvoudiging A2: de status die de gebruiker ziet wordt uitgerekend uit de opgeslagen status (alleen "beëindigd"
// betekent nog iets: een vastgelegd besluit) en de datums. Vandaag wordt altijd meegegeven.

const T = "2026-12-02";
const basis: FaseGegevens = { status: "actief", startdatum: "2026-01-05", startdatumVoorlopig: false, einddatum: null, einddatumType: "ntb" };
const f = (over: Partial<FaseGegevens>) => inzetFase({ ...basis, ...over }, T);

describe("inzetFase", () => {
  it("loopt: gestart, geen vaste einddatum", () => {
    expect(f({})).toBe("loopt");
    expect(f({ einddatumType: "einde_opdracht" })).toBe("loopt");
    expect(f({ einddatumType: "onbepaald" })).toBe("loopt");
  });

  it("loopt: zonder startdatum (niets bekend dat ertegen spreekt)", () => {
    expect(f({ startdatum: null })).toBe("loopt");
  });

  it("gepland: startdatum in de toekomst, ook met 'nog niet definitief'", () => {
    expect(f({ startdatum: "2026-12-03" })).toBe("gepland");
    expect(f({ startdatum: "2027-01-04", startdatumVoorlopig: true })).toBe("gepland");
  });

  it("grens: start is vandaag = loopt", () => {
    expect(f({ startdatum: T })).toBe("loopt");
  });

  it("einde verstreken: soort einde vast, einddatum voorbij, geen besluit", () => {
    expect(f({ einddatumType: "vast", einddatum: "2026-12-01" })).toBe("einde_verstreken");
  });

  it("grens: einddatum is vandaag = loopt nog", () => {
    expect(f({ einddatumType: "vast", einddatum: T })).toBe("loopt");
  });

  it("soort einde niet vast met een oude einddatum: loopt (de datum telt niet)", () => {
    expect(f({ einddatumType: "einde_opdracht", einddatum: "2025-06-30" })).toBe("loopt");
    expect(f({ einddatumType: "ntb", einddatum: "2025-06-30" })).toBe("loopt");
  });

  it("vaste einddatum in de toekomst: loopt", () => {
    expect(f({ einddatumType: "vast", einddatum: "2027-06-30" })).toBe("loopt");
  });

  it("beëindigd: besluit vastgelegd en einddatum voorbij, vandaag, of leeg", () => {
    expect(f({ status: "beeindigd", einddatumType: "vast", einddatum: "2026-11-30" })).toBe("beeindigd");
    expect(f({ status: "beeindigd", einddatumType: "vast", einddatum: T })).toBe("beeindigd");
    expect(f({ status: "beeindigd", einddatumType: "ntb", einddatum: null })).toBe("beeindigd");
  });

  it("besluit met een einddatum in de toekomst: loopt nog (einde vastgelegd)", () => {
    const i = { ...basis, status: "beeindigd", einddatumType: "vast", einddatum: "2027-01-31" };
    expect(inzetFase(i, T)).toBe("loopt");
    expect(faseDetail(i, T)).toBe("loopt tot 31-01-2027 (einde vastgelegd)");
  });

  it("besluit vóór de start (bv. uit dienst gemeld voordat de inzet begon): beëindigd, niet gepland", () => {
    expect(f({ status: "beeindigd", startdatum: "2027-01-04", einddatumType: "vast", einddatum: "2027-12-31" })).toBe("beeindigd");
  });

  it("oude statussen hebben geen eigen betekenis meer: de fase volgt uit de datums", () => {
    for (const status of ["actief", "verlengen", "in_contact", "contract_wachten"]) {
      expect(f({ status })).toBe("loopt");
      expect(f({ status, startdatum: "2027-02-01" })).toBe("gepland");
      expect(f({ status, einddatumType: "vast", einddatum: "2026-10-31" })).toBe("einde_verstreken");
    }
  });
});

describe("weergave", () => {
  it("gepland toont de startdatum, met 'nog niet definitief' als dat vinkje aan staat", () => {
    expect(faseDetail({ ...basis, startdatum: "2027-01-04" }, T)).toBe("start 04-01-2027");
    expect(faseDetail({ ...basis, startdatum: "2027-01-04", startdatumVoorlopig: true }, T)).toBe("start 04-01-2027, nog niet definitief");
  });

  it("loopt en einde verstreken hebben in de lijst geen extra regel (de einddatum staat in de kolom Einde)", () => {
    expect(faseDetail({ ...basis, einddatumType: "vast", einddatum: "2026-11-22" }, T)).toBeNull();
    expect(faseDetail(basis, T)).toBeNull();
  });

  it("één regel uitleg per fase, met datums als dd-mm-jjjj", () => {
    expect(faseUitleg({ ...basis, startdatum: "2027-01-04", startdatumVoorlopig: true }, T)).toMatch(/04-01-2027.*nog niet definitief/);
    expect(faseUitleg({ ...basis, einddatumType: "vast", einddatum: "2026-11-22" }, T)).toMatch(/22-11-2026 is voorbij/);
    expect(faseUitleg({ ...basis, status: "beeindigd", einddatumType: "vast", einddatum: "2026-11-30" }, T)).toMatch(/30-11-2026/);
    expect(faseUitleg({ ...basis, status: "beeindigd", einddatumType: "vast", einddatum: "2027-01-31" }, T)).toMatch(/31-01-2027.*vastgelegd/);
    expect(faseUitleg({ ...basis, einddatumType: "vast", einddatum: "2027-06-30" }, T)).toMatch(/05-01-2026.*30-06-2027/);
    for (const i of [basis, { ...basis, startdatum: null }]) expect(faseUitleg(i, T)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

describe("contract ontbreekt", () => {
  it("geen contract gekoppeld en niet beëindigd", () => {
    expect(contractOntbreekt({ ...basis, contractId: null }, T)).toBe(true);
    expect(contractOntbreekt({ ...basis, contractId: null, startdatum: "2027-01-04" }, T)).toBe(true);
    expect(contractOntbreekt({ ...basis, contractId: "c1" }, T)).toBe(false);
  });

  it("niet bij een beëindigde inzet; wel als het einde is vastgelegd maar nog moet komen", () => {
    expect(contractOntbreekt({ ...basis, contractId: null, status: "beeindigd", einddatumType: "vast", einddatum: "2026-11-30" }, T)).toBe(false);
    expect(contractOntbreekt({ ...basis, contractId: null, status: "beeindigd", einddatumType: "vast", einddatum: "2027-01-31" }, T)).toBe(true);
  });

  it("de oude status 'contract afwachten' telt niet meer: alleen of er een contract gekoppeld is", () => {
    expect(contractOntbreekt({ ...basis, status: "contract_wachten", contractId: "c1" }, T)).toBe(false);
    expect(contractOntbreekt({ ...basis, status: "actief", contractId: null }, T)).toBe(true);
  });
});

describe("hulpjes", () => {
  it("alleen 'beëindigd' is een vastgelegd besluit", () => {
    expect(heeftEindbesluit("beeindigd")).toBe(true);
    for (const s of ["actief", "verlengen", "in_contact", "contract_wachten"]) expect(heeftEindbesluit(s)).toBe(false);
  });

  it("na te lopen: alleen de oude statussen 'In contact' en 'Verlengen'", () => {
    expect(oudeStatusNalopen("in_contact")).toBe("In contact");
    expect(oudeStatusNalopen("verlengen")).toBe("Verlengen");
    for (const s of ["actief", "contract_wachten", "beeindigd"]) expect(oudeStatusNalopen(s)).toBeNull();
  });
});
