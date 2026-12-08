import { describe, expect, it } from "vitest";
import { claimUrl, parseAccountSet, splitAccess } from "./simplefin";

describe("claimUrl", () => {
  it("decodes a setup token", () => {
    const token = Buffer.from("https://bridge.example.org/simplefin/claim/abc").toString("base64");
    expect(claimUrl(` ${token}\n`)).toBe("https://bridge.example.org/simplefin/claim/abc");
  });
  it("refuses junk and plain http", () => {
    expect(() => claimUrl("hello")).toThrow();
    expect(() => claimUrl(Buffer.from("http://x.org/claim").toString("base64"))).toThrow();
    expect(() => claimUrl("")).toThrow();
  });
});

describe("splitAccess", () => {
  it("moves the user and password into a Basic header", () => {
    const { base, auth } = splitAccess("https://user:p%40ss@bridge.example.org/simplefin");
    expect(base).toBe("https://bridge.example.org/simplefin");
    expect(auth).toBe("Basic " + Buffer.from("user:p@ss").toString("base64"));
  });
});

describe("parseAccountSet", () => {
  it("reads version 2 accounts, connections and errors", () => {
    const { accounts, errors } = parseAccountSet({
      errlist: [{ code: "con.auth", msg: "SoFi needs you to sign in again" }],
      connections: [{ conn_id: "c1", name: "SoFi", org_id: "o", sfin_url: "https://x" }],
      accounts: [
        {
          id: "a1",
          name: "Checking",
          conn_id: "c1",
          currency: "USD",
          balance: "1234.5",
          "balance-date": 1_765_000_000,
          transactions: [
            { id: "t1", posted: 1_765_000_000, amount: "-12.34", description: "COFFEE" },
            { id: "t2", posted: 0, transacted_at: 1_765_000_000, amount: "-5", description: "GAS", pending: true },
          ],
        },
      ],
    });
    expect(errors).toEqual(["SoFi needs you to sign in again"]);
    expect(accounts[0]).toMatchObject({ id: "a1", bank: "SoFi", balanceCents: 123_450 });
    expect(accounts[0].transactions.map((t) => [t.id, t.amountCents, t.pending])).toEqual([
      ["t1", -1_234, false],
      ["t2", -500, true],
    ]);
  });
});
