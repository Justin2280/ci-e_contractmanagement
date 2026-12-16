import { z } from "zod";
import { voegToeslagregelsSamen } from "@/lib/inzetten/toeslag";

/**
 * Structured-output schemas for the LLM steps. Keep fields nullable rather
 * than optional so the model always emits the full shape.
 */

export const MailClassificationSchema = z.object({
  classificatie: z.enum(["contract", "verlenging_of_tarievenbrief", "opzegging", "planning_update", "indexatie_akkoord", "inzetafspraak", "overig"]),
  toelichting: z.string().describe("Eén of twee zinnen in het Nederlands waarom deze classificatie."),
  vertrouwen: z.number().min(0).max(1),
});
export type MailClassification = z.infer<typeof MailClassificationSchema>;

export const ContractSoortSchema = z.enum([
  "raamovereenkomst",
  "nadere_overeenkomst",
  "overeenkomst_van_opdracht",
  "inhuur",
  "tarievenbrief",
  "verlenging",
  "overig",
]);

export const EinddatumTypeSchema = z.enum(["vast", "ntb", "onbepaald", "einde_opdracht"]);
export const IndexatieSoortSchema = z.enum(["onbekend", "geen", "vast", "jaarlijks_cbs", "jaarlijks_overleg"]);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Datum als YYYY-MM-DD");

export const TariefHistorieRegelSchema = z.object({
  bedrag: z.number().describe("Uurtarief in euro exclusief btw"),
  geldigVanaf: isoDate.describe("Ingangsdatum van dit tarief"),
  toelichting: z.string().nullable().describe("Reden/mutatie, bv. 'verhoging 4,2%' of 'contractverlenging'"),
});

export const ExtractedPersoonSchema = z.object({
  naam: z.string().describe("Volledige naam van de ingezette medewerker zoals in het document"),
  functie: z.string().nullable().describe("Functie/rol, bv. constructeur, site engineer, modelleur"),
  tarief: z.number().nullable().describe("Uurtarief in euro exclusief btw"),
  tariefGeldigVanaf: isoDate.nullable(),
  tariefHistorie: z.array(TariefHistorieRegelSchema).default([]).describe("Alle tarieven met ingangsdatum uit het document, oud naar nieuw"),
  startdatum: isoDate.nullable(),
  einddatum: isoDate.nullable().describe("Alleen bij een vaste einddatum; 'Q3 2026' wordt de laatste dag van dat kwartaal"),
  einddatumType: EinddatumTypeSchema,
  inzetOmvang: z.string().nullable().describe("Bv. '40 uur per week', '2-3 dagen per week'"),
});

export const ExtractedTariefSchema = z.object({
  functie: z.string().nullable(),
  /** Het kale tarief (zonder toeslag). */
  bedrag: z.number(),
  /** Het tarief inclusief toeslag (bv. kolom "incl. ICT"), als het document een aparte toeslag noemt; anders null. */
  bedragInclToeslag: z.number().nullable().default(null),
  toeslagToelichting: z.string().nullable().default(null),
  geldigVanaf: isoDate.nullable(),
  toelichting: z.string().nullable(),
});

export const ExtractedContactpersoonSchema = z.object({
  naam: z.string(),
  email: z.string().nullable(),
  telefoon: z.string().nullable(),
  rol: z.string().nullable(),
  organisatie: z.string().nullable(),
});

export const BronverwijzingSchema = z.object({
  veld: z.string().describe("Naam van het geëxtraheerde veld"),
  pagina: z.number().int().nullable(),
  citaat: z.string().nullable().describe("Korte letterlijke passage uit het document"),
});

