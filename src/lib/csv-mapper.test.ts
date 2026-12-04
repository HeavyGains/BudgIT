import { describe, expect, it } from "vitest";
import { fillBalances, guessMapping, mappedKeys, parseAmount, parseMapped } from "./csv-mapper";
import { isSofiLayout, splitCsv } from "./sofi-csv";
import { ruleFor } from "./transfers";

// A card export: purchases positive, the payment negative, newest first.
const CARD = [
  "Transaction Date,Post Date,Description,Category,Type,Amount",
  "11/20/2025,11/21/2025,KROGER #123,Groceries,Sale,64.13",
  "11/18/2025,11/18/2025,AUTOPAY PAYMENT - THANK YOU,,Payment,-500.00",
  "11/17/2025,11/18/2025,NETFLIX.COM,Entertainment,Sale,15.49",
  "11/17/2025,11/18/2025,NETFLIX.COM,Entertainment,Sale,15.49",
].join("\n");

// Another bank: separate money out and money in columns.
const SPLIT = ["Date,Payee,Withdrawal,Deposit,Balance", "2025-11-02,Shell,40.00,,960.00", "2025-11-01,Payroll,,1000.00,1000.00"].join("\n");

const setup = (text: string, card: boolean) => {
  const [header, ...body] = splitCsv(text);
  return guessMapping(header, body, card);
};

describe("column mapper", () => {
  it("guesses card columns and flips positive purchases", () => {
    const m = setup(CARD, true);
    expect(m).toMatchObject({ date: 0, description: 2, amount: 5, debit: -1, credit: -1, balance: -1, type: 4, flip: true });
    const { rows, errors, hasBalance } = parseMapped(CARD, m);
    expect(errors).toEqual([]);
    expect(hasBalance).toBe(false);
    expect(rows.map((r) => [r.date, r.amountCents])).toEqual([
      ["2025-11-17", -1549],
      ["2025-11-17", -1549],
      ["2025-11-18", 50000],
      ["2025-11-20", -6413],
    ]);
  });

  it("flips by payment and sale rows even when signs are evenly split", () => {
    const even = [
      "Date,Description,Type,Amount",
      "11/13/2026,PAYPAL *SHOP,Sale,277.79",
      "11/13/2026,Interest Charge on Purcha,Other,22.35",
      "11/08/2026,SOFI REWARDS CREDIT,Return Credit,-18.67",
      "11/07/2026,SOFI INSTANT PAYMENT,Payment,-800.00",
    ].join("\n");
    expect(setup(even, true).flip).toBe(true);
  });

  it("does not flip a checking file", () => {
    expect(setup(CARD, false).flip).toBe(false);
  });

  it("reads money out and money in columns", () => {
    const m = setup(SPLIT, false);
    expect(m).toMatchObject({ date: 0, description: 1, amount: -1, debit: 2, credit: 3, balance: 4 });
    const { rows } = parseMapped(SPLIT, m);
    expect(rows.map((r) => [r.amountCents, r.balanceCents])).toEqual([
      [100000, 100000],
      [-4000, 96000],
    ]);
  });

  it("asks for the columns it could not find", () => {
    const m = setup("When,What,How much\n1/1/2025,x,1", false);
    expect(parseMapped("When,What,How much\n1/1/2025,x,1", m).errors[0]).toMatch(/date column/);
  });

  it("reads bracketed amounts as money out", () => {
    expect(parseAmount("(12.34)")).toBe(-1234);
    expect(parseAmount("$1,000")).toBe(100000);
  });

  it("works the running balance back from the ending balance", () => {
    const { rows } = parseMapped(CARD, setup(CARD, true));
    fillBalances(rows, -20000);
    expect(rows.map((r) => r.balanceCents)).toEqual([-62038, -63587, -13587, -20000]);
  });

  it("keeps same-day repeats apart", () => {
    const { rows } = parseMapped(CARD, setup(CARD, true));
    const keys = mappedKeys(rows);
    expect(new Set(keys).size).toBe(4);
    expect(keys[1]).toMatch(/#2$/);
  });

  it("tells a SoFi checking file apart", () => {
    expect(isSofiLayout(["Date", "Description", "Type", "Amount", "Current balance", "Status"])).toBe(true);
    expect(isSofiLayout(splitCsv(CARD)[0])).toBe(false);
  });
});

describe("card payments", () => {
  const tx = { id: 1, postedOn: "2025-11-18", description: "AUTOPAY PAYMENT - THANK YOU", type: "Payment", amountCents: 50000 };
  it("is a transfer on the card's own statement", () => {
    expect(ruleFor({ ...tx, accountKind: "credit_card" })).toBe("Card payment");
  });
  it("is not assumed on checking", () => {
    expect(ruleFor({ ...tx, accountKind: "checking" })).toBeNull();
  });
});
