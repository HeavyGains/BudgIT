import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, transactions } from "@/db/schema";
import { isBalanceOnly } from "./accounts";
import { detectTransfers } from "./transfers";

type Db = Awaited<ReturnType<typeof getDb>>;

/**
 * Re-runs transfer detection over every row you have not changed yourself
 * and saves what moved. Cheap enough to run on each Activity visit, so new
 * imports and newly added accounts are picked up without a button.
 */
export async function refreshTransfers(db: Db): Promise<number> {
  const [rows, held] = await Promise.all([
    db
      .select({
        id: transactions.id,
        postedOn: transactions.postedOn,
        description: transactions.description,
        type: transactions.type,
        amountCents: transactions.amountCents,
        flow: transactions.flow,
        flowNote: transactions.flowNote,
        pairId: transactions.pairId,
        accountKind: accounts.kind,
      })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .where(eq(transactions.flowByUser, false)),
    db.select({ name: accounts.name, institution: accounts.institution, kind: accounts.kind }).from(accounts).where(eq(accounts.archived, false)),
  ]);
  const verdicts = detectTransfers(rows, held.filter((a) => isBalanceOnly(a.kind)));
  const changed = rows.filter((r) => {
    const v = verdicts.get(r.id)!;
    return v.flow !== r.flow || v.note !== r.flowNote || v.pairId !== r.pairId;
  });
  if (changed.length) {
    await db.transaction(async (tx) => {
      for (const r of changed) {
        const v = verdicts.get(r.id)!;
        await tx.update(transactions).set({ flow: v.flow, flowNote: v.note, pairId: v.pairId }).where(eq(transactions.id, r.id));
      }
    });
  }
  return changed.length;
}

/** You marked a row yourself. A pass-through pair changes together. */
export async function setTransfer(db: Db, id: number, transfer: boolean) {
  const ids = await withPair(db, id);
  // pairId is kept so "Undo" can put both halves back.
  await db
    .update(transactions)
    .set(transfer ? { flow: "transfer", flowNote: "Marked by you", flowByUser: true } : { flow: "normal", flowNote: null, flowByUser: true })
    .where(inArray(transactions.id, ids));
}

/** Undo your change: hand the row (and its pair) back to automatic detection. */
export async function resetTransfer(db: Db, id: number) {
  await db.update(transactions).set({ flowByUser: false, flow: null }).where(inArray(transactions.id, await withPair(db, id)));
  await refreshTransfers(db);
}

async function withPair(db: Db, id: number): Promise<number[]> {
  const [row] = await db.select({ pairId: transactions.pairId }).from(transactions).where(eq(transactions.id, id));
  if (!row) return [];
  return row.pairId ? [id, row.pairId] : [id];
}
