import { describe, expect, it } from "vitest";
import { billInsights, categoryInsights, payInsights, sortInsights, type BillFacts } from "./insights";

const bill = (over: Partial<BillFacts>): BillFacts => ({
  id: 1,
  vendor: "Netflix",
  cadence: "monthly",
  status: "confirmed",
  confidence: "high",
  active: true,
  fixed: true,
  firstDate: "2025-06-03",
  nextDate: "2027-01-03",
  userNextDate: null,
  userCents: null,
  typicalCents: 1549,
  charges: [],
  ...over,
});
const ch = (id: number, date: string, cents: number) => ({ id, date, cents });

describe("bill change watch", () => {
  const asOf = "2026-12-06";

  it("flags a bill above its last 3 charges", () => {
    const charges = [ch(1, "2026-09-03", 1549), ch(2, "2026-10-03", 1549), ch(3, "2026-11-03", 1549), ch(4, "2026-12-03", 1799)];
    const [i] = billInsights([bill({ charges })], asOf);
    expect(i.key).toBe("bill-up:1:4");
    expect(i.title).toBe("Netflix went up $2.50");
    expect(i.tone).toBe("up");
  });

  it("stays quiet on the same amount and on old changes", () => {
    const same = [ch(1, "2026-09-03", 1549), ch(2, "2026-10-03", 1549), ch(3, "2026-11-03", 1549), ch(4, "2026-12-03", 1549)];
    expect(billInsights([bill({ charges: same })], asOf)).toEqual([]);
    const old = [ch(1, "2026-06-03", 1549), ch(2, "2026-07-03", 1549), ch(3, "2026-08-03", 1549), ch(4, "2026-09-03", 1799)];
    expect(billInsights([bill({ charges: old, nextDate: "2026-12-20" })], asOf)).toEqual([]);
  });

  it("needs a bigger jump on a bill whose amount moves", () => {
    const power = (last: number) => [ch(1, "2026-09-10", 9000), ch(2, "2026-10-10", 11000), ch(3, "2026-11-10", 10000), ch(4, "2026-12-04", last)];
    expect(billInsights([bill({ vendor: "Power", fixed: false, charges: power(11500), nextDate: "2027-01-10" })], asOf)).toEqual([]);
    expect(billInsights([bill({ vendor: "Power", fixed: false, charges: power(14000), nextDate: "2027-01-10" })], asOf)[0].title).toBe("Power went up $40");
  });

  it("calls a lower fixed bill good news", () => {
    const charges = [ch(1, "2026-09-03", 2000), ch(2, "2026-10-03", 2000), ch(3, "2026-11-03", 2000), ch(4, "2026-12-03", 1500)];
    const [i] = billInsights([bill({ charges })], asOf);
    expect(i.tone).toBe("good");
    expect(i.title).toBe("Netflix went down $5.00");
  });

  it("notices a new repeating charge", () => {
    const charges = [ch(1, "2026-10-01", 1799), ch(2, "2026-11-01", 1799), ch(3, "2026-12-01", 1799)];
    const list = billInsights([bill({ vendor: "Hulu", firstDate: "2026-10-01", status: "suggested", charges })], asOf);
    expect(list.map((i) => i.key)).toEqual(["bill-new:1"]);
    expect(list[0].detail).toContain("Confirm it on Bills");
  });

  it("notices an expected bill that hasn't shown up", () => {
    const charges = [ch(1, "2026-09-01", 150000), ch(2, "2026-10-01", 150000), ch(3, "2026-11-01", 150000)];
    const list = billInsights([bill({ vendor: "Rent", nextDate: "2026-12-01", typicalCents: 150000, charges })], "2026-12-08");
    expect(list.map((i) => i.key)).toEqual(["bill-missing:1:2026-12-01"]);
    // Within the grace days, not yet.
    expect(billInsights([bill({ vendor: "Rent", nextDate: "2026-12-01", charges })], "2026-12-05")).toEqual([]);
  });

  it("skips bills you said aren't bills", () => {
    const charges = [ch(1, "2026-10-01", 1799), ch(2, "2026-11-01", 1799), ch(3, "2026-12-01", 2500)];
    expect(billInsights([bill({ status: "ignored", firstDate: "2026-10-01", charges })], asOf)).toEqual([]);
  });
});

