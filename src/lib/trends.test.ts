import { describe, expect, it } from "vitest";
import { groupBars, monthlyByGroup, monthPace, movers } from "./trends";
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

describe("groupBars", () => {
  it("sums categories per group and flags over and ahead", () => {
    const spent = new Map<string | null, number>([["Rent", 120000], ["Dining", 30000], ["Groceries", 10000], ["Gas", 2000]]);
    const usual = new Map<string | null, number>([["Rent", 120000], ["Dining", 5000], ["Groceries", 15000], ["Gas", 3000]]);
    const bars = groupBars(
      [
        { name: "Food", categories: ["Dining", "Groceries"], budgetCents: 60000 },
        { name: "Housing", categories: ["Rent"], budgetCents: 120000 },
        { name: "Car", categories: ["Gas"], budgetCents: 1500 },
        { name: "Empty", categories: ["Nope"], budgetCents: 0 },
      ],
      spent,
      usual,
    );
    expect(bars.map((b) => [b.name, b.spentCents, b.usualByCents, b.tone])).toEqual([
      ["Housing", 120000, 120000, "ok"],
      ["Food", 40000, 20000, "ahead"],
      ["Car", 2000, 3000, "over"],
    ]);
  });
});

describe("monthlyByGroup", () => {
  it("totals whole months and this month so far by group, oldest first", () => {
    const list = [s("2026-10-02", "Rent", 1200), s("2026-11-02", "Rent", 1200), s("2026-11-09", "Dining", 50), s("2026-12-03", "Dining", 20), s("2026-12-09", "Dining", 99), s("2026-09-20", "Rent", 1)];
    const group = (c: string | null) => (c === "Rent" ? "Housing" : "Food");
    const bars = monthlyByGroup(list, group, "2026-12-05", "2026-09-15");
    expect(bars.map((b) => [b.month, b.total, b.partial])).toEqual([
      ["2026-10", 120000, false],
      ["2026-11", 125000, false],
      ["2026-12", 2000, true],
    ]);
    expect(bars[1].byGroup.get("Food")).toBe(5000);
  });
});
