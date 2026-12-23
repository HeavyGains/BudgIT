import "server-only";
import { and, count, desc, eq, inArray, like, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, transactions } from "@/db/schema";

type Db = Awaited<ReturnType<typeof getDb>>;

/** New rows from bank sync you haven't checked yet. Transfers (card payments, savings moves) skip the queue. */
const waiting = and(eq(transactions.reviewed, false), like(transactions.dedupeKey, "f|%"), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`);

export type ReviewRow = { id: number; date: string; cents: number; vendor: string; description: string; category: string | null; account: string };

/** How many synced charges are waiting for a look. */
export async function reviewCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(transactions).where(waiting);
  return row?.n ?? 0;
}

/** The newest waiting rows first. */
export async function reviewQueue(db: Db, limit = 50): Promise<ReviewRow[]> {
  return db
    .select({
      id: transactions.id,
      date: transactions.postedOn,
      cents: transactions.amountCents,
      vendor: sql<string>`coalesce(${transactions.vendor}, ${transactions.description})`,
      description: transactions.description,
      category: transactions.category,
      account: accounts.name,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(waiting)
    .orderBy(desc(transactions.postedOn), desc(transactions.id))
    .limit(limit);
}

/** Marks rows checked; with no ids, every waiting row. */
export async function markReviewed(db: Db, ids?: number[]) {
  if (ids && !ids.length) return;
  await db
    .update(transactions)
    .set({ reviewed: true })
    .where(ids ? inArray(transactions.id, ids) : waiting);
}
