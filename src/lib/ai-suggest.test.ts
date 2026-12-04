import { describe, expect, it } from "vitest";
import { readAnswer, userPrompt, type UnknownVendor } from "./ai-suggest";
import { CATEGORIES } from "./vendors";

const vendors: UnknownVendor[] = [
  { vendorKey: "Lunada Garden Bist", description: "TST*LUNADA GARDEN BIST", type: "DEBIT_CARD", count: 2, totalCents: -17324, lastDate: "2026-11-20" },
  { vendorKey: "Check Paid", description: "Check Paid", type: "CHECK", count: 1, totalCents: -200000, lastDate: "2026-10-01" },
];

describe("userPrompt", () => {
  it("sends descriptions and totals by id, with the category list", () => {
    const p = userPrompt(vendors, CATEGORIES);
    expect(p).toContain("Payments to people");
    expect(p).toContain('{"id":0,"description":"TST*LUNADA GARDEN BIST","type":"DEBIT_CARD","count":2,"total":"-173.24","latest":"2026-11-20"}');
  });
});

describe("readAnswer", () => {
  it("maps answers back to vendors and cleans them up", () => {
    const out = readAnswer(
      {
        vendors: [
          { id: 0, name: " Lunada Garden Bistro ", category: "Dining", alternatives: ["Dining", "Travel", "Made Up", "Entertainment", "Shopping"], confidence: 1.4, note: "Restaurant" },
          { id: 1, name: "", category: "Unsure", alternatives: ["Housing", "Payments to people"], confidence: 0.6, note: "A paper check" },
          { id: 0, name: "dupe", category: "Travel", alternatives: [], confidence: 1, note: "" },
          { id: 9, name: "nobody", category: "Dining", alternatives: [], confidence: 1, note: "" },
        ],
      },
      vendors,
      CATEGORIES,
    );
    expect(out).toEqual([
      { vendorKey: "Lunada Garden Bist", suggestedName: "Lunada Garden Bistro", suggestion: "Dining", choices: ["Travel", "Entertainment"], confidence: 1, note: "Restaurant" },
      { vendorKey: "Check Paid", suggestedName: "Check Paid", suggestion: null, choices: ["Housing", "Payments to people"], confidence: 0, note: "A paper check" },
    ]);
  });

  it("returns nothing for a malformed answer", () => {
    expect(readAnswer(null, vendors, CATEGORIES)).toEqual([]);
    expect(readAnswer({ vendors: "no" }, vendors, CATEGORIES)).toEqual([]);
  });
});
