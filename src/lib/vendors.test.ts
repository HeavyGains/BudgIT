import { describe, expect, it } from "vitest";
import { cleanVendor, guessCategory, label, type VendorRule } from "./vendors";

describe("cleanVendor", () => {
  it.each([
    ["TST*NAUTICAL BEAN - MO", "Nautical Bean"],
    ["SQ *PIZZA REPUBLIC", "Pizza Republic"],
    ["GOOGLE *YouTube", "YouTube"],
    ["6112 CONSERV FUE", "Conserv Fuel"],
    ["COSTCO WHSE #0741", "Costco"],
    ["COSTCO GAS W543", "Costco Gas"],
    ["JERSEY MIKES 20202", "Jersey Mikes"],
    ["TACO BELL #724286", "Taco Bell"],
    ["Spotify P3C3634E7E", "Spotify"],
    ["OPENAI *CHATGPT SUBSCR", "ChatGPT"],
    ["Roku for Hulu LLC", "Hulu"],
    ["CVS/PHARMACY #09 09662-", "CVS"],
    ["MIKES BARBER SHOP - DO", "Mikes Barber Shop"],
    ["A&W # 1589", "A&W"],
    ["7-ELEVEN", "7-Eleven"],
    ["Roundup *SHELL", "Shell"],
    ["PGANDE", "PG&E"],
    ["Bayside Cafe", "Bayside Cafe"],
  ])("%s -> %s", (raw, clean) => {
    expect(cleanVendor(raw)).toBe(clean);
  });

  it("uses the person's name for Zelle and P2P", () => {
    expect(cleanVendor("Zelle® Payment to Shannon Geher", "ZELLE")).toBe("Shannon Geher");
    expect(cleanVendor("Zelle® Payment from Amy Guyton", "ZELLE")).toBe("Amy Guyton");
    expect(cleanVendor("Nathan Guyton", "P2P")).toBe("Nathan Guyton");
  });
});

describe("guessCategory", () => {
  it("sorts common vendors", () => {
    expect(guessCategory("Costco", "DEBIT_CARD", -100)).toBe("Groceries");
    expect(guessCategory("Costco Gas", "DEBIT_CARD", -100)).toBe("Gas & fuel");
    expect(guessCategory("PG&E", "DIRECT_PAY", -100)).toBe("Utilities");
    expect(guessCategory("Prime Video", "DEBIT_CARD", -100)).toBe("Subscriptions");
    expect(guessCategory("Chewy.com", "DEBIT_CARD", -100)).toBe("Pets");
    expect(guessCategory("Jersey Mikes", "DEBIT_CARD", -100)).toBe("Dining");
    expect(guessCategory("Haven Properties", "DIRECT_PAY", -100)).toBe("Housing");
  });

  it("counts Zelle and P2P to people as spending, and paychecks as income", () => {
    expect(guessCategory("Shannon Geher", "ZELLE", -100)).toBe("Payments to people");
    expect(guessCategory("Nathan Guyton", "P2P", -100)).toBe("Payments to people");
    expect(guessCategory("Amy Guyton", "ZELLE", 100)).toBe("Money from people");
    expect(guessCategory("Lockheed Martin", "DIRECT_DEPOSIT", 100)).toBe("Paycheck");
  });

  it("keeps a store refund in the store's category and leaves unknowns blank", () => {
    expect(guessCategory("Target", "DEBIT_CARD", 5409)).toBe("Shopping");
    expect(guessCategory("Port San Luis Harbor D", "DEBIT_CARD", -100)).toBeNull();
  });
});

describe("label", () => {
  it("lets your rule rename a vendor and set its category", () => {
    const rules = new Map<string, VendorRule>([["nathan guyton", { match: "Nathan Guyton", vendor: "Nathan (rent)", category: "Housing" }]]);
    expect(label({ description: "Nathan Guyton", type: "P2P", amountCents: -100 }, rules)).toEqual({
      vendorKey: "Nathan Guyton",
      vendor: "Nathan (rent)",
      category: "Housing",
    });
  });

  it("follows a renamed category and drops a removed one", () => {
    const names = new Map([["Dining", "Eating out"]]);
    const cafe = { description: "TST*NAUTICAL BEAN - MO", type: "DEBIT_CARD", amountCents: -500 };
    expect(label(cafe, new Map(), names).category).toBe("Eating out");
    expect(label({ ...cafe, description: "TARGET 123" }, new Map(), names).category).toBeNull();
    expect(label(cafe, new Map()).category).toBe("Dining");
  });
});
