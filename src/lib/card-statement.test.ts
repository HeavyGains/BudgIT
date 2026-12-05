import { describe, expect, it } from "vitest";
import { csvDescription, isSofiStatement, newRows, parseStatement } from "./card-statement";

// Scrubbed from a real SoFi statement's text: same layout, made-up names and numbers.
const page1 = `ACCOUNT NUMBER: XXXX XXXX XXXX 0000
ACCOUNT SUMMARY
Credit Limit $20,000.00
Statement Closing Date January 13, 2027
Days in Billing Cycle 31
Previous Balance $1,615.37
Payments & Credits $500.00-
Purchases & Charges $1,209.09
INTEREST CHARGED $24.50
New Balance $2,348.96
PAYMENT INFORMATION
New Balance $2,348.96
Minimum Payment Due (MPD) $58.00
Payment Due Date February 08, 2027
SoFi Credit Card`;

const page2 = `TRANSACTIONS
Tranaction Date Post Date Reference Number Transaction Description Amount
12/28 12/29 7518412L1S66HYVMX PET CLINIC MORRO BAY CA $209.09
01/06 01/06 8135489LA00XV3DN8 SOFI INSTANT PAYMENT SAN FRANCISCOCA $500.00-
01/10 01/11 9135489LA00XV3DN9 BIG STORE    ONLINE $1,000.00
FEES
TOTAL FEES FOR THIS PERIOD $0.00
INTEREST CHARGED
Interest Charge on Purchases $24.50
TOTAL INTEREST FOR THIS PERIOD $24.50
Total interest charged in 2027 $24.50
Purchases 18.49% (v) $1,612.68 $24.50`;

describe("parseStatement", () => {
  const s = parseStatement([page1, page2]);

  it("reads the summary", () => {
    expect(isSofiStatement([page1, page2])).toBe(true);
    expect(s).toMatchObject({ closingDate: "2027-01-13", dueDate: "2027-02-08", previousCents: 161537, newBalanceCents: 234896, minimumCents: 5800, aprPct: 18.49, errors: [] });
  });

  it("reads rows with the card's signs, last year's December included", () => {
    expect(s.rows.map((r) => [r.date, r.postDate, r.type, r.amountCents, r.description])).toEqual([
      ["2026-12-28", "2026-12-29", "Sale", -20909, "PET CLINIC MORRO BAY CA"],
      ["2027-01-06", "2027-01-06", "Payment", 50000, "SOFI INSTANT PAYMENT SAN FRANCISCOCA"],
      ["2027-01-10", "2027-01-11", "Sale", -100000, "BIG STORE ONLINE"],
      ["2027-01-13", "2027-01-13", "Interest", -2450, "Interest Charge on Purchases"],
    ]);
  });

  it("works the running balance back from the new balance", () => {
    expect(s.rows.map((r) => r.balanceCents)).toEqual([-182446, -132446, -232446, -234896]);
  });

  it("says so when the rows don't add up", () => {
    const short = parseStatement([page1, page2.replace(/^01\/10.*$/m, "")]);
    expect(short.errors[0]).toMatch(/off by \$1,?000\.00/);
  });

  it("rejects something that isn't a statement", () => {
    expect(parseStatement(["hello"]).errors).toHaveLength(1);
  });
});

describe("newRows", () => {
  it("skips rows already imported from a CSV, matching each saved row once", () => {
    const s = parseStatement([page1, page2]);
    const saved = [
      { date: "2026-12-29", amountCents: -20909 },
      { date: "2027-01-14", amountCents: -2450 },
    ];
    expect(newRows(s.rows, saved)).toEqual([1, 2]);
  });
});

describe("csvDescription", () => {
  it("uses the CSV's name when one starts the same way", () => {
    expect(csvDescription("SOFI INSTANT PAYMENT SAN FRANCISCOCA", ["SOFI INSTANT PAYMENT", "SOFI"])).toBe("SOFI INSTANT PAYMENT");
  });
  it("else keeps up to 25 characters, whole words", () => {
    expect(csvDescription("MORRO BAY VETERINARY MORRO BAY CA", [])).toBe("MORRO BAY VETERINARY");
    expect(csvDescription("Interest Charge on Purchases", [])).toBe("Interest Charge on");
    expect(csvDescription("SHORT ONE CA", [])).toBe("SHORT ONE CA");
  });
});
