import { describe, expect, it } from "vitest";
import { DEFAULT_TARGETS, nwsMonth, parseTargets, savedCents, share, type Bucket } from "./nws";

const buckets: Record<string, Bucket> = { Groceries: "need", Dining: "want", "Debt payments": "save" };
const of = (c: string | null) => (c ? (buckets[c] ?? null) : null);

describe("nwsMonth", () => {
  const spends = [
    { date: "2026-11-30", category: "Groceries", cents: 9_999 },
    { date: "2026-12-02", category: "Groceries", cents: 20_000 },
    { date: "2026-12-03", category: "Dining", cents: 5_000 },
    { date: "2026-12-04", category: "Debt payments", cents: 10_000 },
    { date: "2026-12-05", category: "Kids", cents: 3_000 },
    { date: "2026-12-06", category: null, cents: 1_000 },
    { date: "2026-12-20", category: "Dining", cents: 7_777 },
  ];

  it("sorts the month's spending into buckets", () => {
    const m = nwsMonth(spends, 100_000, of, "2026-12-01", "2026-12-10");
    expect(m).toMatchObject({ needCents: 20_000, wantCents: 5_000, saveSpentCents: 10_000, unsortedCents: 4_000, leftCents: 61_000 });
    expect(savedCents(m)).toBe(71_000);
  });

  it("goes negative when spending beats income, and saved counts only debt", () => {
    const m = nwsMonth(spends, 30_000, of, "2026-12-01", "2026-12-10");
    expect(m.leftCents).toBe(-9_000);
    expect(savedCents(m)).toBe(10_000);
  });
});

describe("helpers", () => {
  it("works out shares of income", () => {
    expect(share(25_000, 100_000)).toBe(25);
    expect(share(1, 0)).toBeNull();
  });

  it("reads saved targets, falling back to 50/30/20", () => {
    expect(parseTargets('{"need":60,"want":20,"save":20}')).toEqual({ need: 60, want: 20, save: 20 });
    expect(parseTargets('{"need":60,"want":30,"save":20}')).toEqual(DEFAULT_TARGETS);
    expect(parseTargets(null)).toEqual(DEFAULT_TARGETS);
  });
});
