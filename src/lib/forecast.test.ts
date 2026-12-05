import { describe, expect, it } from "vitest";
import { dailySpend, forecast, payoff, safeToPay, type Repeat } from "./forecast";

const pay: Repeat = { label: "Lockheed Martin", cadence: "weekly", anchorDay: 2, next: "2026-12-09", cents: 230000, lowCents: 205000, highCents: 255000, kind: "pay" };
const rent: Repeat = { label: "Rent", cadence: "monthly", anchorDay: 1, next: "2027-01-01", cents: -200000, lowCents: -200000, highCents: -200000, kind: "bill" };
const power: Repeat = { label: "PG&E", cadence: "monthly", anchorDay: 12, next: "2026-12-12", cents: -15000, lowCents: -23000, highCents: -9000, kind: "bill" };

describe("forecast", () => {
  it("walks the balance forward with bills, pay and daily spending", () => {
    const f = forecast(100000, "2026-12-05", [pay, rent], 1000, 30);
    expect(f.days).toHaveLength(31);
    expect(f.days[0].cents).toBe(100000);
    // Dec 9: four days of spending, then a paycheck.
    expect(f.days[4]).toMatchObject({ date: "2026-12-09", cents: 100000 - 4000 + 230000, lowCents: 100000 - 4000 + 205000 });
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
    expect(f.events.find((e) => e.label === "Rent")?.date).toBe("2027-01-01");
  });

  it("puts a late bill on today but doesn't count on a late paycheck", () => {
    const f = forecast(50000, "2026-12-05", [{ ...power, next: "2026-12-01" }, { ...pay, next: "2026-12-02" }], 0, 10);
    expect(f.events[0]).toMatchObject({ date: "2026-12-05", label: "PG&E" });
    expect(f.events.filter((e) => e.kind === "pay").map((e) => e.date)).toEqual(["2026-12-09"]);
  });

  it("drops a bill that is long overdue", () => {
    const f = forecast(50000, "2026-12-05", [{ ...power, next: "2026-11-12" }], 0, 5);
    expect(f.events).toHaveLength(0);
  });

  it("finds the low point on the worst case", () => {
    const f = forecast(50000, "2026-12-05", [power], 0, 10);
    expect(f.low).toMatchObject({ date: "2026-12-12", lowCents: 27000, cents: 35000 });
  });

  it("adds up misses like independent ones, not all at once", () => {
    const f = forecast(0, "2026-12-05", [pay], 0, 14);
    // Two paychecks each up to 25000 low: about 35355 low together, not 50000.
    expect(f.days[14].cents - f.days[14].lowCents).toBe(35355);
  });
});

describe("safeToPay", () => {
  it("is the low point before the second paycheck, minus the buffer", () => {
    const f = forecast(100000, "2026-12-05", [pay, power], 1000, 90);
    const s = safeToPay(f, 70000);
    expect(s.until).toBe("2026-12-16");
    // Lowest is Dec 8, the day before the first paycheck: 100000 - 3 days of spending.
    expect(s.low.date).toBe("2026-12-08");
    expect(s.cents).toBe(100000 - 3000 - 70000);
  });

  it("is never below zero", () => {
    const f = forecast(50000, "2026-12-05", [pay], 1000, 30);
    expect(safeToPay(f, 70000).cents).toBe(0);
  });

  it("looks 30 days ahead without paychecks", () => {
    const f = forecast(300000, "2026-12-05", [rent], 0, 90);
    const s = safeToPay(f, 0);
    expect(s.until).toBe("2027-01-04");
    expect(s.cents).toBe(100000);
  });
});

describe("dailySpend", () => {
  it("takes the median week, so one big purchase doesn't swing it", () => {
    // 12 weeks back from Dec 4: one 700 spend per week plus one 5000 splurge.
    const weekly = Array.from({ length: 12 }, (_, w) => ({ date: new Date(Date.UTC(2026, 11, 4) - w * 7 * 86_400_000).toISOString().slice(0, 10), cents: 7000 }));
    expect(dailySpend([...weekly, { date: "2026-11-20", cents: 500000 }], "2026-12-04")).toBe(1000);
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
