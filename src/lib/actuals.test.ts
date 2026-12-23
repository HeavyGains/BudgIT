import { describe, expect, it } from "vitest";
import { compareMonth, datesInMonth, rebuilt } from "./actuals";

const s = (date: string, category: string | null, dollars: number) => ({ date, category, cents: dollars * 100 });

describe("datesInMonth", () => {
  it("lists every date a repeat lands on in the month, and none outside it", () => {
    expect(datesInMonth("2026-12-29", "weekly", 29, "2027-01")).toEqual(["2027-01-05", "2027-01-12", "2027-01-19", "2027-01-26"]);
    expect(datesInMonth("2027-01-31", "monthly", 31, "2027-01")).toEqual(["2027-01-31"]);
    expect(datesInMonth("2027-02-01", "monthly", 1, "2027-01")).toEqual([]);
  });
});

describe("rebuilt", () => {
  it("averages only the months before, never the month itself", () => {
    const list = [s("2026-09-05", "Gas", 30), s("2026-10-05", "Gas", 60), s("2026-11-05", "Gas", 90), s("2026-12-05", "Gas", 999)];
    expect(rebuilt(list, "2026-12", "2026-01-01")?.get("Gas")).toBe(6000);
  });

  it("is null without a whole month before", () => {
    expect(rebuilt([s("2026-12-05", "Gas", 30)], "2026-12", "2026-11-10")).toBeNull();
  });
});

describe("compareMonth", () => {
  const base = { savedOn: "2026-11-01", payForecastCents: 400000, pay: [{ date: "2026-11-10", cents: 390000 }, { date: "2026-12-01", cents: 100000 }] };
  const forecast = new Map<string | null, number>([["Rent", 120000], ["Dining", 20000], ["Gas", 10000]]);
  const spends = [s("2026-11-01", "Rent", 1200), s("2026-11-15", "Dining", 90), s("2026-11-20", "Gas", 110), s("2026-11-21", "Auto", 600), s("2026-12-02", "Gas", 40)];

  it("finds misses both ways in a finished month and skips small ones", () => {
    const m = compareMonth({ ...base, month: "2026-11", asOf: "2026-12-02", forecast, spends, unforeseen: new Set() });
    expect(m).toMatchObject({ done: true, through: "2026-11-30", spendForecastCents: 150000, spendActualCents: 200000, payActualCents: 390000, tunedDiffCents: 50000 });
    expect(m.rows.filter((r) => r.miss).map((r) => [r.category, r.diffCents])).toEqual([["Auto", 60000], ["Dining", -11000]]);
  });

  it("always counts $100 off as a miss, even on a big bill", () => {
    const m = compareMonth({ ...base, month: "2026-11", asOf: "2026-12-02", forecast, spends: [s("2026-11-01", "Rent", 1310)], unforeseen: new Set() });
    expect(m.rows.find((r) => r.category === "Rent")?.miss).toBe(true);
  });

  it("leaves unforeseen misses out of the tuned difference only", () => {
    const m = compareMonth({ ...base, month: "2026-11", asOf: "2026-12-02", forecast, spends, unforeseen: new Set(["Auto"]) });
    expect(m.tunedDiffCents).toBe(-10000);
    expect(m.spendActualCents).toBe(200000);
    expect(m.rows[0]).toMatchObject({ category: "Auto", unforeseen: true });
  });

  it("only counts going past the forecast while the month is still going", () => {
    const m = compareMonth({ ...base, month: "2026-11", asOf: "2026-11-21", forecast, spends, unforeseen: new Set() });
    expect(m.done).toBe(false);
    expect(m.rows.filter((r) => r.miss).map((r) => r.category)).toEqual(["Auto"]);
  });
});
