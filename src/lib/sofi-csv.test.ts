import { describe, expect, it } from "vitest";
import { chainBreaks, dedupeKeys, parseDate, parseSofiCsv, splitCsv } from "./sofi-csv";

// Newest first, like SoFi. Two real $300 ATM withdrawals on the same day.
const SAMPLE = [
  "﻿Date,Description,Type,Amount,Current balance,Status",
  '2025-11-18,"Kroger, Inc.",DEBIT_CARD,-64.13,1921.47,Posted',
  "2025-11-17,CVS ATM,ATM,-300,1985.6,Posted",
  "2025-11-17,CVS ATM,ATM,-300,2285.6,Posted",
  "2025-11-15,ACME PAYROLL®,DIRECT_DEPOSIT,2585.6,2585.6,Posted",
].join("\r\n");

describe("SoFi CSV", () => {
  it("splits quoted cells with commas and escaped quotes", () => {
    expect(splitCsv('a,"b, c","say ""hi"""\n1,2,3\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });

  it("reads dates in either format and rejects bad ones", () => {
    expect(parseDate("2025-11-17")).toBe("2025-11-17");
    expect(parseDate("11/7/2025")).toBe("2025-11-07");
    expect(parseDate("1/2/25")).toBe("2025-01-02");
    expect(parseDate("2/30/2025")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });

  it("parses rows oldest first with exact cents", () => {
    const { rows, errors } = parseSofiCsv(SAMPLE);
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.date, r.amountCents, r.balanceCents])).toEqual([
      ["2025-11-15", 258560, 258560],
      ["2025-11-17", -30000, 228560],
      ["2025-11-17", -30000, 198560],
      ["2025-11-18", -6413, 192147],
    ]);
    expect(rows[3].description).toBe("Kroger, Inc.");
    expect(rows[0].description).toBe("ACME PAYROLL®");
  });

  it("explains a file that is not a SoFi export", () => {
    expect(parseSofiCsv("Date,Memo,Amount\n2025-01-01,x,1").errors[0]).toMatch(/Missing columns: description, type, current balance, status/);
  });

  it("flags unreadable lines and skips pending rows", () => {
    const text = SAMPLE + "\r\nnot a date,x,OTHER,1,1,Posted\r\n2025-11-19,Pending thing,DEBIT_CARD,-5,1916.47,Pending";
    const { rows, errors } = parseSofiCsv(text);
    expect(errors).toEqual(["Line 6: could not read the date, amount or balance."]);
    expect(rows.filter((r) => !r.posted)).toHaveLength(1);
  });

  it("passes the balance chain, and catches a missing row", () => {
    const { rows } = parseSofiCsv(SAMPLE);
    expect(chainBreaks(rows)).toEqual([]);
    const missing = [rows[0], rows[2], rows[3]];
    expect(chainBreaks(missing)).toEqual([
      { date: "2025-11-17", description: "CVS ATM", expectedCents: 228560, actualCents: 198560 },
    ]);
  });

  it("keeps real repeats apart and matches the same row across exports", () => {
    const { rows } = parseSofiCsv(SAMPLE);
    const keys = dedupeKeys(rows);
    expect(new Set(keys).size).toBe(4);
    const later = parseSofiCsv(SAMPLE.split("\r\n").slice(0, 3).join("\n")).rows;
    expect(dedupeKeys(later).every((k) => keys.includes(k))).toBe(true);
  });

  it("numbers exact repeats inside one file", () => {
    const row = { line: 1, date: "2025-01-01", description: "x", type: "P2P", amountCents: 5, balanceCents: 5, posted: true };
    expect(dedupeKeys([row, { ...row, amountCents: -5, balanceCents: 0 }, row])[2]).toMatch(/#2$/);
  });
});
