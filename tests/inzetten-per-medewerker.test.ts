import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { inzetten, klanten, medewerkers } = await import("@/lib/db/schema");
const { listInzettenPerMedewerker } = await import("@/lib/queries/master");
const { inzettenDoorverwijzing, medewerkersDoorverwijzing, parseWeergave, parseInzetFilter } = await import("@/lib/queries/inzetten");
const { sorteerPerMedewerker } = await import("@/lib/inzetten/sort");

/** Vaste peildatum: de fase hangt niet af van de datum van vandaag. */
const today = "2026-06-01";
const ids: Record<string, string> = {};

describe("Inzetten per medewerker (A3)", () => {
  beforeAll(async () => {
    await runMigrations(db);
    const [a] = await db.insert(klanten).values({ naam: "Aannemer Alfa", naamGenormaliseerd: "aannemer alfa" }).returning();
    const [b] = await db.insert(klanten).values({ naam: "Bouwbedrijf Beta", naamGenormaliseerd: "bouwbedrijf beta" }).returning();
    ids.alfa = a.id;
    ids.beta = b.id;
    const m = async (naam: string, extra: Partial<typeof medewerkers.$inferInsert> = {}) => {
      const [r] = await db
        .insert(medewerkers)
        .values({ naam, naamGenormaliseerd: naam.toLowerCase(), ...extra })
        .returning();
      ids[naam] = r.id;
      return r.id;
    };
    const anna = await m("Anna Actief", { functie: "Constructeur" });
    const bert = await m("Bert Bank");
    await m("Cees Nooit");
    const dirk = await m("Dirk Uit", { actief: false, uitDienstOp: "2026-04-01" });
    const eva = await m("Eva Gepland");
    const frank = await m("Frank Twee");
    await db.insert(inzetten).values([
      // Anna: loopt bij Alfa, eerder beëindigd bij Beta.
      { medewerkerId: anna, klantId: a.id, status: "actief", startdatum: "2026-01-01", einddatumType: "vast", einddatum: "2026-12-31", tarief: "100.00" },
      { medewerkerId: anna, klantId: b.id, status: "beeindigd", startdatum: "2025-01-01", einddatumType: "vast", einddatum: "2025-12-31" },
      // Bert: alleen een beëindigde inzet → in dienst, op de bank.
      { medewerkerId: bert, klantId: b.id, status: "beeindigd", startdatum: "2025-06-01", einddatumType: "vast", einddatum: "2026-03-01" },
      // Dirk: uit dienst, beëindigde inzet.
      { medewerkerId: dirk, klantId: b.id, status: "beeindigd", startdatum: "2025-01-01", einddatumType: "vast", einddatum: "2026-04-01" },
      // Eva: gepland bij Alfa.
      { medewerkerId: eva, klantId: a.id, status: "actief", startdatum: "2026-09-01", einddatumType: "ntb" },
      // Frank: loopt bij Alfa, einde verstreken bij Beta.
      { medewerkerId: frank, klantId: a.id, status: "actief", startdatum: "2026-02-01", einddatumType: "einde_opdracht" },
      { medewerkerId: frank, klantId: b.id, status: "actief", startdatum: "2025-02-01", einddatumType: "vast", einddatum: "2026-05-01" },
    ]);
  });

  const overzicht = async (f: Parameters<typeof listInzettenPerMedewerker>[0]) => {
    const regels = await listInzettenPerMedewerker({ today, ...f });
    return Object.fromEntries(regels.map((r) => [r.medewerker.naam, r.inzetten.map((i) => i.klant?.naam ?? "?").sort()]));
  };

  it("toont standaard (Actueel) de medewerkers met een actuele inzet, met alleen die inzetten", async () => {
    expect(await overzicht({})).toEqual({
      "Anna Actief": ["Aannemer Alfa"],
      "Eva Gepland": ["Aannemer Alfa"],
      "Frank Twee": ["Aannemer Alfa", "Bouwbedrijf Beta"],
    });
  });

  it("het statusfilter filtert op de inzetten en toont wie er daarna nog een heeft", async () => {
    expect(await overzicht({ status: "loopt" })).toEqual({ "Anna Actief": ["Aannemer Alfa"], "Frank Twee": ["Aannemer Alfa"] });
    expect(await overzicht({ status: "einde_verstreken" })).toEqual({ "Frank Twee": ["Bouwbedrijf Beta"] });
    expect(await overzicht({ status: "gepland" })).toEqual({ "Eva Gepland": ["Aannemer Alfa"] });
  });

  it("het klantfilter werkt ook per medewerker", async () => {
    expect(await overzicht({ status: "alle", klantId: ids.beta })).toEqual({
      "Anna Actief": ["Bouwbedrijf Beta"],
      "Bert Bank": ["Bouwbedrijf Beta"],
      "Dirk Uit": ["Bouwbedrijf Beta"],
      "Frank Twee": ["Bouwbedrijf Beta"],
    });
  });

  it("geeft per medewerker of hij in dienst is", async () => {
    const regels = await listInzettenPerMedewerker({ today, status: "alle" });
    const dirk = regels.find((r) => r.medewerker.naam === "Dirk Uit")!;
    expect(dirk.medewerker.actief).toBe(false);
    expect(dirk.medewerker.uitDienstOp).toBe("2026-04-01");
    expect(regels.find((r) => r.medewerker.naam === "Anna Actief")!.medewerker).toMatchObject({ actief: true, functie: "Constructeur" });
  });

  it("filter Geen inzet: medewerkers in dienst zonder actuele inzet, met hun laatste inzet", async () => {
    const regels = await listInzettenPerMedewerker({ today, status: "geen_inzet" });
    expect(regels.map((r) => r.medewerker.naam).sort()).toEqual(["Bert Bank", "Cees Nooit"]);
    const bert = regels.find((r) => r.medewerker.naam === "Bert Bank")!;
    expect(bert.inzetten).toEqual([]);
    expect(bert.laatste).toMatchObject({ klant: "Bouwbedrijf Beta", einddatum: "2026-03-01" });
    expect(regels.find((r) => r.medewerker.naam === "Cees Nooit")!.laatste).toBeNull();
  });

  it("Geen inzet hangt af van de peildatum", async () => {
    // Op 1 januari 2026 liep Bert nog; Eva's geplande inzet telt als actueel.
    const regels = await listInzettenPerMedewerker({ today: "2026-01-01", status: "geen_inzet" });
    expect(regels.map((r) => r.medewerker.naam).sort()).toEqual(["Cees Nooit"]);
  });

  it("Geen inzet met een zoekterm zoekt op de naam", async () => {
    expect(Object.keys(await overzicht({ status: "geen_inzet", q: "cees" }))).toEqual(["Cees Nooit"]);
    expect(Object.keys(await overzicht({ status: "geen_inzet", q: "anna" }))).toEqual([]);
  });

  it("het zoekveld vindt ook medewerkers zonder (actuele) inzet", async () => {
    expect(await overzicht({ q: "cees" })).toEqual({ "Cees Nooit": [] });
    expect(await overzicht({ q: "Bert bank" })).toEqual({ "Bert Bank": [] });
    expect(await overzicht({ q: "dirk" })).toEqual({ "Dirk Uit": [] });
    // Met actuele inzet: die inzetten komen mee.
    expect(await overzicht({ q: "frank" })).toEqual({ "Frank Twee": ["Aannemer Alfa", "Bouwbedrijf Beta"] });
  });

  it("een gevonden medewerker zonder actuele inzet krijgt zijn laatste inzet erbij", async () => {
    const [bert] = await listInzettenPerMedewerker({ today, q: "bert" });
    expect(bert.laatste).toMatchObject({ klant: "Bouwbedrijf Beta" });
  });

  it("zoeken op een klant voegt geen medewerkers zonder inzet toe", async () => {
    expect(await overzicht({ q: "alfa" })).toEqual({
      "Anna Actief": ["Aannemer Alfa"],
      "Eva Gepland": ["Aannemer Alfa"],
      "Frank Twee": ["Aannemer Alfa"],
    });
  });

  it("met een klantfilter vindt de naam alleen wie bij die klant zit", async () => {
    expect(await overzicht({ q: "cees", klantId: ids.alfa })).toEqual({});
  });
});

