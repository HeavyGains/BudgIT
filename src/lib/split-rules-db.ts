import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { paystubs, splitRules, transactionSplits, transactions } from "@/db/schema";
import { paycheckPieces, readLines } from "./paystubs";
import { readRuleParts, scaleSplit, type RulePart } from "./splits";

type Db = Awaited<ReturnType<typeof getDb>>;

/** The split rule for a vendor, or null. */
export async function getSplitRule(db: Db, vendorKey: string): Promise<RulePart[] | null> {
  const [rule] = await db.select().from(splitRules).where(eq(splitRules.match, vendorKey.toLowerCase()));
  return rule ? readRuleParts(rule.parts) : null;
}

/**
 * Makes every row of a vendor split like the example, past and future.
 * One-off splits on that vendor's rows are replaced, like a vendor-wide
 * category replaces one-off category picks.
 */
export async function setSplitRule(db: Db, vendorKey: string, parts: RulePart[]) {
  const match = vendorKey.toLowerCase();
  const json = JSON.stringify(parts.map((p) => ({ category: p.category, cents: Math.abs(p.cents) })));
  await db.insert(splitRules).values({ match, parts: json }).onConflictDoUpdate({ target: splitRules.match, set: { parts: json } });
  const rows = db.select({ id: transactions.id }).from(transactions).where(sql`lower(${transactions.vendorKey}) = ${match}`);
  await db.delete(transactionSplits).where(inArray(transactionSplits.transactionId, rows));
  await applySplitRules(db);
}

/** Stops splitting a vendor's rows; the splits the rule made go away. */
export async function removeSplitRule(db: Db, vendorKey: string) {
  await db.delete(splitRules).where(eq(splitRules.match, vendorKey.toLowerCase()));
  await applySplitRules(db);
}

/**
 * Brings rule-made splits up to date: every vendor row with a rule and no
 * split of your own gets the rule's split for its amount, and rule-made
 * splits whose rule is gone are removed. Paychecks from an employer with a
 * pay stub are split into gross pay and deductions. Transfers are never split.
 * Cheap enough to run on each visit, so new imports are split right away.
 */
export async function applySplitRules(db: Db): Promise<number> {
  const rules = await db.select().from(splitRules);
  const byMatch = new Map(rules.map((r) => [r.match, readRuleParts(r.parts)]));
  // A pay stub splits that employer's deposits into gross pay and deductions. It wins over a split rule.
  const stubs = new Map(
    (await db.select().from(paystubs)).map((s) => [s.match, { grossCents: s.grossCents, incomeCategory: s.incomeCategory, lines: readLines(s.lines) }]),
  );
  const existing = await db.select().from(transactionSplits);
  const own = new Set(existing.filter((s) => !s.byRule).map((s) => s.transactionId));
  const made = new Map<number, typeof existing>();
  for (const s of existing.filter((s) => s.byRule)) made.set(s.transactionId, [...(made.get(s.transactionId) ?? []), s]);

  const keys = [...new Set([...byMatch.keys(), ...stubs.keys()])];
  const rows = keys.length
    ? await db
        .select({ id: transactions.id, vendorKey: transactions.vendorKey, amountCents: transactions.amountCents })
        .from(transactions)
        .where(and(inArray(sql`lower(${transactions.vendorKey})`, keys), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`))
    : [];

  const want = new Map<number, { category: string | null; amountCents: number }[]>();
  for (const r of rows) {
    if (own.has(r.id) || r.amountCents === 0) continue;
    const key = r.vendorKey!.toLowerCase();
    const stub = stubs.get(key);
    const pay = stub ? paycheckPieces(r.amountCents, stub) : [];
    if (pay.length) {
      want.set(r.id, pay);
      continue;
    }
    const parts = byMatch.get(key);
    if (parts?.length) want.set(r.id, scaleSplit(r.amountCents, parts));
  }

  const same = (id: number) => {
    const have = (made.get(id) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
    const next = want.get(id) ?? [];
    return have.length === next.length && have.every((h, i) => h.category === next[i].category && h.amountCents === next[i].amountCents);
  };
  const stale = [...new Set([...made.keys(), ...want.keys()])].filter((id) => !same(id));
  if (!stale.length) return 0;
  await db.transaction(async (tx) => {
    for (const id of stale) {
      await tx.delete(transactionSplits).where(and(eq(transactionSplits.transactionId, id), eq(transactionSplits.byRule, true)));
      const next = want.get(id);
      if (next?.length) {
        await tx.insert(transactionSplits).values(next.map((p, i) => ({ transactionId: id, category: p.category, amountCents: p.amountCents, sortOrder: i, byRule: true })));
      }
    }
  });
  return stale.length;
}
