import { describe, expect, it } from "vitest";
import { lineCents, readSplits, splitLeft } from "./splits";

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
