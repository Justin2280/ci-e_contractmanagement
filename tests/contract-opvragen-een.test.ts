import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// 3D-D8: "Contract opvragen" en "Overeenkomst opvragen" zijn in beeld één soort. De dagelijkse controle mag voor één
// inzet geen tweede open actie van die twee soorten samen maken; de bestaande open actie wint.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { runDailyRules } = await import("@/lib/rules/run");

let klantId: string;
let medewerkerId: string;

const OPEN = ["open", "conceptmail_klaar", "verstuurd"] as const;
const SOORTEN = ["contract_opvragen", "overeenkomst_opvragen"] as const;
const openOpvragen = (inzetId: string) =>
  db.query.acties.findMany({ where: and(eq(S.acties.inzetId, inzetId), inArray(S.acties.soort, [...SOORTEN]), inArray(S.acties.status, [...OPEN])) });

async function inzetMetOvereenkomstActie(status: (typeof OPEN)[number] | "genegeerd" | "afgerond" = "open") {
  const [i] = await db
    .insert(S.inzetten)
    .values({ medewerkerId, klantId, startdatum: "2026-11-02", startdatumVoorlopig: false, einddatumType: "ntb", status: "contract_wachten" })
    .returning();
  // Zoals een goedgekeurde inzetafspraak uit de Inbox hem aanmaakt.
  const [a] = await db
    .insert(S.acties)
    .values({
      soort: "overeenkomst_opvragen",
      titel: "Nadere overeenkomst opvragen: Paul",
      omschrijving: "Inzet afgesproken per e-mail, nadere overeenkomst volgt nog.",
      vervaldatum: "2026-11-02",
      dedupeKey: `overeenkomst_opvragen:${i.id}`,
      inzetId: i.id,
      medewerkerId,
      status,
      afgerondOp: status === "genegeerd" || status === "afgerond" ? new Date("2026-08-01T10:00:00Z") : null,
    })
    .returning();
  return { inzet: i, actie: a };
}

describe("één 'Contract opvragen' per inzet (3D-D8)", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false });
    const [k] = await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(S.medewerkers).values({ naam: "Paul", naamGenormaliseerd: "paul" }).returning();
    klantId = k.id;
    medewerkerId = m.id;
  });

  it("maakt geen 'contract opvragen' naast een open 'overeenkomst opvragen' uit de Inbox", async () => {
    const { inzet, actie } = await inzetMetOvereenkomstActie("open");
    await runDailyRules({ today: "2026-11-20" });
    const open = await openOpvragen(inzet.id);
    expect(open.map((a) => a.id)).toEqual([actie.id]);
  });

  it("ook niet als de bestaande actie al een concept heeft of verstuurd is", async () => {
    for (const status of ["conceptmail_klaar", "verstuurd"] as const) {
      const { inzet, actie } = await inzetMetOvereenkomstActie(status);
      await runDailyRules({ today: "2026-11-20" });
      expect((await openOpvragen(inzet.id)).map((a) => a.id)).toEqual([actie.id]);
    }
  });

  it("maakt hem wel als er geen open actie (meer) is", async () => {
    const { inzet } = await inzetMetOvereenkomstActie("afgerond");
    await runDailyRules({ today: "2026-11-20" });
    const open = await openOpvragen(inzet.id);
    expect(open).toHaveLength(1);
    expect(open[0].soort).toBe("contract_opvragen");
  });

  it("een open handmatige 'contract opvragen' (zonder sleutel) telt ook als bestaande actie", async () => {
    const [i] = await db
      .insert(S.inzetten)
      .values({ medewerkerId, klantId, startdatum: "2026-01-05", einddatumType: "ntb", status: "actief" })
      .returning();
    const [hand] = await db.insert(S.acties).values({ soort: "contract_opvragen", titel: "Contract nabellen", inzetId: i.id, medewerkerId }).returning();
    await runDailyRules({ today: "2026-11-20" });
    expect((await openOpvragen(i.id)).map((a) => a.id)).toEqual([hand.id]);
  });
});
