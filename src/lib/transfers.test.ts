import { describe, expect, it } from "vitest";
import { detectTransfers, ruleFor, type TxFacts } from "./transfers";

let next = 1;
function tx(postedOn: string, description: string, type: string, dollars: number): TxFacts {
  return { id: next++, postedOn, description, type, amountCents: Math.round(dollars * 100) };
}

describe("ruleFor", () => {
  it("knows SoFi Vault moves, round-ups, card payments and ATM cash", () => {
    expect(ruleFor(tx("2026-01-01", "To Splurge Vault", "WITHDRAWAL", -5))).toBe("To savings (Vault)");
    expect(ruleFor(tx("2026-01-01", "From Splurge Vault", "DEPOSIT", 40))).toBe("From savings (Vault)");
    expect(ruleFor(tx("2026-01-01", "Roundup *SHELL", "ROUNDUP", -0.42))).toBe("Round-up to savings");
    expect(ruleFor(tx("2026-01-01", "Miscellaneous Debit", "ROUNDUP", -0.01))).toBe("Round-up to savings");
    expect(ruleFor(tx("2026-01-01", "SoFi Credit Card", "CREDIT_CARD_DIRECT_PAYMENT", -800))).toBe("Card payment");
    expect(ruleFor(tx("2026-01-01", "SOFI CC PAY", "DIRECT_PAY", -1000))).toBe("Card payment");
    expect(ruleFor(tx("2026-01-01", "CVS STORE #09662", "ATM", -300))).toBe("ATM to Cash");
  });

  it("treats brokerages as investing and matches your own held accounts by name", () => {
    expect(ruleFor(tx("2026-01-01", "SOFI SECURITIES", "DIRECT_PAY", -75))).toBe("Into investments");
    expect(ruleFor(tx("2026-01-01", "COINBASE INC.", "DIRECT_PAY", -29.99))).toBe("Into investments");
    const held = [{ name: "Logix savings", institution: "Logix Federal Credit Union", kind: "elsewhere" as const }];
    expect(ruleFor(tx("2026-01-01", "LOGIX FCU", "DEPOSIT", 5000), held)).toBe("From Logix savings");
    const coinbase = [{ name: "Coinbase", institution: null, kind: "crypto" as const }];
    expect(ruleFor(tx("2026-01-01", "Coinbase.com", "DIRECT_PAY", -29.99), coinbase)).toBe("To Coinbase");
  });

  it("leaves real spending and income alone", () => {
    expect(ruleFor(tx("2026-01-01", "SHELL OIL 123", "DEBIT_CARD", -40))).toBeNull();
    expect(ruleFor(tx("2026-01-01", "LOCKHEED MARTIN", "DIRECT_DEPOSIT", 2547.31))).toBeNull();
    expect(ruleFor(tx("2026-01-01", "Interest earned", "INTEREST_EARNED", 1.2))).toBeNull();
    // A 401(k) named after the employer must not turn paychecks into transfers.
    const plan = [
      { name: "Lockheed savings plan", institution: "Lockheed Martin", kind: "retirement" as const },
      { name: "Lockheed stock", institution: "Lockheed", kind: "other" as const },
    ];
    expect(ruleFor(tx("2026-01-01", "LOCKHEED MARTIN", "DIRECT_DEPOSIT", 2547.31), plan)).toBeNull();
    // A generic word in an account name must not match everything.
    const held = [{ name: "Credit union", institution: "SoFi", kind: "elsewhere" as const }];
    expect(ruleFor(tx("2026-01-01", "SOFI BANK, N.A", "DIRECT_PAY", -3000), held)).toBeNull();
  });
});

describe("detectTransfers", () => {
  it("pairs money in with the same amount going back out within 3 days", () => {
    const credit = tx("2026-11-05", "Miscellaneous Credit", "OTHER", 1000);
    const zelle = tx("2026-11-05", "GM Financial", "DIRECT_PAY", -1000);
    const rent = tx("2026-06-02", "Haven Properties", "DIRECT_PAY", -800);
    const check = tx("2026-06-04", "Mobile Check Deposit", "CHECK_DEPOSIT", 800);
    const late = tx("2026-05-01", "Miscellaneous Credit", "OTHER", 500);
    const tooLate = tx("2026-05-08", "Zelle® Payment to Amy", "ZELLE", -500);
    const v = detectTransfers([credit, zelle, rent, check, late, tooLate]);
    expect(v.get(credit.id)).toEqual({ flow: "transfer", note: "Pass-through in", pairId: zelle.id });
    expect(v.get(zelle.id)).toEqual({ flow: "transfer", note: "Pass-through out", pairId: credit.id });
    // Money out first, then in (rent then a check) is not a pass-through.
    expect(v.get(rent.id)?.flow).toBe("normal");
    expect(v.get(check.id)?.flow).toBe("normal");
    expect(v.get(late.id)?.flow).toBe("normal");
  });

  it("never pairs a payment to a person: Zelle and P2P are real spending", () => {
    const credit = tx("2026-11-05", "Miscellaneous Credit", "OTHER", 1000);
    const zelle = tx("2026-11-05", "Zelle® Payment to Jeremy", "ZELLE", -1000);
    const p2p = tx("2026-11-06", "Nathan", "P2P", -1000);
    const v = detectTransfers([credit, zelle, p2p]);
    expect([...v.values()].every((x) => x.flow === "normal")).toBe(true);
  });

  it("ignores paychecks, card refunds and small amounts", () => {
    const pay = tx("2026-01-02", "LOCKHEED MARTIN", "DIRECT_DEPOSIT", 2000);
    const out = tx("2026-01-03", "GM Financial", "DIRECT_PAY", -2000);
    const refund = tx("2026-01-02", "TARGET", "DEBIT_CARD", 150);
    const buy = tx("2026-01-03", "TARGET", "DEBIT_CARD", -150);
    const small = tx("2026-01-02", "Venmo", "P2P", 20);
    const smallOut = tx("2026-01-02", "Venmo", "P2P", -20);
    const v = detectTransfers([pay, out, refund, buy, small, smallOut]);
    expect([...v.values()].every((x) => x.flow === "normal")).toBe(true);
  });

  it("uses each row in only one pair", () => {
    const a = tx("2026-02-01", "Miscellaneous Credit", "OTHER", 300);
    const b = tx("2026-02-01", "To brokerage", "DIRECT_PAY", -300);
    const c = tx("2026-02-02", "To brokerage again", "DIRECT_PAY", -300);
    const v = detectTransfers([a, b, c]);
    expect(v.get(b.id)?.pairId).toBe(a.id);
    expect(v.get(c.id)?.flow).toBe("normal");
  });
});
