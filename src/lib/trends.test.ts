import { describe, expect, it } from "vitest";
import { monthPace, movers } from "./trends";
import { usualByDay } from "./usual";

const s = (date: string, category: string | null, dollars: number) => ({ date, category, cents: dollars * 100 });

describe("usualByDay", () => {
  it("averages spending through the same day of each whole month", () => {
    const list = [s("2026-11-01", "Rent", 1200), s("2026-10-01", "Rent", 1200), s("2026-09-01", "Rent", 1200), s("2026-11-20", "Gas", 90)];
    const by = usualByDay(list, "2026-12-05", "2026-01-01");
    expect(by.get("Rent")).toBe(120000);
    expect(by.get("Gas")).toBeUndefined();
  });

  it("caps the day at a short month's end", () => {
    const by = usualByDay([s("2026-11-30", "Gas", 30)], "2026-12-31", "2026-01-01");
    expect(by.get("Gas")).toBe(1000);
  });
});

describe("movers", () => {
  const history = [
    ...["09", "10", "11"].flatMap((m) => [s(`2026-${m}-03`, "Dining", 60), s(`2026-${m}-04`, "Groceries", 150), s(`2026-${m}-02`, "Gas", 40)]),
    s("2026-12-02", "Dining", 240),
    s("2026-12-03", "Groceries", 80),
    s("2026-12-02", "Gas", 45),
    s("2026-12-04", "Hobby", 50),
    s("2026-12-04", null, 500),
  ];

  it("lists the biggest changes first and skips small ones and Uncategorized", () => {
    const list = movers(history, "2026-12-05", "2026-01-01");
    expect(list.map((m) => [m.category, m.diffCents, m.pct])).toEqual([
      ["Dining", 18000, 300],
      ["Groceries", -7000, -47],
      ["Hobby", 5000, null],
    ]);
    expect(list[0].usualMonthCents).toBe(6000);
  });

  it("needs a whole month of history", () => {
    expect(movers(history, "2026-12-05", "2026-11-15")).toEqual([]);
  });

  it("sums the month against the usual by today", () => {
    expect(monthPace(history, "2026-12-05", "2026-01-01")).toEqual({ spentCents: 91500, usualByCents: 25000, months: 3 });
  });
});