export const ContractExtractionSchema = z.object({
  contractnummer: z.string().nullable().describe("Kenmerk/contractnummer, bv. 'VHB-RAM-2022-005 NOVK-006', 'ICM2125374', 'JOB161110'"),
  contractnummerAlternatieven: z
    .array(z.string())
    .default([])
    .describe("Andere kenmerken waaronder hetzelfde contract in het document wordt genoemd, bv. 'InfraNL-RAM-2022-005' naast 'VHB-RAM-2022-005'"),
  parentContractnummer: z.string().nullable().describe("Nummer van de raam-/basisovereenkomst waar dit document onder valt, indien genoemd"),
  soort: ContractSoortSchema,
  titel: z.string().nullable().describe("Korte titel, bv. 'Inzet coördinator site engineering N516'"),
  opdrachtgever: z
    .object({
      naam: z.string().nullable().describe("Contractpartij/opdrachtgever (niet CI-Engineers)"),
      kvk: z.string().nullable(),
      adres: z.string().nullable(),
    })
    .nullable(),
  intermediair: z.string().nullable().describe("Tussenpartij zoals Magnit/Brainnet als het contract via een broker loopt"),
  eindklant: z.string().nullable().describe("Uiteindelijke klant/principaal als die afwijkt van de opdrachtgever, bv. Haskoning, Rijkswaterstaat"),
  project: z
    .object({
      naam: z.string().nullable(),
      code: z.string().nullable(),
      locatie: z.string().nullable(),
    })
    .nullable(),
  personen: z.array(ExtractedPersoonSchema).describe("Alle ingezette medewerkers van CI-Engineers met hun tarief en periode"),
  tarieven: z.array(ExtractedTariefSchema).describe("Tarieventabel per functie (raamcontract/tarievenbrief); leeg als tarieven per persoon zijn"),
  startdatum: isoDate.nullable(),
  einddatum: isoDate.nullable(),
  einddatumType: EinddatumTypeSchema,
  opzegtermijn: z
    .object({
      dagen: z.number().int().nullable().describe("Opzegtermijn in dagen (1 maand = 30, 2 weken = 14)"),
      toelichting: z.string().nullable().describe("Bv. '1 maand door opdrachtgever, 3 maanden door dienstverlener'"),
    })
    .nullable(),
  verlengingAfspraak: z.string().nullable().describe("Hoe verlenging geregeld is, bv. 'in overleg', 'klant meldt 1 maand vooraf'"),
  indexatie: z.object({
    soort: IndexatieSoortSchema,
    moment: z.string().nullable().describe("MM-DD van het jaarlijkse indexatiemoment, meestal 01-01"),
    toelichting: z.string().nullable().describe("Indexformule/-bron, bv. 'CBS 7112, 2 kwartalen vertraagd, afronden op halve euro'"),
    kwartaal: z.number().int().min(1).max(4).nullable().optional().describe("CBS-kwartaal waarvan de (jaar)mutatie geldt, als de clausule dat noemt"),
  }),
  betalingstermijnDagen: z.number().int().nullable(),
  facturatie: z
    .object({
      frequentie: z.string().nullable().describe("Bv. '4-wekelijks', 'maandelijks'"),
      eisen: z.string().nullable().describe("Ontvangstbon, referentie, portal, één pdf, etc."),
      email: z.string().nullable(),
    })
    .nullable(),
  contactpersonen: z.array(ExtractedContactpersoonSchema),
  getekendOp: isoDate.nullable(),
  mutaties: z
    .array(z.object({ datum: isoDate.nullable(), omschrijving: z.string() }))
    .default([])
    .describe("Mutatie-/verlengingshistorie uit het document, bv. 'Mutatie 28-03-2025: tariefaanpassing naar € 84,25'"),
  samenvatting: z.string().describe("3-6 zinnen in het Nederlands: wat, wie, hoe lang, tarief, bijzonderheden"),
  onzekerheden: z.array(z.string()).describe("Velden die niet zeker zijn of ontbreken, in het Nederlands"),
  bronverwijzingen: z.array(BronverwijzingSchema),
});
export type ContractExtraction = z.infer<typeof ContractExtractionSchema>;

// ---------------------------------------------------------------------------
// Lenient schema voor het antwoord van het model.
//
// De extractie gebruikt géén afgedwongen structured output meer: de API
// compileert het JSON-schema dan tot een grammatica en die is voor dit schema
// te groot ("compiled grammar is too large"). Het model krijgt het canonieke
// schema in de prompt en antwoordt met JSON; dat parsen we met dit soepele
// schema (tekst mag "" of null zijn, datums worden gecontroleerd) en zetten we
// met `fromWire()` om naar het canonieke `ContractExtraction`.
// ---------------------------------------------------------------------------

const wireText = (desc: string) => z.string().nullable().describe(`${desc}. Leeg of null als onbekend`);
const wireDate = (desc = "Datum") => z.string().nullable().describe(`${desc} als YYYY-MM-DD, of null als onbekend`);

