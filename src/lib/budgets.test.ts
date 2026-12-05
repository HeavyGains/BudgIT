import { describe, expect, it } from "vitest";
import { suggest, type Spend } from "./budgets";

const s = (txId: number, date: string, cents: number, extra: Partial<Spend> = {}): Spend => ({ txId, date, vendor: "Ralphs", category: "Groceries", cents, account: "checking", bill: false, ...extra });

describe("suggest", () => {
  it("averages the last 90 days into a month, without bills or charges you left out", () => {
    const spends = [
      s(1, "2026-11-30", 9000),
      s(2, "2026-10-15", 9000),
      s(3, "2026-09-10", 9000),
      s(4, "2026-11-01", 50000),
      s(5, "2026-11-02", 2000, { bill: true }),
      s(6, "2026-08-01", 9000),
    ];
    const [g] = suggest(spends, "2026-12-04", new Map([["Groceries", new Set([4])]]));
    expect(g.monthlyCents).toBe(Math.round((27000 * 30.44) / 90));
    // The left-out charge and the bill still show, so they can be checked; the old charge doesn't.
    expect(g.spends.map((x) => x.txId)).toEqual([1, 5, 4, 2, 3]);
  });

  it("knows how much was paid from checking", () => {
    const [g] = suggest([s(1, "2026-11-30", 3000), s(2, "2026-11-29", 1000, { account: "card" })], "2026-12-04", new Map());
    expect(g.checkingShare).toBe(0.75);
  });
});
