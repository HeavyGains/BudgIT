import "server-only";
import { asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { getDb } from "@/db";
import { transactionSplits, transactions, type TransactionSplit } from "@/db/schema";
import { categoryLists } from "./categories-db";
import { setSplitRule } from "./split-rules-db";
import { readSplits, type SplitInput } from "./splits";

type Db = Awaited<ReturnType<typeof getDb>>;

/** True when the transaction in the outer query has been split. */
export const isSplit = sql`exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id})`;

/**
 * Rows in a category (null = Uncategorized): a split row when any of its
 * pieces is in it, otherwise by its own category.
 */
export function inCategory(category: string | null): SQL {
  const piece = category === null ? sql`${transactionSplits.category} is null` : sql`${transactionSplits.category} = ${category}`;
  const own = category === null ? sql`${transactions.category} is null` : sql`${transactions.category} = ${category}`;
  return sql`(exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id} and ${piece}) or (not ${isSplit} and ${own}))`;
}

/** The part of each row that counts toward a category: the whole amount, or the sum of its pieces there. */
export function categoryShare(category: string | null): SQL<number> {
  const piece = category === null ? sql`${transactionSplits.category} is null` : sql`${transactionSplits.category} = ${category}`;
  return sql<number>`(case when ${isSplit} then (select coalesce(sum(${transactionSplits.amountCents}), 0) from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id} and ${piece}) else ${transactions.amountCents} end)`;
}

/**
 * The money in (or out) of each row: its amount when it is that way, or
 * for a split row the sum of its pieces that way. A paycheck split by a
 * pay stub has gross pay in and its deductions out.
 */
export function splitSide(side: "in" | "out"): SQL<number> {
  const way = side === "in" ? sql`> 0` : sql`< 0`;
  return sql<number>`(case when ${isSplit} then (select coalesce(sum(${transactionSplits.amountCents}), 0) from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id} and ${transactionSplits.amountCents} ${way}) when ${transactions.amountCents} ${way} then ${transactions.amountCents} else 0 end)`;
}

/** The pieces of one transaction, in the order you typed them. Empty when it is not split. */
export async function getSplits(db: Db, transactionId: number): Promise<TransactionSplit[]> {
  return db
    .select()
    .from(transactionSplits)
    .where(eq(transactionSplits.transactionId, transactionId))
    .orderBy(asc(transactionSplits.sortOrder), asc(transactionSplits.id));
}

/** Pieces for many transactions at once, for the Activity list. */
export async function splitsFor(db: Db, ids: number[]): Promise<Map<number, TransactionSplit[]>> {
  const out = new Map<number, TransactionSplit[]>();
  if (!ids.length) return out;
  const rows = await db
    .select()
    .from(transactionSplits)
    .where(inArray(transactionSplits.transactionId, ids))
    .orderBy(asc(transactionSplits.sortOrder), asc(transactionSplits.id));
  for (const r of rows) out.set(r.transactionId, [...(out.get(r.transactionId) ?? []), r]);
  return out;
}

/**
 * Replaces a transaction's split. With everyFromVendor it becomes the
 * vendor's split rule instead, so every payment from that vendor, past
 * and future, splits the same way. Returns a problem to show, or null once saved.
 */
export async function saveSplits(db: Db, transactionId: number, inputs: SplitInput[], everyFromVendor = false): Promise<string | null> {
  const [tx] = await db
    .select({ amountCents: transactions.amountCents, vendorKey: transactions.vendorKey })
    .from(transactions)
    .where(eq(transactions.id, transactionId));
  if (!tx) return "That transaction is gone. Reload and try again.";
  const { all } = await categoryLists(db);
  const result = readSplits(inputs, tx.amountCents, all);
  if (!result.ok) return result.error;
  if (everyFromVendor) {
    if (!tx.vendorKey) return "BudgIT doesn't know this vendor, so the split can only go on this one.";
    await setSplitRule(db, tx.vendorKey, result.lines.map((l) => ({ category: l.category, cents: l.amountCents })));
    return null;
  }
  await db.transaction(async (t) => {
    await t.delete(transactionSplits).where(eq(transactionSplits.transactionId, transactionId));
    await t.insert(transactionSplits).values(result.lines.map((l, i) => ({ transactionId, category: l.category, amountCents: l.amountCents, sortOrder: i })));
  });
  return null;
}

/** Undoes a split, so the transaction counts in its own category again. */
export async function clearSplits(db: Db, transactionId: number) {
  await db.delete(transactionSplits).where(eq(transactionSplits.transactionId, transactionId));
}
