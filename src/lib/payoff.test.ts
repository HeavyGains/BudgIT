import { describe, expect, it } from "vitest";
import { aprText, monthInterest, parseApr, payoff, payoffDate } from "./payoff";

describe("payoff", () => {
  it("is done already at $0", () => {
    expect(payoff(0, 2499, 50_000)).toEqual({ months: 0, interestCents: 0, firstMonthInterestCents: 0 });
  });

  it("pays off with no interest at 0% APR", () => {
    expect(payoff(100_000, 0, 40_000)).toEqual({ months: 3, interestCents: 0, firstMonthInterestCents: 0 });
  });

  it("adds a month's interest before each payment", () => {
    // $1,200 at 12%: $12 interest the first month.
    const p = payoff(120_000, 1200, 50_000);
    expect(p.firstMonthInterestCents).toBe(1200);
    expect(p.months).toBe(3);
    // $1,200 -> $712 -> $219.12 -> paid; interest $12 + $7.12 + $2.19.
    expect(p.interestCents).toBe(1200 + 712 + 219);
  });

  it("never pays off when the payment doesn't cover the interest", () => {
    expect(payoff(1_000_000, 2400, 20_000)).toEqual({ months: null, interestCents: null, firstMonthInterestCents: 20_000 });
  });

  it("clears sooner and costs less with more each month", () => {
    const base = payoff(500_000, 2499, 40_000);
    const more = payoff(500_000, 2499, 60_000);
    expect(more.months!).toBeLessThan(base.months!);
    expect(more.interestCents!).toBeLessThan(base.interestCents!);
  });
});

describe("helpers", () => {
  it("works out one month of interest", () => {
    expect(monthInterest(100_000, 2400)).toBe(2000);
  });

  it("dates the payoff month", () => {
    expect(payoffDate("2026-12-10", 3)).toBe("2027-03-01");
  });

  it("reads APR text", () => {
    expect(parseApr("24.99")).toBe(2499);
    expect(parseApr("24.99%")).toBe(2499);
    expect(parseApr("0")).toBe(0);
    expect(parseApr("abc")).toBeNull();
    expect(parseApr("250")).toBeNull();
    expect(aprText(2499)).toBe("24.99");
    expect(aprText(2400)).toBe("24");
  });
});