describe("weergave en doorverwijzingen (A3)", () => {
  const url = (s: string | null) => (s ? Object.fromEntries(new URL(s, "http://x").searchParams) : null);
  const pad = (s: string | null) => (s ? new URL(s, "http://x").pathname : null);

  it("leest de weergave; Geen inzet is altijd per medewerker, nalopen altijd per inzet", () => {
    expect(parseWeergave(undefined, "actueel")).toBe("inzet");
    expect(parseWeergave("medewerker", "actueel")).toBe("medewerker");
    expect(parseWeergave("onzin", "loopt")).toBe("inzet");
    expect(parseWeergave(undefined, "geen_inzet")).toBe("medewerker");
    expect(parseWeergave("medewerker", "nalopen")).toBe("inzet");
  });

  it("kent het filter geen_inzet", () => {
    expect(parseInzetFilter("geen_inzet")).toEqual({ status: "geen_inzet", doorverwijzen: false });
  });

  it("/medewerkers gaat naar de weergave per medewerker, met behoud van de zoekterm", () => {
    expect(medewerkersDoorverwijzing({})).toBe("/inzetten?weergave=medewerker");
    const r = medewerkersDoorverwijzing({ q: "boris prins" });
    expect(pad(r)).toBe("/inzetten");
    expect(url(r)).toEqual({ weergave: "medewerker", q: "boris prins" });
    // "Toon ook uit dienst" van de oude pagina: alle inzetten, dus ook wie uit dienst is.
    expect(url(medewerkersDoorverwijzing({ toon: "uit_dienst" }))).toEqual({ weergave: "medewerker", status: "alle" });
    // Lege of meervoudige waarden worden genegeerd.
    expect(medewerkersDoorverwijzing({ q: "" })).toBe("/inzetten?weergave=medewerker");
    expect(medewerkersDoorverwijzing({ q: ["a", "b"] })).toBe("/inzetten?weergave=medewerker");
  });

  it("op /inzetten: geen doorverwijzing als de URL al klopt", () => {
    expect(inzettenDoorverwijzing({})).toBeNull();
    expect(inzettenDoorverwijzing({ weergave: "medewerker", q: "x", status: "loopt" })).toBeNull();
    expect(inzettenDoorverwijzing({ weergave: "medewerker", status: "geen_inzet" })).toBeNull();
    expect(inzettenDoorverwijzing({ status: "nalopen" })).toBeNull();
  });

  it("Geen inzet kiezen in de weergave per inzet schakelt naar per medewerker, met behoud van de rest", () => {
    const r = inzettenDoorverwijzing({ status: "geen_inzet", q: "jan", klant: "", sort: "klant", dir: "desc" });
    expect(pad(r)).toBe("/inzetten");
    expect(url(r)).toEqual({ weergave: "medewerker", status: "geen_inzet", q: "jan", sort: "klant", dir: "desc" });
    expect(url(inzettenDoorverwijzing({ weergave: "inzet", status: "geen_inzet" }))).toEqual({ weergave: "medewerker", status: "geen_inzet" });
  });

  it("nalopen kan alleen per inzet", () => {
    expect(url(inzettenDoorverwijzing({ weergave: "medewerker", status: "nalopen" }))).toEqual({ status: "nalopen" });
  });

  it("oude statuswaarden worden nog steeds omgezet, en de weergave blijft", () => {
    expect(inzettenDoorverwijzing({ status: "lopend" })).toBe("/inzetten");
    expect(url(inzettenDoorverwijzing({ status: "actief", weergave: "medewerker", klant: "k1" }))).toEqual({ status: "loopt", weergave: "medewerker", klant: "k1" });
  });
});

