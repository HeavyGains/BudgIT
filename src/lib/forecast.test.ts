import { describe, expect, it } from "vitest";
import { forecast, lowFrom, payoff, safeToPay, type Drip, type Repeat } from "./forecast";

/** Everyday spending of `perDay` cents, spread evenly. */
const spend = (perDay: number): Drip[] => [{ label: "Groceries", monthlyCents: perDay * 30.44, pattern: "daily" }];

const pay: Repeat = { label: "Lockheed Martin", cadence: "weekly", anchorDay: 2, next: "2026-12-09", cents: 230000, lowCents: 205000, highCents: 255000, kind: "pay" };
const rent: Repeat = { label: "Rent", cadence: "monthly", anchorDay: 1, next: "2027-01-01", cents: -200000, lowCents: -200000, highCents: -200000, kind: "bill" };
const power: Repeat = { label: "PG&E", cadence: "monthly", anchorDay: 12, next: "2026-12-12", cents: -15000, lowCents: -23000, highCents: -9000, kind: "bill" };

describe("forecast", () => {
  it("walks the balance forward with bills, pay and daily spending", () => {
    const f = forecast(100000, "2026-12-05", [pay, rent], spend(1000), 30);
    expect(f.days).toHaveLength(31);
    expect(f.days[0].cents).toBe(100000);
    // Dec 9: four days of spending, then a paycheck.
    expect(f.days[4]).toMatchObject({ date: "2026-12-09", cents: 100000 - 4000 + 230000, lowCents: 100000 - 4000 + 205000 });
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
    expect(f.events.find((e) => e.label === "Rent")?.date).toBe("2027-01-01");
  });

  it("puts a late bill and a late paycheck on today", () => {
    const f = forecast(50000, "2026-12-05", [{ ...power, next: "2026-12-01" }, { ...pay, next: "2026-12-02" }], [], 10);
    expect(f.events[0]).toMatchObject({ date: "2026-12-05", label: "PG&E" });
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-05", "2026-12-09"]);
  });

  it("stops counting a late paycheck once its next payday comes", () => {
    const f = forecast(50000, "2026-12-09", [{ ...pay, next: "2026-12-02" }], [], 10);
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-09", "2026-12-16"]);
  });

  it("still counts a paycheck a day or two late, on today, since bank sync can lag", () => {
    const f = forecast(50000, "2026-12-10", [{ ...pay, next: "2026-12-09" }], [], 10);
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-10", "2026-12-16"]);
  });

  it("drops a bill that is long overdue", () => {
    const f = forecast(50000, "2026-12-05", [{ ...power, next: "2026-11-12" }], [], 5);
    expect(f.events).toHaveLength(0);
  });

  it("finds the low point on the worst case", () => {
    const f = forecast(50000, "2026-12-05", [power], [], 10);
    expect(f.low).toMatchObject({ date: "2026-12-12", lowCents: 27000, cents: 35000 });
  });

  it("adds up misses like independent ones, not all at once", () => {
    const f = forecast(0, "2026-12-05", [pay], [], 14);
    // Two paychecks each up to 25000 low: about 35355 low together, not 50000.
    expect(f.days[14].cents - f.days[14].lowCents).toBe(35355);
  });
});

describe("safeToPay", () => {
  it("is the low point before the second paycheck, minus the buffer", () => {
    const f = forecast(100000, "2026-12-05", [pay, power], spend(1000), 90);
    const s = safeToPay(f, 70000);
    expect(s.until).toBe("2026-12-16");
    // Lowest is Dec 8, the day before the first paycheck: 100000 - 3 days of spending.
    expect(s.low.date).toBe("2026-12-08");
    expect(s.cents).toBe(100000 - 3000 - 70000);
  });

  it("is never below zero", () => {
    const f = forecast(50000, "2026-12-05", [pay], spend(1000), 30);
    expect(safeToPay(f, 70000).cents).toBe(0);
  });

  it("looks 30 days ahead without paychecks", () => {
    const f = forecast(300000, "2026-12-05", [rent], [], 90);
    const s = safeToPay(f, 0);
    expect(s.until).toBe("2027-01-04");
    expect(s.cents).toBe(100000);
  });
});

describe("budgets", () => {
  it("takes a weekly budget on its weekday and a monthly one on its day", () => {
    const f = forecast(0, "2026-12-05", [], [
      { label: "Gas", monthlyCents: 30440, pattern: "weekly", day: 1 },
      { label: "Haircut", monthlyCents: 4000, pattern: "monthly", day: 31 },
    ], 40);
    expect(f.events.filter((e) => e.label === "Gas").map((e) => e.date)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"]);
    expect(f.events.find((e) => e.label === "Gas")?.cents).toBe(-7000);
    expect(f.events.filter((e) => e.label === "Haircut").map((e) => e.date)).toEqual(["2026-12-31"]);
  });

  it("takes an every-N-days budget counted from the last charge", () => {
    const f = forecast(0, "2026-12-05", [], [{ label: "Fuel", monthlyCents: 26000, pattern: "every", day: 11, last: "2026-11-30" }], 30);
    expect(f.events.map((e) => e.date)).toEqual(["2026-12-11", "2026-12-22", "2027-01-02"]);
    expect(f.events[0].cents).toBe(-Math.round((26000 * 11) / 30.44));
  });

  it("spreads a daily budget without losing cents", () => {
    const f = forecast(0, "2026-12-05", [], [{ label: "Dining", monthlyCents: 10000, pattern: "daily" }], 30);
    expect(f.days[30].cents).toBe(-Math.round((30 * 10000) / 30.44));
    expect(f.daily).toEqual([{ label: "Dining", cents: -329 }]);
  });
});

describe("payoff", () => {
  it("counts new card spending against the payments", () => {
    const p = payoff(120000, 50000, 10000, "2026-12-05");
    // 120000 / 40000 = 3 months, about 92 days.
    expect(p.date).toBe("2027-03-07");
  });

  it("has no date when spending keeps up with payments", () => {
    expect(payoff(120000, 10000, 10000, "2026-12-05").date).toBeNull();
    expect(payoff(0, 0, 0, "2026-12-05").date).toBe("2026-12-05");
  });
});

describe("lowFrom", () => {
  it("only looks at days from the payment on", () => {
    const f = forecast(100000, "2026-12-01", [{ label: "Rent", cadence: "monthly", anchorDay: 3, next: "2026-12-03", cents: -80000, lowCents: -80000, highCents: -80000, kind: "bill" }], [], 20, [
      { date: "2026-12-10", label: "Card payment (planned)", cents: -10000, lowCents: -10000, highCents: -10000, kind: "bill" },
    ]);
    expect(lowFrom(f, "2026-12-10").low).toMatchObject({ date: "2026-12-10", lowCents: 10000 });
  });
});