export const TariefHistorieRegelWireSchema = z.object({
  bedrag: z.number().describe("Uurtarief in euro exclusief btw"),
  geldigVanaf: z.string().describe("Ingangsdatum van dit tarief als YYYY-MM-DD"),
  toelichting: wireText("Reden/mutatie, bv. 'verhoging 4,2%' of 'contractverlenging'"),
});

export const ExtractedPersoonWireSchema = z.object({
  naam: z.string().describe("Volledige naam van de ingezette medewerker zoals in het document"),
  functie: wireText("Functie/rol, bv. constructeur, site engineer, modelleur"),
  tarief: z.number().nullable().describe("Uurtarief in euro exclusief btw; null als onbekend"),
  tariefGeldigVanaf: wireDate("Ingangsdatum van het tarief"),
  tariefHistorie: z.array(TariefHistorieRegelWireSchema).default([]).describe("Alle tarieven met ingangsdatum uit het document, oud naar nieuw; leeg als er maar één tarief is"),
  startdatum: wireDate("Startdatum van de inzet"),
  einddatum: wireDate("Einddatum; alleen bij een vaste einddatum, 'Q3 2026' wordt de laatste dag van dat kwartaal"),
  einddatumType: EinddatumTypeSchema,
  inzetOmvang: wireText("Bv. '40 uur per week', '2-3 dagen per week'"),
});

export const ExtractedTariefWireSchema = z.object({
  functie: wireText("Functie waarvoor het tarief geldt"),
  bedrag: z.number().describe("Uurtarief zonder toeslag (het kale tarief)"),
  bedragInclToeslag: z
    .number()
    .nullable()
    .default(null)
    .describe("Uurtarief inclusief toeslag, als het document een aparte toeslag noemt (bv. kolom 'incl. ICT', of tarief + ICT-toeslag per uur); anders null"),
  toeslagToelichting: wireText("Waar de toeslag voor is, bv. 'ICT'; leeg als er geen toeslag is").default(""),
  geldigVanaf: wireDate("Ingangsdatum"),
  toelichting: wireText("Toelichting"),
});

export const ExtractedContactpersoonWireSchema = z.object({
  naam: z.string(),
  email: wireText("E-mailadres"),
  telefoon: wireText("Telefoonnummer"),
  rol: wireText("Rol/functie"),
  organisatie: wireText("Organisatie"),
});

export const BronverwijzingWireSchema = z.object({
  veld: z.string().describe("Naam van het geëxtraheerde veld"),
  pagina: z.number().int().nullable().describe("Paginanummer; null als onbekend"),
  citaat: wireText("Korte letterlijke passage uit het document"),
});