describe("sorteren per medewerker (A3)", () => {
  const inz = (id: string, naam: string, klant: string, startdatum: string) => ({
    id,
    medewerker: { naam },
    klant: { naam: klant },
    project: null,
    contract: null,
    contractnummerTekst: null,
    tarief: null,
    startdatum,
    einddatum: null,
    einddatumType: "ntb",
    status: "actief",
    contactpersoon: null,
    actiehouder: null,
  });
  const regel = (naam: string, inzetten: ReturnType<typeof inz>[]) => ({
    medewerker: { id: naam, naam, functie: null, actief: true, uitDienstOp: null },
    inzetten,
    laatste: null,
  });
  const regels = [
    regel("Paul van Apeldoorn", [inz("p1", "Paul van Apeldoorn", "Zeta", "2024-01-01"), inz("p2", "Paul van Apeldoorn", "Alfa", "2025-01-01")]),
    regel("Cees Zwart", []),
    regel("Boris Prins", [inz("b1", "Boris Prins", "Beta", "2023-01-01")]),
  ];
  type Regel = ReturnType<typeof regel>;
  const namen = (r: Regel[]) => r.map((x) => x.medewerker.naam);

  it("standaard op achternaam, ook wie geen inzet heeft", () => {
    expect(namen(sorteerPerMedewerker(regels, "medewerker", "asc", today))).toEqual(["Paul van Apeldoorn", "Boris Prins", "Cees Zwart"]);
    expect(namen(sorteerPerMedewerker(regels, "medewerker", "desc", today))).toEqual(["Cees Zwart", "Boris Prins", "Paul van Apeldoorn"]);
  });

  it("op een andere kolom: de inzetten binnen een medewerker op die kolom, medewerkers op hun eerste inzet, zonder inzet onderaan", () => {
    const r = sorteerPerMedewerker(regels, "klant", "asc", today);
    expect(namen(r)).toEqual(["Paul van Apeldoorn", "Boris Prins", "Cees Zwart"]);
    expect(r[0].inzetten.map((i) => i.klant?.naam)).toEqual(["Alfa", "Zeta"]);
    expect(namen(sorteerPerMedewerker(regels, "start", "asc", today))).toEqual(["Boris Prins", "Paul van Apeldoorn", "Cees Zwart"]);
  });
});
