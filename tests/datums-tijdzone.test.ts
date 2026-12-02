import { afterEach, describe, expect, it } from "vitest";
import { todayIso } from "@/lib/format";
import { correctieEindPeriode, periodesVoorJaar, periodeVoorDatum } from "@/lib/periods";
import { isoWeekEnd, parseWeekLabel } from "@/lib/weeks";

// B-052: "vandaag" en de 4-wekenperiodes rekenen in Nederlandse tijd, ongeacht de tijdzone van de server.
// B-056: week 53 bestaat niet in elk jaar.

const oorspronkelijk = process.env.TZ;
afterEach(() => {
  if (oorspronkelijk === undefined) delete process.env.TZ;
  else process.env.TZ = oorspronkelijk;
});

describe("datums in Europe/Amsterdam (B-052)", () => {
  it("todayIso geeft de Nederlandse datum, ook op een UTC- of Amerikaanse server", () => {
    for (const tz of ["UTC", "America/New_York", "Europe/Amsterdam", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      // 23:30 UTC = 00:30 in Nederland (wintertijd): daar is het al de 12e.
      expect(todayIso(new Date("2026-11-11T23:30:00Z"))).toBe("2026-11-12");
      // 21:30 UTC in de zomer = 23:30 in Nederland: nog de 11e.
      expect(todayIso(new Date("2026-07-11T21:30:00Z"))).toBe("2026-07-11");
      expect(todayIso(new Date("2026-07-11T22:30:00Z"))).toBe("2026-07-12");
    }
  });

  it("periodeVoorDatum geeft op 1 januari periode 1 van dat jaar, in elke tijdzone", () => {
    for (const tz of ["UTC", "Europe/Amsterdam", "America/New_York", "Pacific/Auckland"]) {
      process.env.TZ = tz;
      expect(periodeVoorDatum("2027-01-01")).toMatchObject({ jaar: 2027, nummer: 1, startdatum: "2027-01-01" });
      expect(periodeVoorDatum("2026-12-31")).toMatchObject({ jaar: 2026, nummer: 13, einddatum: "2026-12-31" });
      expect(periodesVoorJaar(2026)[0]).toMatchObject({ startdatum: "2026-01-01", einddatum: "2026-01-28" });
      expect(correctieEindPeriode("2027-01-10")).toMatchObject({ jaar: 2026, nummer: 13 });
      // Elke dag ligt in de periode die bij die dag hoort.
      for (const d of ["2026-03-29", "2026-10-25", "2028-02-29", "2028-12-31"]) {
        const p = periodeVoorDatum(d);
        expect(p.startdatum <= d && d <= p.einddatum).toBe(true);
      }
    }
  });
});

describe("week 53 (B-056)", () => {
  it("weigert week 53 in een jaar zonder week 53", () => {
    expect(parseWeekLabel("2027-W53")).toBeNull();
    expect(parseWeekLabel("week 53 2027")).toBeNull();
    expect(parseWeekLabel("2026-W53")).toEqual({ jaar: 2026, week: 53 });
    expect(isoWeekEnd({ jaar: 2026, week: 53 })).toBe("2027-01-03");
  });
});