export const ContractExtractionWireSchema = z.object({
  contractnummer: wireText("Kenmerk/contractnummer, bv. 'VHB-RAM-2022-005 NOVK-006', 'ICM2125374', 'JOB161110'"),
  contractnummerAlternatieven: z.array(z.string()).default([]).describe("Andere kenmerken van hetzelfde contract in het document"),
  parentContractnummer: wireText("Nummer van de raam-/basisovereenkomst waar dit document onder valt, indien genoemd"),
  soort: ContractSoortSchema,
  titel: wireText("Korte titel, bv. 'Inzet coördinator site engineering N516'"),
  opdrachtgever: z
    .object({
      naam: wireText("Contractpartij/opdrachtgever (niet CI-Engineers)"),
      kvk: wireText("KvK-nummer"),
      adres: wireText("Adres"),
    })
    .nullable(),
  intermediair: wireText("Tussenpartij zoals Magnit/Brainnet als het contract via een broker loopt"),
  eindklant: wireText("Uiteindelijke klant/principaal als die afwijkt van de opdrachtgever, bv. Haskoning, Rijkswaterstaat"),
  project: z
    .object({
      naam: wireText("Projectnaam"),
      code: wireText("Projectcode"),
      locatie: wireText("Locatie"),
    })
    .nullable(),
  personen: z.array(ExtractedPersoonWireSchema).default([]).describe("Alle ingezette medewerkers van CI-Engineers met hun tarief en periode"),
  tarieven: z.array(ExtractedTariefWireSchema).default([]).describe("Tarieventabel per functie (raamcontract/tarievenbrief); leeg als tarieven per persoon zijn"),
  startdatum: wireDate("Startdatum van het contract"),
  einddatum: wireDate("Einddatum van het contract"),
  einddatumType: EinddatumTypeSchema,
  opzegtermijn: z
    .object({
      dagen: z.number().int().nullable().describe("Opzegtermijn in dagen (1 maand = 30, 2 weken = 14); null als onbekend"),
      toelichting: wireText("Bv. '1 maand door opdrachtgever, 3 maanden door dienstverlener'"),
    })
    .nullable(),
  verlengingAfspraak: wireText("Hoe verlenging geregeld is, bv. 'in overleg', 'klant meldt 1 maand vooraf'"),
  indexatie: z.object({
    soort: IndexatieSoortSchema,
    moment: wireText("MM-DD van het jaarlijkse indexatiemoment, meestal 01-01"),
    toelichting: wireText("Indexformule/-bron, bv. 'CBS 7112, 2 kwartalen vertraagd, afronden op halve euro'"),
    kwartaal: z.number().int().nullable().optional().describe("CBS-kwartaal (1-4) waarvan de index/jaarmutatie wordt vergeleken, als de clausule dat noemt; anders null"),
  }),
  betalingstermijnDagen: z.number().int().nullable().describe("Betalingstermijn in dagen; null als onbekend"),
  facturatie: z
    .object({
      frequentie: wireText("Bv. '4-wekelijks', 'maandelijks'"),
      eisen: wireText("Ontvangstbon, referentie, portal, één pdf, etc."),
      email: wireText("Factuur-e-mailadres"),
    })
    .nullable(),
  contactpersonen: z.array(ExtractedContactpersoonWireSchema).default([]),
  getekendOp: wireDate("Datum van ondertekening"),
  mutaties: z
    .array(z.object({ datum: wireDate("Datum van de mutatie"), omschrijving: z.string() }))
    .default([])
    .describe("Mutatie-/verlengingshistorie uit het document, bv. 'Mutatie 28-03-2025: tariefaanpassing naar € 84,25'"),
  samenvatting: z.string().describe("3-6 zinnen in het Nederlands: wat, wie, hoe lang, tarief, bijzonderheden"),
  onzekerheden: z.array(z.string()).default([]).describe("Velden die niet zeker zijn of ontbreken, in het Nederlands"),
  bronverwijzingen: z.array(BronverwijzingWireSchema).default([]),
});
export type ContractExtractionWire = z.infer<typeof ContractExtractionWireSchema>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Zet het (soepel geparste) antwoord van het model om naar het canonieke `ContractExtraction` ("" → null, datums gecontroleerd). */
export function fromWire(wire: ContractExtractionWire): ContractExtraction {
  const onzekerheden = [...wire.onzekerheden];
  const text = (v: string | null | undefined): string | null => {
    const t = (v ?? "").trim();
    return t === "" ? null : t;
  };
  const date = (veld: string, v: string | null | undefined): string | null => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (ISO_DATE.test(t)) return t;
    onzekerheden.push(`Datum niet herkend bij ${veld}: "${t}"`);
    return null;
  };
  const objOrNull = <T extends Record<string, unknown>>(o: T): T | null =>
    Object.values(o).every((v) => v === null) ? null : o;

  const canonical: ContractExtraction = {
    contractnummer: text(wire.contractnummer),
    contractnummerAlternatieven: (wire.contractnummerAlternatieven ?? []).map((n) => n.trim()).filter((n) => n && n !== (wire.contractnummer ?? "").trim()),
    parentContractnummer: text(wire.parentContractnummer),
    soort: wire.soort,
    titel: text(wire.titel),
    opdrachtgever: objOrNull({
      naam: text(wire.opdrachtgever?.naam),
      kvk: text(wire.opdrachtgever?.kvk),
      adres: text(wire.opdrachtgever?.adres),
    }),
    intermediair: text(wire.intermediair),
    eindklant: text(wire.eindklant),
    project: objOrNull({
      naam: text(wire.project?.naam),
      code: text(wire.project?.code),
      locatie: text(wire.project?.locatie),
    }),
    personen: wire.personen.map((p, i) => ({
      naam: p.naam,
      functie: text(p.functie),
      tarief: p.tarief,
      tariefGeldigVanaf: date(`personen[${i}].tariefGeldigVanaf`, p.tariefGeldigVanaf),
      tariefHistorie: (p.tariefHistorie ?? [])
        .map((h, j) => ({ bedrag: h.bedrag, geldigVanaf: date(`personen[${i}].tariefHistorie[${j}].geldigVanaf`, h.geldigVanaf), toelichting: text(h.toelichting) }))
        .filter((h): h is { bedrag: number; geldigVanaf: string; toelichting: string | null } => h.geldigVanaf !== null)
        .sort((a, b) => a.geldigVanaf.localeCompare(b.geldigVanaf)),
      startdatum: date(`personen[${i}].startdatum`, p.startdatum),
      einddatum: date(`personen[${i}].einddatum`, p.einddatum),
      einddatumType: p.einddatumType,
      inzetOmvang: text(p.inzetOmvang),
    })),
    // Twee regels per functie (kaal en inclusief toeslag) worden één regel met twee bedragen.
    tarieven: voegToeslagregelsSamen(
      wire.tarieven.map((t, i) => ({
      functie: text(t.functie),
      bedrag: t.bedrag,
      // Een "inclusief"-bedrag dat niet hoger is dan het kale tarief is geen toeslag (leesfout of dezelfde kolom twee keer).
      bedragInclToeslag: t.bedragInclToeslag !== null && t.bedragInclToeslag > t.bedrag ? t.bedragInclToeslag : null,
      toeslagToelichting: t.bedragInclToeslag !== null && t.bedragInclToeslag > t.bedrag ? text(t.toeslagToelichting) : null,
      geldigVanaf: date(`tarieven[${i}].geldigVanaf`, t.geldigVanaf),
      toelichting: text(t.toelichting),
      })),
    ),
    startdatum: date("startdatum", wire.startdatum),
    einddatum: date("einddatum", wire.einddatum),
    einddatumType: wire.einddatumType,
    opzegtermijn: objOrNull({ dagen: wire.opzegtermijn?.dagen ?? null, toelichting: text(wire.opzegtermijn?.toelichting) }),
    verlengingAfspraak: text(wire.verlengingAfspraak),
    indexatie: {
      soort: wire.indexatie.soort,
      moment: text(wire.indexatie.moment),
      toelichting: text(wire.indexatie.toelichting),
      // Alleen opnemen als de clausule een geldig kwartaal noemt; anders blijft het veld weg.
      ...(typeof wire.indexatie.kwartaal === "number" && wire.indexatie.kwartaal >= 1 && wire.indexatie.kwartaal <= 4 ? { kwartaal: wire.indexatie.kwartaal } : {}),
    },
    betalingstermijnDagen: wire.betalingstermijnDagen,
    facturatie: objOrNull({
      frequentie: text(wire.facturatie?.frequentie),
      eisen: text(wire.facturatie?.eisen),
      email: text(wire.facturatie?.email),
    }),
    contactpersonen: wire.contactpersonen.map((c) => ({
      naam: c.naam,
      email: text(c.email),
      telefoon: text(c.telefoon),
      rol: text(c.rol),
      organisatie: text(c.organisatie),
    })),
    getekendOp: date("getekendOp", wire.getekendOp),
    mutaties: (wire.mutaties ?? []).map((m, i) => ({ datum: date(`mutaties[${i}].datum`, m.datum), omschrijving: m.omschrijving })),
    samenvatting: wire.samenvatting,
    onzekerheden,
    bronverwijzingen: wire.bronverwijzingen.map((b) => ({ veld: b.veld, pagina: b.pagina, citaat: text(b.citaat) })),
  };
  return ContractExtractionSchema.parse(canonical);
}

