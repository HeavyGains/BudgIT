import { describe, expect, it } from "vitest";
import { checkCharge, priceStart, readRules, type BillRules } from "./bill-rules";
import type { Charge } from "./recurrence";

let nextId = 1;
const c = (date: string, dollars: number): Charge => ({ id: nextId++, date, cents: Math.round(dollars * 100) });
const none: BillRules = { summary: "", priceHoldMonths: null, tolerancePct: null, changePct: null, expectedCents: null, dueDay: null, cadence: null, alwaysAsk: false };
const fixed = { fixed: true, userCents: null };

// USAA-like: $308.54 since March.
const usaa = ["2026-03-17", "2026-04-16", "2026-05-18", "2026-06-16", "2026-07-16"].map((d) => c(d, 308.54));
const sixMonths: BillRules = { ...none, priceHoldMonths: 6, tolerancePct: 0, changePct: 10 };

describe("checkCharge", () => {
  it("lets a same-price charge through", () => {
    expect(checkCharge(c("2026-08-17", 308.54), usaa, fixed, null)).toBeNull();
  });

  it("asks when a fixed bill changes with no note", () => {
    expect(checkCharge(c("2026-08-17", 318.01), usaa, fixed, null)?.reason).toBe("Charged $318.01 on Aug 17; you usually pay $308.54.");
  });

  it("asks when a 6-month price changes early", () => {
    const misfit = checkCharge(c("2026-08-17", 318.01), usaa, fixed, sixMonths);
    expect(misfit?.reason).toBe("Charged $318.01 on Aug 17, but the $308.54 price should hold until about Sep 17.");
  });

  it("takes a small change at the 6-month renewal as the new price", () => {
    const history = [...usaa, c("2026-08-17", 308.54)];
    expect(checkCharge(c("2026-09-16", 315.37), history, fixed, sixMonths)).toBeNull();
  });

  it("asks about a big jump even at renewal", () => {
    const history = [...usaa, c("2026-08-17", 308.54)];
    expect(checkCharge(c("2026-09-16", 380), history, fixed, sixMonths)?.reason).toMatch(/bigger change than usual/);
  });

  it("gives a moving bill its range", () => {
    const pge = [212, 277, 237, 162, 200, 309].map((d, i) => c(`2026-0${i + 1}-19`, d));
    const bill = { fixed: false, userCents: null };
    expect(checkCharge(c("2026-07-21", 330), pge, bill, null)).toBeNull();
    expect(checkCharge(c("2026-07-21", 520), pge, bill, null)?.reason).toMatch(/lately it has been \$162.00 to \$309.00/);
  });

  it("follows the note's tolerance and due day", () => {
    expect(checkCharge(c("2026-08-17", 318.01), usaa, fixed, { ...none, tolerancePct: 5 })).toBeNull();
    expect(checkCharge(c("2026-08-28", 308.54), usaa, fixed, { ...none, dueDay: 16 })?.reason).toMatch(/around day 16/);
  });

  it("uses your own amount", () => {
    expect(checkCharge(c("2026-08-17", 308.54), usaa, { fixed: true, userCents: 32000 }, null)?.reason).toMatch(/usually pay \$320.00/);
  });
});

describe("rules", () => {
  it("finds when the current price started", () => {
    expect(priceStart([c("2026-01-16", 338), c("2026-02-18", 311), ...usaa])).toBe("2026-03-17");
  });

  it("drops anything out of range in the AI's answer", () => {
    expect(readRules({ summary: "x", priceHoldMonths: 6, tolerancePct: 500, changePct: 10, expectedCents: -5, dueDay: 40, cadence: "fortnightly", alwaysAsk: "yes" })).toEqual({
      ...none,
      summary: "x",
      priceHoldMonths: 6,
      changePct: 10,
    });
  });
});
