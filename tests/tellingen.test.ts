import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory";

const { db } = await import("@/lib/db");
const { runMigrations } = await import("@/lib/db/migrate");
const { acties, emailsIn, inzetten, klanten, medewerkers } = await import("@/lib/db/schema");
const { tellingen } = await import("@/lib/acties/tellingen");

const today = "2026-10-02";

describe("tellingen voor Dashboard en menu (B-098)", () => {
  beforeAll(async () => {
    await runMigrations(db);
    // 20 gewone open acties (meer dan de oude afkap van 12), waarvan 3 over tijd en 2 met een concept.
    await db.insert(acties).values(
      Array.from({ length: 20 }, (_, n) => ({
        soort: "handmatig" as const,
        titel: `Actie ${n}`,
        status: n < 2 ? ("conceptmail_klaar" as const) : ("open" as const),
        vervaldatum: n < 3 ? "2026-09-30" : "2026-10-20",
      })),
    );
    // Tevredenheid telt apart; verstuurd, afgerond en genegeerd tellen niet als open.
    await db.insert(acties).values([
      { soort: "tevredenheid_medewerker", titel: "Tevr 1", status: "open", vervaldatum: "2026-09-01" },
      { soort: "tevredenheid_jaarlijks", titel: "Tevr 2", status: "conceptmail_klaar" },
      { soort: "tevredenheid_jaarlijks", titel: "Tevr klaar", status: "afgerond" },
      { soort: "verlenging_uitvragen", titel: "Wacht, op te volgen", status: "verstuurd", opvolgenOp: "2026-10-01" },
      { soort: "verlenging_uitvragen", titel: "Wacht, nog niet", status: "verstuurd", opvolgenOp: "2026-10-09" },
      { soort: "handmatig", titel: "Klaar", status: "afgerond" },
      { soort: "handmatig", titel: "Niet nodig", status: "genegeerd" },
    ]);
    // 7 mails te beoordelen (meer dan de oude afkap van 5) en 2 andere.
    await db.insert(emailsIn).values([
      ...Array.from({ length: 7 }, (_, n) => ({ graphMessageId: `m${n}`, verwerkstatus: "te_beoordelen" as const })),
      { graphMessageId: "v1", verwerkstatus: "verwerkt" as const },
      { graphMessageId: "v2", verwerkstatus: "genegeerd" as const },
    ]);
    const [k] = await db.insert(klanten).values({ naam: "Klant", naamGenormaliseerd: "klant" }).returning();
    const [m] = await db.insert(medewerkers).values({ naam: "Piet", naamGenormaliseerd: "piet" }).returning();
    const inzet = (status: "actief" | "verlengen" | "beeindigd", einddatumType: "vast" | "onbepaald", einddatum: string | null, startdatum: string | null = null) => ({
      medewerkerId: m.id,
      klantId: k.id,
      status,
      einddatumType,
      einddatum,
      startdatum,
    });
    await db.insert(inzetten).values([
      inzet("actief", "vast", "2026-10-02"), // vandaag: telt mee
      inzet("verlengen", "vast", "2026-12-31"), // binnen 90 dagen
      inzet("actief", "vast", "2027-01-01"), // dag 91: niet
      inzet("actief", "vast", "2026-10-01"), // al verstreken: niet in "loopt af" en niet lopend, wel "einde verstreken" (A2)
      inzet("actief", "onbepaald", null),
      inzet("beeindigd", "vast", "2026-11-01"), // einde vastgelegd per 01-11: loopt tot dan (A2), maar niet in "loopt af"
      inzet("beeindigd", "vast", "2026-09-30"), // beëindigd: telt nergens
      inzet("actief", "onbepaald", null, "2026-10-05"), // gepland: telt niet als lopend (A2; vroeger wel)
    ]);
  });

  it("telt alles, zonder afkappen, en houdt tevredenheid apart", async () => {
    expect(await tellingen(today)).toEqual({
      openActies: 20,
      overTijd: 3,
      zonderReactie: 1,
      tevredenheid: 2,
      mailsTeBeoordelen: 7,
      lopendeInzetten: 5,
      eindeVerstreken: 1,
      looptAf90: 2,
    });
  });
});
