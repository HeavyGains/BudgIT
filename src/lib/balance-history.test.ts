import { describe, expect, it } from "vitest";
import { balanceSeries, monthlyPace } from "./balance-history";

const rows = [
  { date: "2026-11-01", balanceCents: 10000, amountCents: 5000, label: "Deposit" },
  { date: "2026-11-03", balanceCents: 7000, amountCents: -3000, label: "Shop" },
  { date: "2026-11-03", balanceCents: 6000, amountCents: -1000, label: "Cafe" },
];

describe("balanceSeries", () => {
  it("carries the balance day to day and lists that day's rows", () => {
    const s = balanceSeries(rows, "2026-11-04");
    expect(s.map((p) => [p.date, p.cents, p.items.length])).toEqual([
      ["2026-11-01", 10000, 1],
      ["2026-11-02", 10000, 0],
      ["2026-11-03", 6000, 2],
      ["2026-11-04", 6000, 0],
    ]);
  });

  it("uses a saved balance newer than the rows", () => {
    const s = balanceSeries(rows, "2026-11-05", { snapshots: [{ date: "2026-11-05", cents: 8000 }, { date: "2026-11-02", cents: 1 }] });
    expect(s.at(-1)!.cents).toBe(8000);
    expect(s[1].cents).toBe(10000);
  });

  it("projects at the pace and stops at the floor", () => {
    const s = balanceSeries(rows, "2026-11-04", { monthlyChangeCents: -30440, horizon: 30, floor: 0 });
    const future = s.filter((p) => p.future);
    expect(future[0]).toMatchObject({ date: "2026-11-05", cents: 5000 });
    expect(future.at(-1)).toMatchObject({ date: "2026-11-10", cents: 0 });
  });
});

describe("monthlyPace", () => {
  it("averages the change over the days covered", () => {
    expect(monthlyPace(rows, "2026-12-01")).toBe(Math.round((1000 * 30.44) / 30));
    expect(monthlyPace(rows, "2026-11-10")).toBeNull();
  });
});

describe("balanceSeries growth", () => {
  it("ignores a floor it is moving away from", () => {
    const s = balanceSeries(rows, "2026-11-04", { monthlyChangeCents: 30440, horizon: 3, floor: 0 });
    expect(s.filter((p) => p.future).map((p) => p.cents)).toEqual([7000, 8000, 9000]);
  });
});

describe("balanceSeries anchor", () => {
  it("works balances out from one known balance, ignoring the rows' own", () => {
    const bad = rows.map((r) => ({ ...r, balanceCents: 999 }));
    const s = balanceSeries(bad, "2026-11-04", { anchor: { date: "2026-11-04", cents: 6000 } });
    expect(s.map((p) => p.cents)).toEqual([10000, 10000, 6000, 6000]);
  });
});

describe("balanceSeries steps", () => {
  it("applies one-off changes on their day and holds level otherwise", () => {
    const s = balanceSeries(rows, "2026-11-04", { horizon: 3, steps: [{ date: "2026-11-06", cents: -4000, label: "Planned payment" }] });
    expect(s.filter((p) => p.future).map((p) => [p.cents, p.items.length])).toEqual([
      [6000, 0],
      [2000, 1],
      [2000, 0],
    ]);
  });
});