// ---------------------------------------------------------------------------
// Planning-update: een mail zonder contract met per medewerker tot wanneer hij
// staat ingepland (weeknummer of datum). Klein schema, structured output kan.
// ---------------------------------------------------------------------------

export const PlanningRegelSchema = z.object({
  naam: z.string().describe("Naam van de medewerker van CI-Engineers zoals in de mail"),
  functie: z.string().nullable().describe("Functie/rol als genoemd"),
  eindWeek: z.string().nullable().describe("ISO-week tot en met wanneer de inzet gepland staat, als YYYY-Www (bv. 2027-W12); null als er geen week staat"),
  einddatum: isoDate.nullable().describe("Einddatum als YYYY-MM-DD als er een datum in plaats van een week staat"),
  opmerking: z.string().nullable().describe("Bv. 'conform afspraak met Eric Doorman'"),
  verlengingAfgesproken: z.boolean().describe("True als de opdrachtgever bevestigt dat de inzet doorloopt of wordt verlengd, ook zonder concrete datum"),
  eindIndicatie: z.string().nullable().describe("Tekstuele indicatie van het einde als er geen week/datum is, bv. 'richting einde Q2'"),
});

export const PlanningUpdateSchema = z.object({
  opdrachtgever: z.string().nullable().describe("Organisatie van de afzender/opdrachtgever"),
  project: z.string().nullable().describe("Project of team, bv. 'OVT'"),
  regels: z.array(PlanningRegelSchema),
  addendumGevraagd: z.boolean().describe("True als er in de mailwisseling om een addendum, verlengingscontract of nadere overeenkomst is gevraagd of dat is toegezegd"),
  samenvatting: z.string().describe("Eén of twee zinnen in het Nederlands"),
  onzekerheden: z.array(z.string()),
});
export type PlanningUpdate = z.infer<typeof PlanningUpdateSchema>;

