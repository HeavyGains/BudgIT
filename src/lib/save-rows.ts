import "server-only";
import { desc, eq } from "drizzle-orm";
import type { getDb } from "@/db";
import { balances, imports, transactions } from "@/db/schema";
import type { NewRow } from "./feed";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Where a set of rows came from: a file, or one bank sync. */
export type Batch = { fileName: string; fileHash: string; rowCount: number; firstDate: string | null; lastDate: string | null };

/**
 * Saves new rows for an account in one go, the same way for CSV imports
 * and bank sync: one imports row for the batch, then the transactions,
 * oldest first. Vendor cleanup, categories, transfers and bills pick the
 * new rows up on the next page visit.
 *
 * With setsBalance, the account's balance becomes the running balance of
 * its newest row, unless a newer balance is already saved. A card's
 * balance is stored as the amount owed.
 */
export async function saveRows(db: Db, accountId: number, batch: Batch, rows: NewRow[], opts: { card: boolean; setsBalance: boolean }): Promise<number> {
  if (!rows.length) return 0;
  await db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(imports)
      .values({ accountId, ...batch, fileName: batch.fileName.slice(0, 200), addedCount: rows.length })
      .returning({ id: imports.id });
    for (let i = 0; i < rows.length; i += 200) {
      await tx.insert(transactions).values(rows.slice(i, i + 200).map((row) => ({ accountId, importId: saved.id, ...row })));
    }
    if (!opts.setsBalance) return;
    const [newest] = await tx.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf)).limit(1);
    const [last] = await tx.select().from(transactions).where(eq(transactions.accountId, accountId)).orderBy(desc(transactions.postedOn), desc(transactions.id)).limit(1);
    if (last && (!newest || newest.asOf <= last.postedOn)) {
      await tx.insert(balances).values({ accountId, asOf: last.postedOn, balanceCents: opts.card ? -last.balanceCents : last.balanceCents });
    }
  });
  return rows.length;
}
