import { describe, expect, it } from "vitest";
import { netWorthCents } from "./accounts";
import { formatCents, parseCents } from "./money";

describe("parseCents", () => {
  it.each([
    ["300", 30000],
    ["-300", -30000],
    ["2585.6", 258560],
    ["-64.13", -6413],
    ["$1,234.56", 123456],
    [" .5 ", 50],
    ["0", 0],
    ["-0", 0],
  ])("%s -> %i", (input, cents) => {
    expect(parseCents(input)).toBe(cents);
  });

  it.each(["", "abc", "1.234", "1-2", ".", "-"])("rejects %j", (input) => {
    expect(parseCents(input)).toBeNull();
  });
});

describe("formatCents", () => {
  it("formats with commas and two decimals", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-5000)).toBe("-$50.00");
    expect(formatCents(5)).toBe("$0.05");
  });
});

describe("netWorthCents", () => {
  it("counts a card balance as money owed", () => {
    expect(netWorthCents("credit_card", 80000)).toBe(-80000);
    expect(netWorthCents("checking", 80000)).toBe(80000);
  });
});