/** Zo wordt een planning-update in `emails_in.extractie_json` opgeslagen. */
export const PlanningExtractionSchema = PlanningUpdateSchema.extend({ type: z.literal("planning_update") });
export type PlanningExtraction = z.infer<typeof PlanningExtractionSchema>;

export function isPlanningExtraction(v: unknown): v is PlanningExtraction {
  return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "planning_update";
}

// ---------------------------------------------------------------------------
// Indexatie-akkoord: akkoord/indexatiebon/correctie-overzicht met oude en nieuwe
// uurtarieven per medewerker. Klein schema, structured output.
// ---------------------------------------------------------------------------

export const IndexatieRegelSchema = z.object({
  naam: z.string().describe("Naam van de medewerker van CI-Engineers zoals op de bon/in de mail"),
  project: z.string().nullable().describe("Projectcode of -naam zoals op de bon, bv. '21118' of 'Realisatie OVT 2'"),
  functie: z.string().nullable(),
  oudTarief: z.number().nullable().describe("Uurtarief vóór indexatie in euro's"),
  nieuwTarief: z.number().nullable().describe("Uurtarief na indexatie in euro's"),
  uren: z.number().nullable().describe("Totaal uren waarover de correctie gaat"),
  correctieBedrag: z.number().nullable().describe("Correctiebedrag voor deze regel (uren × verschil)"),
});

export const IndexatieAkkoordSchema = z.object({
  opdrachtgever: z.string().nullable(),
  kvk: z.string().nullable(),
  percentage: z.number().nullable().describe("Indexatiepercentage, bv. 3 voor 3 %"),
  jaar: z.number().int().describe("Jaar waarover de indexatie gaat"),
  ingangsdatum: isoDate.nullable(),
  periodeTmWeek: z.string().nullable().describe("Laatste week van de correctie als YYYY-Www"),
  documentDatum: isoDate.nullable(),
  projecten: z.array(z.object({ code: z.string().nullable(), naam: z.string().nullable() })),
  regels: z.array(IndexatieRegelSchema),
  totaalCorrectie: z.number().nullable(),
  akkoordDoor: z.string().nullable(),
  samenvatting: z.string(),
  onzekerheden: z.array(z.string()),
});
export type IndexatieAkkoord = z.infer<typeof IndexatieAkkoordSchema>;

/** Zo wordt een indexatie-akkoord in `emails_in.extractie_json` opgeslagen. */
export const IndexatieExtractionSchema = IndexatieAkkoordSchema.extend({ type: z.literal("indexatie_akkoord") });
export type IndexatieExtraction = z.infer<typeof IndexatieExtractionSchema>;

export function isIndexatieExtraction(v: unknown): v is IndexatieExtraction {
  return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "indexatie_akkoord";
}

// ---------------------------------------------------------------------------
// Inzetafspraak: een mail waarin een inzet is afgesproken terwijl het contract
// nog moet volgen. Klein schema, structured output.
// ---------------------------------------------------------------------------

