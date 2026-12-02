import { describe, expect, it } from "vitest";
import {
  parseCoinGecko,
  parseQuantity,
  parseSymbol,
  parseYahooChart,
  sortByValue,
  valueCents,
} from "./prices";

describe("price parsing", () => {
  it("reads CoinGecko prices by symbol", () => {
    const prices = parseCoinGecko({ btc: { usd: 59875 }, eth: { usd: 1668.74 }, bad: {} });
    expect([...prices]).toEqual([
      ["BTC", 59875],
      ["ETH", 1668.74],
    ]);
    expect(parseCoinGecko(null).size).toBe(0);
  });

  it("reads the Yahoo chart price", () => {
    expect(parseYahooChart({ chart: { result: [{ meta: { regularMarketPrice: 351.19 } }] } })).toBe(351.19);
    expect(parseYahooChart({ chart: { result: null, error: { code: "Not Found" } } })).toBeNull();
    expect(parseYahooChart(null)).toBeNull();
  });
});

describe("valueCents", () => {
  it("multiplies quantity by price and rounds to cents", () => {
    expect(valueCents("0.5", 59875)).toBe(2993750);
    expect(valueCents("1000", 0.059455)).toBe(5946);
    expect(valueCents("12.345", 351.19)).toBe(433544);
  });
});

describe("inputs", () => {
  it("accepts quantities and rejects junk", () => {
    expect(parseQuantity("0.04213")).toBe("0.04213");
    expect(parseQuantity("1,250")).toBe("1250");
    expect(parseQuantity(".5")).toBe(".5");
    for (const bad of ["", ".", "-1", "abc", "1e5"]) expect(parseQuantity(bad)).toBeNull();
  });

  it("normalizes symbols", () => {
    expect(parseSymbol(" btc ")).toBe("BTC");
    expect(parseSymbol("brk-b")).toBe("BRK-B");
    expect(parseSymbol("")).toBeNull();
    expect(parseSymbol("A B")).toBeNull();
  });
});

describe("sortByValue", () => {
  it("puts the largest dollar value first and unpriced last", () => {
    const prices = new Map([["BTC", 60000], ["ETH", 1700], ["DOGE", 0.06]]);
    const rows = [
      { symbol: "DOGE", quantity: "5000" },
      { symbol: "ZZZ", quantity: "9" },
      { symbol: "ETH", quantity: "2" },
      { symbol: "BTC", quantity: "0.01" },
    ];
    expect(sortByValue(rows, prices).map((r) => r.symbol)).toEqual(["ETH", "BTC", "DOGE", "ZZZ"]);
  });
});
