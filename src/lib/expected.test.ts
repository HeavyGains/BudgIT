import { describe, expect, it } from "vitest";
import { forecastInputs, isDate, nextDate, nextYearly, whenText } from "./expected";

describe("expected items", () => {
  it("checks dates", () => {
    expect(isDate("2027-03-14")).toBe(true);
    expect(isDate("2027-02-30")).toBe(false);
    expect(isDate("3/14/2027")).toBe(false);
  });

  it("finds the next yearly date", () => {
    expect(nextYearly("2025-03-14", "2026-12-05")).toBe("2027-03-14");
    expect(nextYearly("2025-12-20", "2026-12-05")).toBe("2026-12-20");
    expect(nextYearly("2024-02-29", "2027-01-01")).toBe("2027-02-28");
    expect(nextYearly("2026-12-05", "2026-12-05")).toBe("2026-12-05");
  });

  it("drops a one-time item once it is past", () => {
    expect(nextDate({ repeat: "once", on: "2026-12-01" }, "2026-12-05")).toBeNull();
    expect(nextDate({ repeat: "once", on: "2027-01-10" }, "2026-12-05")).toBe("2027-01-10");
  });

  it("feeds the forecast as money out", () => {
    const { repeats, once } = forecastInputs(
      [
        { id: 1, label: "DMV: Tacoma", category: null, amountCents: 18500, repeat: "yearly", on: "2026-03-14" },
        { id: 2, label: "Tires", category: null, amountCents: 60000, repeat: "once", on: "2027-01-10" },
      ],
      "2026-12-05",
    );
    expect(repeats).toEqual([expect.objectContaining({ cadence: "yearly", next: "2027-03-14", cents: -18500, anchorDay: 14 })]);
    expect(once).toEqual([expect.objectContaining({ date: "2027-01-10", cents: -60000 })]);
  });

  it("reads well", () => {
    expect(whenText({ repeat: "yearly", on: "2026-03-14" })).toBe("Every year on Mar 14");
    expect(whenText({ repeat: "once", on: "2027-01-10" })).toBe("Once, Jan 10 2027");
  });
});