export const InzetafspraakPersoonSchema = z.object({
  naam: z.string().describe("Naam van de medewerker van CI-Engineers"),
  functie: z.string().nullable(),
  startdatum: isoDate.nullable(),
  startdatumVoorlopig: z.boolean().describe("True als de startdatum nog een principe-afspraak is of kan schuiven"),
  einddatum: isoDate.nullable(),
  einddatumType: EinddatumTypeSchema,
  inzetOmvang: z.string().nullable().describe("Bv. '4 dagen per week, waarvan 2 in Den Bosch'"),
  basisTarief: z.number().nullable().describe("Uurtarief zonder toeslagen"),
  opslag: z.number().nullable().describe("Toeslag per uur bovenop het basistarief"),
  opslagToelichting: z.string().nullable().describe("Waar de toeslag voor is, bv. 'ICT-opslag'"),
  totaalTarief: z.number().nullable().describe("Uurtarief dat gefactureerd wordt (basis + opslag)"),
});

export const InzetafspraakSchema = z.object({
  opdrachtgever: z.string().nullable(),
  intermediair: z.string().nullable(),
  project: z.object({ naam: z.string().nullable(), code: z.string().nullable(), locatie: z.string().nullable() }),
  personen: z.array(InzetafspraakPersoonSchema),
  contractVolgtTekst: z.string().nullable().describe("De zin waarin staat dat en wanneer het contract volgt"),
  verwachtContractSoort: z.enum(["nadere_overeenkomst", "overeenkomst_van_opdracht", "inhuur", "overig"]),
  openpunten: z.array(z.string()).describe("Wat nog wordt uitgezocht"),
  afspraken: z.array(z.string()).describe("Overige toezeggingen, bv. over hulpmiddelen"),
  contactpersonen: z.array(ExtractedContactpersoonSchema),
  samenvatting: z.string(),
  onzekerheden: z.array(z.string()),
});
export type Inzetafspraak = z.infer<typeof InzetafspraakSchema>;

/**
 * Wire-variant voor structured output: de API staat maximaal 16 velden met union-types toe
 * en elk `.nullable()` telt mee (het canonieke schema heeft er 18). Tekst- en datumvelden
 * zijn hier verplicht met "" als onbekend; alleen bedragen blijven nullable (3 unions).
 */
const leegAlsOnbekend = z.string().describe('Leeg ("") als onbekend');
export const InzetafspraakWireSchema = z.object({
  opdrachtgever: leegAlsOnbekend,
  intermediair: leegAlsOnbekend,
  project: z.object({ naam: leegAlsOnbekend, code: leegAlsOnbekend, locatie: leegAlsOnbekend }),
  personen: z.array(
    z.object({
      naam: z.string().describe("Naam van de medewerker van CI-Engineers"),
      functie: leegAlsOnbekend,
      startdatum: z.string().describe('YYYY-MM-DD of leeg ("") als onbekend'),
      startdatumVoorlopig: z.boolean().describe("True als de startdatum nog een principe-afspraak is of kan schuiven"),
      einddatum: z.string().describe('YYYY-MM-DD of leeg ("") als onbekend'),
      einddatumType: EinddatumTypeSchema,
      inzetOmvang: z.string().describe("Bv. '4 dagen per week, waarvan 2 in Den Bosch'; leeg als onbekend"),
      basisTarief: z.number().nullable().describe("Uurtarief zonder toeslagen"),
      opslag: z.number().nullable().describe("Toeslag per uur bovenop het basistarief"),
      opslagToelichting: z.string().describe("Waar de toeslag voor is, bv. 'ICT-opslag'; leeg als er geen toeslag is"),
      totaalTarief: z.number().nullable().describe("Uurtarief dat gefactureerd wordt (basis + opslag)"),
    }),
  ),
  contractVolgtTekst: z.string().describe("De zin waarin staat dat en wanneer het contract volgt; leeg als die ontbreekt"),
  verwachtContractSoort: z.enum(["nadere_overeenkomst", "overeenkomst_van_opdracht", "inhuur", "overig"]),
  openpunten: z.array(z.string()).describe("Wat nog wordt uitgezocht"),
  afspraken: z.array(z.string()).describe("Overige toezeggingen, bv. over hulpmiddelen"),
  contactpersonen: z.array(z.object({ naam: z.string(), email: leegAlsOnbekend, telefoon: leegAlsOnbekend, rol: leegAlsOnbekend, organisatie: leegAlsOnbekend })),
  samenvatting: z.string(),
  onzekerheden: z.array(z.string()),
});
export type InzetafspraakWire = z.infer<typeof InzetafspraakWireSchema>;

