import { describe, expect, it } from "vitest";
import { lineCents, readRuleParts, readSplits, renameRulePart, scaleSplit, splitLeft } from "./splits";

const cats = ["Auto", "Insurance", "Groceries", "Paycheck"];

describe("readSplits", () => {
  it("signs the lines like a charge", () => {
    expect(readSplits([{ category: "Auto", amount: "80" }, { category: "Insurance", amount: "20.50" }], -10050, cats)).toEqual({
      ok: true,
      lines: [
        { category: "Auto", amountCents: -8000 },
        { category: "Insurance", amountCents: -2050 },
      ],
    });
  });

  it("keeps income positive and skips blank lines", () => {
    const r = readSplits([{ category: "Paycheck", amount: "$1,000" }, { category: "", amount: "" }, { category: "Groceries", amount: "5" }], 100500, cats);
    expect(r).toEqual({ ok: true, lines: [{ category: "Paycheck", amountCents: 100000 }, { category: "Groceries", amountCents: 500 }] });
  });

  it("needs two lines", () => {
    expect(readSplits([{ category: "Auto", amount: "10" }], -1000, cats)).toEqual({ ok: false, error: "A split needs at least two lines." });
  });

  it("needs a known category and a positive amount", () => {
    expect(readSplits([{ category: "Nope", amount: "5" }, { category: "Auto", amount: "5" }], -1000, cats).ok).toBe(false);
    expect(readSplits([{ category: "Auto", amount: "0" }, { category: "Auto", amount: "10" }], -1000, cats).ok).toBe(false);
    expect(readSplits([{ category: "Auto", amount: "abc" }, { category: "Auto", amount: "10" }], -1000, cats).ok).toBe(false);
  });

  it("must add up to the transaction", () => {
    expect(readSplits([{ category: "Auto", amount: "5" }, { category: "Insurance", amount: "4" }], -1000, cats)).toEqual({
      ok: false,
      error: "The lines are $1.00 short of $10.00.",
    });
    expect(readSplits([{ category: "Auto", amount: "6" }, { category: "Insurance", amount: "5" }], -1000, cats)).toEqual({
      ok: false,
      error: "The lines are $1.00 over $10.00.",
    });
  });
});

describe("helpers", () => {
  it("lineCents takes the size of what you typed", () => {
    expect(lineCents("-12.34")).toBe(1234);
    expect(lineCents("")).toBeNull();
    expect(lineCents("0.00")).toBeNull();
  });

  it("splitLeft counts what is left", () => {
    expect(splitLeft([500, 250], -1000)).toBe(250);
    expect(splitLeft([], 1000)).toBe(1000);
  });
});

describe("scaleSplit", () => {
  const rule = [
    { category: "Insurance", cents: 11537 },
    { category: "Auto", cents: 20000 },
  ];

  it("gives back the example amounts for the same total", () => {
    expect(scaleSplit(-31537, rule)).toEqual([
      { category: "Insurance", amountCents: -11537 },
      { category: "Auto", amountCents: -20000 },
    ]);
  });

  it("scales a different bill and always adds up", () => {
    for (const total of [-31801, -30855, -1, -99999, 12345]) {
      const out = scaleSplit(total, rule);
      expect(out.reduce((a, p) => a + p.amountCents, 0)).toBe(total);
      expect(out.every((p) => Math.sign(p.amountCents) === Math.sign(total) || p.amountCents === 0)).toBe(true);
    }
  });

  it("hands rounding cents out evenly", () => {
    const thirds = [{ category: "A", cents: 1 }, { category: "B", cents: 1 }, { category: "C", cents: 1 }];
    expect(scaleSplit(-1000, thirds).map((p) => p.amountCents)).toEqual([-334, -333, -333]);
  });

  it("reads and renames stored parts", () => {
    const json = JSON.stringify(rule);
    expect(readRuleParts(json)).toEqual(rule);
    expect(readRuleParts("nope")).toEqual([]);
    expect(readRuleParts(renameRulePart(json, "Auto", "Car"))[1].category).toBe("Car");
    expect(readRuleParts(renameRulePart(json, "Auto", null))[1].category).toBeNull();
  });
});
