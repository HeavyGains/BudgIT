import { describe, expect, it } from "vitest";
import { categoryUsual, fullMonths, monthStart, monthToDate, paceBy, usualAmount } from "./usual";

describe("usual", () => {
  it("steps back whole months across a year", () => {
    expect(monthStart("2026-02-14", 3)).toBe("2025-11-01");
    expect(monthStart("2026-12-06")).toBe("2026-12-01");
  });

  it("only counts months the data fully covers", () => {
    expect(fullMonths("2026-12-06", "2025-01-01")).toEqual(["2026-11", "2026-10", "2026-09"]);
    expect(fullMonths("2026-12-06", "2026-10-15")).toEqual(["2026-11"]);
    expect(fullMonths("2026-12-06", "2026-11-02")).toEqual([]);
  });

  it("averages a category over whole months, counting an empty month as $0", () => {
    const spends = [
      { date: "2026-11-03", category: "Groceries", cents: 30000 },
      { date: "2026-10-03", category: "Groceries", cents: 30000 },
      { date: "2026-12-02", category: "Groceries", cents: 99999 },
      { date: "2026-08-30", category: "Groceries", cents: 99999 },
    ];
    expect(categoryUsual(spends, "2026-12-06", "2026-01-01").get("Groceries")).toEqual({ monthlyCents: 20000, months: 3 });
    expect(monthToDate(spends, "2026-12-06").get("Groceries")).toBe(99999);
  });

  it("paces a month evenly and takes the middle paycheck", () => {
    expect(paceBy(31000, "2026-12-10")).toBe(10000);
    expect(usualAmount([100, 900, 200, 210, 205])).toBe(205);
  });
});
