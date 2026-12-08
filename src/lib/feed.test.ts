import { describe, expect, it } from "vitest";
import { planFeed, splitFeedName, type FeedTx, type SavedRow } from "./feed";
import { unmatched } from "./overlap";

const tx = (id: string, date: string, amountCents: number, description = "COFFEE SHOP", pending = false): FeedTx => ({ id, date, amountCents, description, pending });
const saved = (key: string, date: string, amountCents: number, description = "COFFEE SHOP", type = "DEBIT_CARD", balanceCents = 10_000): SavedRow => ({ key, date, amountCents, description, type, balanceCents });

describe("unmatched", () => {
  it("matches each saved row once, within the day window", () => {
    const rows = [
      { dates: ["2026-12-01"], amountCents: -500 },
      { dates: ["2026-12-01"], amountCents: -500 },
      { dates: ["2026-12-10"], amountCents: -500 },
    ];
    expect(unmatched(rows, [{ date: "2026-12-02", amountCents: -500 }], 3)).toEqual([1, 2]);
  });
});

describe("planFeed", () => {
  it("skips pending rows and rows already synced", () => {
    const plan = planFeed([tx("a", "2026-12-01", -500), tx("b", "2026-12-02", -700, "GAS", true)], [saved("f|a", "2026-12-01", -500)], null);
    expect(plan.rows).toEqual([]);
    expect(plan.alreadyHad).toBe(1);
    expect(plan.pending).toBe(1);
  });

  it("skips rows a CSV already brought in, by amount and a date within 3 days", () => {
    const plan = planFeed([tx("a", "2026-12-04", -500), tx("b", "2026-12-04", -900)], [saved("2026-12-01|-500|x", "2026-12-01", -500)], null);
    expect(plan.rows.map((r) => r.dedupeKey)).toEqual(["f|b"]);
    expect(plan.alreadyHad).toBe(1);
  });

  it("borrows the CSV name and type, and keys rows by feed id", () => {
    const plan = planFeed([tx("z9", "2026-12-05", -1234, "NAUTICAL BEAN MORRO BAY CA")], [saved("k", "2026-11-01", -300, "NAUTICAL BEAN", "DEBIT_CARD")], null);
    expect(plan.rows[0]).toMatchObject({ postedOn: "2026-12-05", description: "NAUTICAL BEAN", type: "DEBIT_CARD", dedupeKey: "f|z9" });
  });

  it("counts running balances back from the feed balance, oldest row first", () => {
    const plan = planFeed([tx("b", "2026-12-06", -200, "B"), tx("a", "2026-12-05", -100, "A")], [], 5_000);
    expect(plan.rows.map((r) => [r.description, r.balanceCents])).toEqual([
      ["A", 5_200],
      ["B", 5_000],
    ]);
  });

  it("counts on from the newest saved balance when the feed has none", () => {
    const plan = planFeed([tx("a", "2026-12-20", 1_000, "PAY")], [saved("k", "2026-11-01", -300, "X", "", 4_000)], null);
    expect(plan.rows[0].balanceCents).toBe(5_000);
  });
});

describe("planFeed balances", () => {
  it("counts back over rows already saved too", () => {
    const plan = planFeed(
      [tx("a", "2026-12-01", -100, "A"), tx("b", "2026-12-03", -300, "B")],
      [saved("csv", "2026-12-03", -300, "B")],
      1_000,
    );
    expect(plan.rows.map((r) => [r.dedupeKey, r.balanceCents])).toEqual([["f|a", 1_300]]);
  });

  it("learns names from history but matches only against saved", () => {
    const plan = planFeed([tx("a", "2026-12-05", -500, "NAUTICAL BEAN #12")], [], null, [saved("old", "2026-01-05", -500, "NAUTICAL BEAN", "DEBIT_CARD")]);
    expect(plan.rows[0]).toMatchObject({ description: "NAUTICAL BEAN", type: "DEBIT_CARD" });
  });
});

describe("planFeed new ids", () => {
  it("treats a synced row whose id changed as the same row", () => {
    const plan = planFeed([tx("new1", "2026-12-06", -500, "GROCERY STORE")], [saved("f|old1", "2026-12-06", -500, "GROCERY STORE")], null);
    expect(plan.rows).toEqual([]);
  });
  it("keeps a real second purchase when the first id is still there", () => {
    const plan = planFeed(
      [tx("old1", "2026-12-06", -500, "GROCERY STORE"), tx("new2", "2026-12-06", -500, "GROCERY STORE")],
      [saved("f|old1", "2026-12-06", -500, "GROCERY STORE")],
      null,
    );
    expect(plan.rows.map((r) => r.dedupeKey)).toEqual(["f|new2"]);
  });
});

describe("splitFeedName", () => {
  it("moves SoFi's prefix into the type", () => {
    expect(splitFeedName("Debit Card: JERSEY MIKES", -2386)).toEqual({ description: "JERSEY MIKES", type: "DEBIT_CARD" });
    expect(splitFeedName("ACH: CLOUDFLARE", -418)).toEqual({ description: "CLOUDFLARE", type: "DIRECT_PAY" });
    expect(splitFeedName("ACH: LOCKHEED MARTIN", 250000)).toEqual({ description: "LOCKHEED MARTIN", type: "DIRECT_DEPOSIT" });
  });
  it("leaves other names alone", () => {
    expect(splitFeedName("SQ *PIZZA REPUBLIC", -1200)).toEqual({ description: "SQ *PIZZA REPUBLIC", type: "" });
    expect(splitFeedName("Note: something", -1)).toEqual({ description: "Note: something", type: "" });
  });
  it("is used when planning, so names match the CSV's", () => {
    const plan = planFeed([tx("a", "2026-12-07", -2386, "Debit Card: JERSEY MIKES")], [], null, [saved("k", "2026-11-01", -900, "JERSEY MIKES 20202", "DEBIT_CARD")]);
    expect(plan.rows[0]).toMatchObject({ description: "JERSEY MIKES", type: "DEBIT_CARD" });
  });
});
