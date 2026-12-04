import { describe, expect, it } from "vitest";
import { addMonths, findSeries, looksStopped, monthlyCents, upcoming, type Charge } from "./recurrence";
import { billView } from "./bills";

let nextId = 1;
const c = (date: string, dollars: number): Charge => ({ id: nextId++, date, cents: Math.round(dollars * 100) });

/** One charge per month on about the same day. */
function monthly(from: string, months: number, dollars: number | ((i: number) => number), jitter: number[] = []): Charge[] {
  return Array.from({ length: months }, (_, i) => {
    const d = addMonths(from, i, Number(from.slice(8, 10)) + (jitter[i] ?? 0));
    return c(d, typeof dollars === "number" ? dollars : dollars(i));
  });
}

describe("findSeries", () => {
  it("finds a fixed monthly subscription", () => {
    const [s, ...rest] = findSeries(monthly("2026-01-09", 11, 18.99, [0, 1, -1, 0, 2, 0, 0, 1, 0, 0, 0]));
    expect(rest).toHaveLength(0);
    expect(s.cadence).toBe("monthly");
    expect(s.fixed).toBe(true);
    expect(s.typicalCents).toBe(1899);
    expect(s.confidence).toBe("high");
    expect(s.nextDate).toBe("2026-12-09");
  });

  it("follows a price change and plans for the new price", () => {
    const [s] = findSeries(monthly("2026-01-09", 10, (i) => (i < 4 ? 16.99 : 18.99)));
    expect(s.charges).toHaveLength(10);
    expect(s.typicalCents).toBe(1899);
    expect(s.fixed).toBe(true);
  });

  it("gives a variable utility a range and plans for its middle", () => {
    const amounts = [212, 277, 237, 162, 200, 309, 242, 290, 319, 358, 326];
    const [s] = findSeries(monthly("2026-01-19", 11, (i) => amounts[i], [0, -1, 2, 1, 3, 0, -2, 2, 0, -2, 1]));
    expect(s.cadence).toBe("monthly");
    expect(s.fixed).toBe(false);
    expect(s.lowCents).toBe(24200);
    expect(s.highCents).toBe(35800);
    expect(s.typicalCents).toBe(31400);
  });

  it("tells two subscriptions from one vendor apart", () => {
    const found = findSeries([...monthly("2026-01-05", 8, 22.99), ...monthly("2026-01-16", 4, 22.99)]);
    expect(found.map((s) => [s.charges.length, s.anchorDay])).toEqual([
      [8, 5],
      [4, 16],
    ]);
  });

  it("leaves out an extra charge on rent day, like a deposit", () => {
    const rent = monthly("2026-06-02", 6, 3850);
    const [s] = findSeries([...rent, c("2026-06-02", 800), c("2026-05-18", 1987.1)]);
    expect(s.charges).toHaveLength(6);
    expect(s.typicalCents).toBe(385000);
  });

  it("counts a skipped month as the same bill", () => {
    const charges = monthly("2026-01-13", 11, 45).filter((_, i) => i !== 4);
    const [s] = findSeries(charges);
    expect(s.cadence).toBe("monthly");
    expect(s.missed).toBe(1);
  });

  it("finds every-2-months bills", () => {
    const charges = ["2026-01-20", "2026-03-18", "2026-05-19", "2026-07-20", "2026-09-18", "2026-11-18"].map((d) => c(d, 67.24));
    const [s] = findSeries(charges);
    expect(s.cadence).toBe("bimonthly");
    expect(s.nextDate).toBe("2027-01-18");
  });

  it("ignores a store you shop at often", () => {
    const amounts = [119, 28, 86, 206, 51, 17, 25, 35, 15, 107, 38, 19, 60, 45, 95, 12];
    const dates = ["2025-11-02", "2025-11-14", "2025-11-26", "2025-12-01", "2026-01-01", "2026-01-16", "2026-02-12", "2026-02-12", "2026-03-11", "2026-04-05", "2026-05-09", "2026-05-10", "2026-06-04", "2026-07-08", "2026-08-26", "2026-09-30"];
    expect(findSeries(dates.map((d, i) => c(d, amounts[i])))).toEqual([]);
  });

  it("needs a third charge before two look like a yearly bill", () => {
    expect(findSeries([c("2025-11-28", 37.43), c("2026-11-26", 106.09), c("2026-11-23", 97)])).toEqual([]);
    const [s] = findSeries([c("2025-03-10", 120), c("2026-03-09", 120)]);
    expect(s.cadence).toBe("yearly");
    expect(s.confidence).toBe("low");
  });
});

describe("dates", () => {
  it("steps months onto the usual day, or the month's last day", () => {
    expect(addMonths("2026-01-31", 1, 31)).toBe("2026-02-28");
    expect(addMonths("2026-11-30", 2, 30)).toBe("2027-01-30");
  });

  it("calls a bill stopped once it is well overdue", () => {
    expect(looksStopped("2026-11-25", "monthly", "2026-12-01")).toBe(false);
    expect(looksStopped("2026-10-05", "monthly", "2026-12-01")).toBe(true);
  });

  it("rolls a due date forward past today", () => {
    expect(upcoming("2026-10-05", "monthly", 5, "2026-12-04")).toBe("2026-12-05");
  });

  it("works out a monthly share", () => {
    expect(monthlyCents(12000, "yearly")).toBe(1000);
    expect(monthlyCents(6724, "bimonthly")).toBe(3362);
  });
});

describe("billView", () => {
  const bill = { cadence: "monthly", fixed: true, typicalCents: 1630, anchorDay: 2, nextDate: "2026-12-02", active: true, userCents: null, userNextDate: null };

  it("shows a bill just past due as late, not yet imported", () => {
    const v = billView(bill, "2026-12-04");
    expect(v).toMatchObject({ late: true, due: "2026-12-02", inDays: -2, group: "Monthly, same each time" });
  });

  it("moves on to the next date once it is long overdue", () => {
    expect(billView(bill, "2026-12-20")).toMatchObject({ late: false, due: "2027-01-02" });
  });

  it("uses your amount and date", () => {
    const v = billView({ ...bill, fixed: false, userCents: 2000, userNextDate: "2026-12-10" }, "2026-12-04");
    expect(v).toMatchObject({ amountCents: 2000, due: "2026-12-10", inDays: 6, group: "Monthly, same each time" });
  });
});
