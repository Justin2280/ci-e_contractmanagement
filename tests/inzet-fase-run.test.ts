import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

process.env.DATABASE_URL = "pglite://memory";

// A2 in de dagelijkse run: dezelfde acties voor de oude statussen als voor "actief"; een gekoppeld contract beantwoordt
// "contract opvragen", ook als de inzet nog op de oude status "contract afwachten" staat.

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const S = await import("@/lib/db/schema");
const { saveSettings } = await import("@/lib/settings");
const { runDailyRules } = await import("@/lib/rules/run");

let klantId: string;
let medewerkerId: string;
let contractId: string;
const OPEN = ["open", "conceptmail_klaar", "verstuurd"] as const;

describe("dagelijkse run met de oude statussen", () => {
  beforeAll(async () => {
    await runMigrations(db);
    await saveSettings({ tevredenheidActief: false });
    klantId = (await db.insert(S.klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning())[0].id;
    medewerkerId = (await db.insert(S.medewerkers).values({ naam: "Paul", naamGenormaliseerd: "paul" }).returning())[0].id;
    contractId = (await db.insert(S.contracten).values({ nummer: "C-1", klantId }).returning())[0].id;
  });

  it("verlenging uitvragen ontstaat voor actief, verlengen, in contact en contract afwachten, niet voor beëindigd", async () => {
    const ids: Record<string, string> = {};
    for (const status of ["actief", "verlengen", "in_contact", "contract_wachten", "beeindigd"] as const) {
      const [i] = await db
        .insert(S.inzetten)
        .values({ medewerkerId, klantId, contractId, status, startdatum: "2026-01-05", einddatum: "2026-12-31", einddatumType: "vast" })
        .returning();
      ids[status] = i.id;
    }
    await runDailyRules({ today: "2026-11-20" });
    const verlenging = await db.query.acties.findMany({ where: and(eq(S.acties.soort, "verlenging_uitvragen"), inArray(S.acties.status, [...OPEN])) });
    const metActie = new Set(verlenging.map((a) => a.inzetId));
    for (const s of ["actief", "verlengen", "in_contact", "contract_wachten"]) expect(metActie.has(ids[s]), s).toBe(true);
    expect(metActie.has(ids.beeindigd)).toBe(false);
  });

  it("BEWUST ANDERS: 'contract opvragen' wordt afgerond zodra er een contract gekoppeld is, ook als de inzet nog op 'contract afwachten' staat", async () => {
    const [i] = await db.insert(S.inzetten).values({ medewerkerId, klantId, status: "contract_wachten", startdatum: "2026-01-05", einddatumType: "ntb" }).returning();
    await runDailyRules({ today: "2026-11-20" });
    const [a] = await db.query.acties.findMany({ where: and(eq(S.acties.inzetId, i.id), eq(S.acties.soort, "contract_opvragen")) });
    expect(a.status).toBe("open");
    await db.update(S.inzetten).set({ contractId }).where(eq(S.inzetten.id, i.id));
    await runDailyRules({ today: "2026-11-21" });
    expect((await db.query.acties.findFirst({ where: eq(S.acties.id, a.id) }))!.status).toBe("afgerond");
  });
});