describe("category pace", () => {
  const cat = (spent: number, usual = 60000) => ({ category: "Groceries", usual: { monthlyCents: usual, months: 3 }, monthToDateCents: spent, href: "/activity" });

  it("flags a category well ahead of its usual pace", () => {
    // Dec 15: usual pace is 60000 * 15/31 = 29032.
    const [i] = categoryInsights([cat(42000)], "2026-12-15");
    expect(i.title).toBe("Groceries 45% ahead of usual");
    expect(i.key).toBe("cat-pace:Groceries:2026-12");
  });

  it("says when a category is already past a usual month", () => {
    expect(categoryInsights([cat(65000)], "2026-12-20")[0].title).toBe("Groceries over a usual month");
  });

  it("stays quiet near pace, early in the month, and on small amounts", () => {
    expect(categoryInsights([cat(32000)], "2026-12-15")).toEqual([]);
    expect(categoryInsights([cat(40000)], "2026-12-03")).toEqual([]);
    expect(categoryInsights([cat(5000, 3000)], "2026-12-15")).toEqual([]);
  });
});

describe("paychecks", () => {
  const deposits = (last: number) => [
    ch(1, "2026-09-12", 258500),
    ch(2, "2026-09-26", 258500),
    ch(3, "2026-10-10", 258500),
    ch(4, "2026-10-24", 260000),
    ch(5, "2026-11-07", 258500),
    ch(6, "2026-11-21", 258500),
    ch(7, "2026-12-05", last),
  ];

  it("points out overtime", () => {
    const [i] = payInsights([{ employer: "Lockheed Martin", deposits: deposits(289700), stub: null }], "2026-12-06");
    expect(i.title).toBe("Paycheck was $312 more than usual");
    expect(i.detail).toContain("Likely overtime");
    expect(i.tone).toBe("good");
  });

  it("adds the before-tax difference from a pay stub", () => {
    const stub = { grossCents: 400000, incomeCategory: "Paycheck", lines: [{ label: "Federal", category: "Federal income tax", cents: 100000, scales: true }, { label: "Medical", category: "Health insurance", cents: 41500, scales: false }] };
    const [i] = payInsights([{ employer: "Lockheed Martin", deposits: deposits(289700), stub }], "2026-12-06");
    // Keeps 75% after scaling lines: $312 net is $416 gross.
    expect(i.detail).toContain("About $416.00 more before taxes");
  });

  it("flags a short check and ignores small wobbles", () => {
    expect(payInsights([{ employer: "LM", deposits: deposits(200000), stub: null }], "2026-12-06")[0].tone).toBe("down");
    expect(payInsights([{ employer: "LM", deposits: deposits(260000), stub: null }], "2026-12-06")).toEqual([]);
  });
});

it("puts paychecks and bills before categories, newest first", () => {
  const base = { tone: "up" as const, title: "", detail: "", href: "" };
  const list = [
    { ...base, key: "cat-pace:A:2026-12", date: "2026-12-06", weight: 100 },
    { ...base, key: "cat-pace:B:2026-12", date: "2026-12-06", weight: 900 },
    { ...base, key: "bill-up:1:1", date: "2026-11-03" },
    { ...base, key: "bill-up:2:2", date: "2026-12-03" },
    { ...base, key: "pay:9", date: "2026-11-20" },
  ];
  expect(sortInsights(list).map((i) => i.key)).toEqual(["pay:9", "bill-up:2:2", "bill-up:1:1", "cat-pace:B:2026-12", "cat-pace:A:2026-12"]);
});
