import { describe, expect, it } from "vitest";
import { activeFilterCount, amountMatch, filterQuery, likePattern, parseActivityFilter, PAGE_SIZE } from "./activity-filter";

describe("parseActivityFilter", () => {
  it("defaults to everything", () => {
    const f = parseActivityFilter({});
    expect(f).toEqual({
      q: "", accountId: null, type: null, category: null, dir: "all", show: "all", from: null, to: null,
      minCents: null, maxCents: null, limit: PAGE_SIZE,
    });
    expect(activeFilterCount(f)).toBe(0);
  });

  it("reads every filter and ignores junk", () => {
    const f = parseActivityFilter({
      q: "  Starbucks ", account: "2", type: "DEBIT_CARD", cat: "Dining", dir: "out",
      from: "2026-01-01", to: "2026-03-31", min: "$10", max: "50.5", limit: "200",
    });
    expect(f).toMatchObject({ q: "Starbucks", accountId: 2, type: "DEBIT_CARD", category: "Dining", dir: "out", minCents: 1000, maxCents: 5050, limit: 200 });
    expect(activeFilterCount(f)).toBe(8);
    expect(parseActivityFilter({ account: "abc", dir: "sideways", from: "2026-13-45", min: "lots", limit: "-3" })).toMatchObject({
      accountId: null, dir: "all", from: null, minCents: null, limit: PAGE_SIZE,
    });
  });

  it("swaps reversed ranges and uses the size of negative amounts", () => {
    const f = parseActivityFilter({ min: "-80", max: "20", from: "2026-05-01", to: "2026-04-01" });
    expect(f).toMatchObject({ minCents: 2000, maxCents: 8000, from: "2026-04-01", to: "2026-05-01" });
  });
});

describe("amountMatch", () => {
  it("matches exact cents, a dime range or a dollar range", () => {
    expect(amountMatch("64.13")).toEqual({ lo: 6413, hi: 6413 });
    expect(amountMatch("$-64.13")).toEqual({ lo: 6413, hi: 6413 });
    expect(amountMatch("64.1")).toEqual({ lo: 6410, hi: 6419 });
    expect(amountMatch("64")).toEqual({ lo: 6400, hi: 6499 });
    expect(amountMatch("1,200")).toEqual({ lo: 120000, hi: 120099 });
  });
  it("leaves words alone", () => {
    expect(amountMatch("starbucks")).toBeNull();
    expect(amountMatch("7-eleven")).toBeNull();
    expect(amountMatch("")).toBeNull();
  });
});

it("likePattern escapes wildcards", () => {
  expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
});

it("filterQuery round-trips and drops defaults", () => {
  const f = parseActivityFilter({ q: "gas", dir: "out", min: "5" });
  expect(filterQuery(f)).toBe("?q=gas&dir=out&min=5.00");
  expect(filterQuery(f, { limit: 200 })).toBe("?q=gas&dir=out&min=5.00&limit=200");
  expect(filterQuery(parseActivityFilter({}))).toBe("");
});