/** Zet het wire-antwoord om naar het canonieke type (lege tekst → null, datums gecontroleerd). */
export function inzetafspraakFromWire(wire: InzetafspraakWire): Inzetafspraak {
  const onzekerheden = [...wire.onzekerheden];
  const text = (v: string | null | undefined): string | null => {
    const t = (v ?? "").trim();
    return t === "" ? null : t;
  };
  const date = (veld: string, v: string | null | undefined): string | null => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (ISO_DATE.test(t)) return t;
    onzekerheden.push(`Datum niet herkend bij ${veld}: "${t}"`);
    return null;
  };
  return InzetafspraakSchema.parse({
    opdrachtgever: text(wire.opdrachtgever),
    intermediair: text(wire.intermediair),
    project: { naam: text(wire.project.naam), code: text(wire.project.code), locatie: text(wire.project.locatie) },
    personen: wire.personen.map((p) => ({
      naam: p.naam.trim(),
      functie: text(p.functie),
      startdatum: date(`startdatum ${p.naam}`, p.startdatum),
      startdatumVoorlopig: p.startdatumVoorlopig,
      einddatum: date(`einddatum ${p.naam}`, p.einddatum),
      einddatumType: p.einddatumType,
      inzetOmvang: text(p.inzetOmvang),
      basisTarief: p.basisTarief,
      opslag: p.opslag,
      opslagToelichting: text(p.opslagToelichting),
      totaalTarief: p.totaalTarief,
    })),
    contractVolgtTekst: text(wire.contractVolgtTekst),
    verwachtContractSoort: wire.verwachtContractSoort,
    openpunten: wire.openpunten.map((x) => x.trim()).filter(Boolean),
    afspraken: wire.afspraken.map((x) => x.trim()).filter(Boolean),
    contactpersonen: wire.contactpersonen
      .filter((c) => c.naam.trim())
      .map((c) => ({ naam: c.naam.trim(), email: text(c.email), telefoon: text(c.telefoon), rol: text(c.rol), organisatie: text(c.organisatie) })),
    samenvatting: wire.samenvatting,
    onzekerheden,
  });
}

/** Zo wordt een inzetafspraak in `emails_in.extractie_json` opgeslagen. */
export const InzetafspraakExtractionSchema = InzetafspraakSchema.extend({ type: z.literal("inzetafspraak") });
export type InzetafspraakExtraction = z.infer<typeof InzetafspraakExtractionSchema>;

export function isInzetafspraakExtraction(v: unknown): v is InzetafspraakExtraction {
  return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "inzetafspraak";
}

export const DraftEmailSchema = z.object({
  onderwerp: z.string(),
  body: z.string().describe("Platte tekst, Nederlandse e-mail met aanhef en afsluiter, zonder handtekening (die wordt automatisch toegevoegd)"),
});
export type DraftEmail = z.infer<typeof DraftEmailSchema>;

/** JSON-schema van het canonieke extractieschema, voor in de prompt. */
export function extractionJsonSchema(): string {
  return JSON.stringify(z.toJSONSchema(ContractExtractionSchema, { reused: "ref" }));
}

export type ParsedExtraction = { ok: true; value: ContractExtraction } | { ok: false; error: string };

/**
 * Parst het tekstantwoord van het model: haalt code fences en omliggende tekst
 * weg, parst JSON, valideert soepel en normaliseert naar het canonieke type.
 */
export function parseExtractionText(text: string): ParsedExtraction {
  let body = text.trim();
  const fence = body.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) body = fence[1].trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return { ok: false, error: "Geen JSON-object gevonden in het antwoord" };
  body = body.slice(start, end + 1);

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch (err) {
    return { ok: false, error: `Ongeldige JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  const lenient = ContractExtractionWireSchema.safeParse(raw);
  if (!lenient.success) {
    const issues = lenient.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    return { ok: false, error: `JSON voldoet niet aan het schema: ${issues.join("; ")}` };
  }
  try {
    return { ok: true, value: fromWire(lenient.data) };
  } catch (err) {
    return { ok: false, error: `Normalisatie mislukt: ${err instanceof Error ? err.message : String(err)}` };
  }
}
