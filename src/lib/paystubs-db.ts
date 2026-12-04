import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { paystubs, transactions } from "@/db/schema";
import { categoryLists } from "./categories-db";
import { readLines, readPaystub, type Paystub, type PaystubInput } from "./paystubs";
import { applySplitRules } from "./split-rules-db";

type Db = Awaited<ReturnType<typeof getDb>>;

export type SavedPaystub = Paystub & { id: number; match: string; employer: string };

function toStub(row: typeof paystubs.$inferSelect): SavedPaystub {
  return { id: row.id, match: row.match, employer: row.employer, grossCents: row.grossCents, incomeCategory: row.incomeCategory, lines: readLines(row.lines) };
}

/** Every saved pay stub, by employer. */
export async function listPaystubs(db: Db): Promise<SavedPaystub[]> {
  return (await db.select().from(paystubs).orderBy(paystubs.employer)).map(toStub);
}

/** The pay stub for an employer's vendorKey, or null. */
export async function getPaystub(db: Db, vendorKey: string): Promise<SavedPaystub | null> {
  const [row] = await db.select().from(paystubs).where(eq(paystubs.match, vendorKey.toLowerCase()));
  return row ? toStub(row) : null;
}

/** Recent deposits from an employer, newest first, for checking the stub against. */
export async function recentPaychecks(db: Db, vendorKey: string, limit = 12) {
  return db
    .select({ id: transactions.id, postedOn: transactions.postedOn, amountCents: transactions.amountCents })
    .from(transactions)
    .where(and(sql`lower(${transactions.vendorKey}) = ${vendorKey.toLowerCase()}`, sql`${transactions.amountCents} > 0`, sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`))
    .orderBy(desc(transactions.postedOn), desc(transactions.id))
    .limit(limit);
}

/**
 * Saves the pay stub for the employer of an example paycheck. Gross minus
 * deductions must come to that deposit. Every paycheck from the employer,
 * past and future, is then split by it. Returns a problem to show, or null.
 */
export async function savePaystub(db: Db, txId: number, grossText: string, incomeCategory: string, inputs: PaystubInput[]): Promise<string | null> {
  const [tx] = await db
    .select({ amountCents: transactions.amountCents, vendorKey: transactions.vendorKey, vendor: transactions.vendor })
    .from(transactions)
    .where(eq(transactions.id, txId));
  if (!tx) return "That paycheck is gone. Reload and try again.";
  if (!tx.vendorKey) return "BudgIT doesn't know who this paycheck is from, so it can't keep a stub for it.";
  if (tx.amountCents <= 0) return "A pay stub goes on a paycheck deposit.";
  const { all } = await categoryLists(db);
  const result = readPaystub(grossText, incomeCategory, inputs, tx.amountCents, all);
  if (!result.ok) return result.error;
  const values = {
    match: tx.vendorKey.toLowerCase(),
    employer: tx.vendor ?? tx.vendorKey,
    grossCents: result.stub.grossCents,
    incomeCategory: result.stub.incomeCategory,
    lines: JSON.stringify(result.stub.lines),
  };
  await db.insert(paystubs).values(values).onConflictDoUpdate({ target: paystubs.match, set: values });
  await applySplitRules(db);
  return null;
}

/** Removes an employer's stub; its paychecks count whole again. */
export async function removePaystub(db: Db, id: number) {
  await db.delete(paystubs).where(eq(paystubs.id, id));
  await applySplitRules(db);
}
