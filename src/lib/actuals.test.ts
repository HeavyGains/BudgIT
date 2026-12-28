import { describe, expect, it } from "vitest";
import { dayPoints, explain, lastDay, pairUp, unforeseenIn, withoutUnforeseen, type MonthData, type PlanLine, type RealTx } from "./actuals";

let id = 0;
const line = (kind: PlanLine["kind"], name: string, on: string | null, dollars: number): PlanLine => ({
  kind,
  label: name,
  match: kind === "everyday" ? null : name.toLowerCase(),
  category: kind === "everyday" ? name : null,
  on,
  cents: Math.round(dollars * 100),
});
const tx = (date: string, name: string, dollars: number, category: string | null = null): RealTx => {
  const cents = Math.round(dollars * 100);
  return { id: ++id, date, label: name, match: name.toLowerCase(), cents, other: cents > 0 ? { key: "__in", label: "Other money in" } : null, parts: cents > 0 ? [] : [{ category, label: category ?? "Uncategorized", cents }], unforeseen: false };
};
const month = (lines: PlanLine[], txs: RealTx[], more: Partial<MonthData> = {}): MonthData => ({ month: "2026-11", savedOn: null, startCents: 100000, through: "2026-12-05", lines, txs, ...more });
const reasons = (m: MonthData, date: string) => Object.fromEntries(explain(m, date).groups.map((g) => [g.reason, g.rows.map((r) => [r.label, r.cents / 100, r.why.kind])]));

describe("dayPoints", () => {
  it("starts both lines at the same balance and spreads averages over the month", () => {
    const pts = dayPoints(month([line("everyday", "Food", null, -300), line("bill", "Rent", "2026-11-03", -500)], [tx("2026-11-02", "Rent", -500)], { through: "2026-11-04" }));
    expect(pts).toHaveLength(30);
    expect(pts[0]).toEqual({ date: "2026-11-01", planCents: 99000, actualCents: 100000 });
    expect(pts[2]).toEqual({ date: "2026-11-03", planCents: 47000, actualCents: 50000 });
    expect(pts[4].actualCents).toBeNull();
    expect(pts[29].planCents).toBe(20000);
  });
});

describe("pairUp", () => {
  it("gives each expected charge the closest real one, once", () => {
    const lines = [line("pay", "Job", "2026-11-04", 1000), line("pay", "Job", "2026-11-11", 1000)];
    const txs = [tx("2026-11-10", "Job", 900), tx("2026-11-05", "Job", 1100)];
    const pairs = pairUp(lines, txs);
    expect(pairs.get(lines[0])?.date).toBe("2026-11-05");
    expect(pairs.get(lines[1])?.date).toBe("2026-11-10");
  });

  it("doesn't take a small purchase for the bill", () => {
    const bill = line("bill", "Amazon", "2026-11-10", -150);
    expect(pairUp([bill], [tx("2026-11-10", "Amazon", -20)]).size).toBe(0);
  });
});

describe("explain", () => {
  const lines = [line("pay", "Job", "2026-11-06", 1000), line("pay", "Job", "2026-11-13", 1000), line("bill", "Rent", "2026-11-28", -500), line("bill", "Gym", "2026-11-05", -25), line("everyday", "Food", null, -300)];
  const txs = [tx("2026-11-06", "Job", 1100), tx("2026-11-13", "Job", 1050), tx("2026-12-01", "Rent", -500), tx("2026-11-08", "Market", -180, "Food"), tx("2026-11-20", "Shop", -400, "Auto"), tx("2026-11-21", "Friend", 60)];

  it("sorts the gap into reasons that add up exactly, on every day", () => {
    const m = month(lines, txs);
    for (const p of dayPoints(m)) {
      const g = explain(m, p.date);
      expect(g.planCents).toBe(p.planCents);
      expect(g.actualCents).toBe(p.actualCents);
    }
    expect(reasons(m, "2026-11-30")).toEqual({
      timing: [["Rent", 500, "late"]],
      amounts: [["Job", 150, "amount"], ["Gym", 25, "missing"]],
      everyday: [["Food", 120, "spread"]],
      unplanned: [["Auto", -400, "new"], ["Other money in", 60, "new"]],
    });
  });

  it("calls a bill that isn't in yet timing, not missing", () => {
    const m = month([line("bill", "Gym", "2026-11-05", -25)], [], { through: "2026-11-08" });
    expect(reasons(m, "2026-11-08")).toEqual({ timing: [["Gym", 25, "due"]] });
  });

  it("compares the rest as if an unforeseen charge never happened", () => {
    const m = month(lines, txs.map((t) => (t.label === "Shop" ? { ...t, unforeseen: true } : t)));
    expect(unforeseenIn(m).map((t) => t.label)).toEqual(["Shop"]);
    const rest = withoutUnforeseen(m);
    const g = explain(rest, "2026-11-30");
    expect(g.gapCents - explain(m, "2026-11-30").gapCents).toBe(40000);
    expect(g.groups.flatMap((x) => x.rows).some((r) => r.label === "Auto")).toBe(false);
    expect(dayPoints(rest)[29].actualCents).toBe(g.actualCents);
  });
});

describe("lastDay", () => {
  it("is the month's end once it is over", () => {
    expect(lastDay({ month: "2026-11", through: "2026-12-05" })).toBe("2026-11-30");
    expect(lastDay({ month: "2026-12", through: "2026-12-05" })).toBe("2026-12-05");
  });
});
