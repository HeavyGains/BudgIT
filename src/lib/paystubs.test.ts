import { describe, expect, it } from "vitest";
import { paycheckPieces, readLines, readPaystub, renameLines, stubNet, type Paystub } from "./paystubs";

const cats = ["Paycheck", "Federal income tax", "Social Security", "401(k)", "Health insurance"];

const stub: Paystub = {
  grossCents: 300000,
  incomeCategory: "Paycheck",
  lines: [
    { label: "Federal income tax", category: "Federal income tax", cents: 36000, scales: true },
    { label: "Social Security", category: "Social Security", cents: 18600, scales: true },
    { label: "401(k)", category: "401(k)", cents: 18000, scales: true },
    { label: "Medical", category: "Health insurance", cents: 5000, scales: false },
  ],
};

describe("readPaystub", () => {
  const line = (category: string, amount: string, scales = false) => ({ label: "", category, amount, scales });

  it("keeps filled lines and checks they reconcile to the deposit", () => {
    const r = readPaystub("$3,000.00", "Paycheck", [line("Federal income tax", "360", true), line("", ""), line("Health insurance", "50")], 259000, cats);
    expect(r).toEqual({
      ok: true,
      stub: {
        grossCents: 300000,
        incomeCategory: "Paycheck",
        lines: [
          { label: "Federal income tax", category: "Federal income tax", cents: 36000, scales: true },
          { label: "Health insurance", category: "Health insurance", cents: 5000, scales: false },
        ],
      },
    });
  });

  it("says how far off the deposit it is", () => {
    const r = readPaystub("3000", "Paycheck", [line("Federal income tax", "360")], 259000, cats);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("$50.00 too much") });
    const short = readPaystub("3000", "Paycheck", [line("Federal income tax", "500")], 259000, cats);
    expect(short).toEqual({ ok: false, error: expect.stringContaining("$90.00 short") });
  });

  it("needs gross pay, a deduction and known categories", () => {
    expect(readPaystub("", "Paycheck", [line("401(k)", "1")], null, cats).ok).toBe(false);
    expect(readPaystub("100", "Paycheck", [], null, cats).ok).toBe(false);
    expect(readPaystub("100", "Paycheck", [line("Nope", "1")], null, cats).ok).toBe(false);
    expect(readPaystub("100", "Paycheck", [line("401(k)", "100")], null, cats).ok).toBe(false);
  });
});

describe("paycheckPieces", () => {
  it("matches the stub exactly for the same deposit", () => {
    expect(paycheckPieces(stubNet(stub), stub)).toEqual([
      { category: "Paycheck", amountCents: 300000 },
      { category: "Federal income tax", amountCents: -36000 },
      { category: "Social Security", amountCents: -18600 },
      { category: "401(k)", amountCents: -18000 },
      { category: "Health insurance", amountCents: -5000 },
    ]);
  });

  it("scales taxes with a bigger check, keeps fixed lines, and adds up to the deposit", () => {
    const pieces = paycheckPieces(300000, stub);
    expect(pieces.reduce((a, p) => a + p.amountCents, 0)).toBe(300000);
    expect(pieces.find((p) => p.category === "Health insurance")?.amountCents).toBe(-5000);
    // Gross is (3000 + 50) / (1 - 726/3000) = about 4023.75; tax is 12% of that.
    expect(pieces[0].amountCents).toBe(402374);
    expect(pieces.find((p) => p.category === "Federal income tax")?.amountCents).toBe(-48285);
  });

  it("does nothing for a withdrawal or an empty stub", () => {
    expect(paycheckPieces(-100, stub)).toEqual([]);
    expect(paycheckPieces(100, { ...stub, lines: [] })).toEqual([]);
  });
});

describe("stored lines", () => {
  it("reads good lines, drops bad ones, and follows a rename", () => {
    const json = JSON.stringify([...stub.lines, { label: "x", category: 3, cents: 1 }]);
    expect(readLines(json)).toEqual(stub.lines);
    expect(readLines("nope")).toEqual([]);
    expect(readLines(renameLines(json, "401(k)", null))[2].category).toBeNull();
  });
});
