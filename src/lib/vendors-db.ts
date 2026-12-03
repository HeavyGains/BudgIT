import "server-only";
import { eq } from "drizzle-orm";
import type { getDb } from "@/db";
import { transactions, vendorRules } from "@/db/schema";
import { label, type VendorRule } from "./vendors";

type Db = Awaited<ReturnType<typeof getDb>>;

async function ruleMap(db: Db): Promise<Map<string, VendorRule>> {
  const rows = await db.select().from(vendorRules);
  return new Map(rows.map((r) => [r.match, r]));
}

/**
 * Works out vendor and category for every row and saves what changed.
 * Rows where you picked a category yourself keep it. Cheap enough to run
 * on each Activity visit, so imports and new rules show up right away.
 */
export async function refreshVendors(db: Db): Promise<number> {
  const [rows, rules] = await Promise.all([
    db
      .select({
        id: transactions.id,
        description: transactions.description,
        type: transactions.type,
        amountCents: transactions.amountCents,
        vendorKey: transactions.vendorKey,
        vendor: transactions.vendor,
        category: transactions.category,
        categoryByUser: transactions.categoryByUser,
      })
      .from(transactions),
    ruleMap(db),
  ]);
  const changed = rows.flatMap((r) => {
    const l = label(r, rules);
    const category = r.categoryByUser ? r.category : l.category;
    return l.vendorKey !== r.vendorKey || l.vendor !== r.vendor || category !== r.category
      ? [{ id: r.id, vendorKey: l.vendorKey, vendor: l.vendor, category }]
      : [];
  });
  if (changed.length) {
    await db.transaction(async (tx) => {
      for (const { id, ...set } of changed) await tx.update(transactions).set(set).where(eq(transactions.id, id));
    });
  }
  return changed.length;
}

/**
 * Saves your choice from the details sheet. With everyFromVendor, it
 * becomes the vendor's rule, so past and future rows follow; otherwise
 * only this row changes. A blank category hands it back to BudgIT.
 */
export async function saveVendorChoice(
  db: Db,
  id: number,
  choice: { vendor: string; category: string | null; everyFromVendor: boolean },
) {
  const [row] = await db.select({ vendorKey: transactions.vendorKey }).from(transactions).where(eq(transactions.id, id));
  if (!row?.vendorKey) return;
  const match = row.vendorKey.toLowerCase();
  // Keeping the automatic name stores no rename.
  const vendor = choice.vendor && choice.vendor !== row.vendorKey ? choice.vendor : null;
  const [rule] = await db.select().from(vendorRules).where(eq(vendorRules.match, match));
  const next = {
    vendor,
    category: choice.everyFromVendor ? choice.category : (rule?.category ?? null),
  };
  if (next.vendor === null && next.category === null) {
    if (rule) await db.delete(vendorRules).where(eq(vendorRules.id, rule.id));
  } else if (rule) {
    await db.update(vendorRules).set(next).where(eq(vendorRules.id, rule.id));
  } else {
    await db.insert(vendorRules).values({ match, ...next });
  }
  await db
    .update(transactions)
    .set(
      choice.everyFromVendor || choice.category === null
        ? { categoryByUser: false }
        : { category: choice.category, categoryByUser: true },
    )
    .where(eq(transactions.id, id));
  if (choice.everyFromVendor) {
    // A vendor-wide choice replaces one-off picks on that vendor's other rows too.
    await db.update(transactions).set({ categoryByUser: false }).where(eq(transactions.vendorKey, row.vendorKey));
  }
  await refreshVendors(db);
}
