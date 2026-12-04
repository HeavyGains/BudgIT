import "server-only";
import { eq } from "drizzle-orm";
import type { getDb } from "@/db";
import { categories, transactions, vendorRules } from "@/db/schema";
import { applySplitRules } from "./split-rules-db";
import { label, type VendorRule } from "./vendors";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Starting category name to the name you use now, for BudgIT’s keyword guesses. */
export async function guessNames(db: Db): Promise<Map<string, string>> {
  const rows = await db.select({ builtin: categories.builtin, name: categories.name }).from(categories);
  return new Map(rows.flatMap((r) => (r.builtin ? [[r.builtin, r.name] as [string, string]] : [])));
}

async function ruleMap(db: Db): Promise<Map<string, VendorRule>> {
  const rows = await db.select().from(vendorRules);
  return new Map(rows.map((r) => [r.match, r]));
}

/**
 * Works out vendor and category for every row and saves what changed.
 * Rows where you picked a category yourself keep it. Cheap enough to run
 * on each Activity visit, so imports and new rules show up right away.
 * Vendor split rules are applied after, since they go by vendor.
 */
export async function refreshVendors(db: Db): Promise<number> {
  const [rows, rules, names] = await Promise.all([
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
    guessNames(db),
  ]);
  const changed = rows.flatMap((r) => {
    const l = label(r, rules, names);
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
  await applySplitRules(db);
  return changed.length;
}

/**
 * Saves a vendor-wide choice: a new name, a category, or both, for every
 * row from that vendor, past and future. Null for both removes the rule.
 * With clearPicks, it also replaces one-off picks on that vendor's rows.
 */
export async function setVendorRule(
  db: Db,
  vendorKey: string,
  next: { vendor: string | null; category: string | null },
  clearPicks = false,
) {
  const match = vendorKey.toLowerCase();
  const vendor = next.vendor && next.vendor !== vendorKey ? next.vendor : null;
  const [rule] = await db.select().from(vendorRules).where(eq(vendorRules.match, match));
  if (vendor === null && next.category === null) {
    if (rule) await db.delete(vendorRules).where(eq(vendorRules.id, rule.id));
  } else if (rule) {
    await db.update(vendorRules).set({ vendor, category: next.category }).where(eq(vendorRules.id, rule.id));
  } else {
    await db.insert(vendorRules).values({ match, vendor, category: next.category });
  }
  if (clearPicks) {
    await db.update(transactions).set({ categoryByUser: false }).where(eq(transactions.vendorKey, vendorKey));
  }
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
  const [rule] = await db.select().from(vendorRules).where(eq(vendorRules.match, row.vendorKey.toLowerCase()));
  await setVendorRule(db, row.vendorKey, {
    // Keeping the automatic name stores no rename.
    vendor: choice.vendor || null,
    category: choice.everyFromVendor ? choice.category : (rule?.category ?? null),
  }, choice.everyFromVendor);
  await db
    .update(transactions)
    .set(
      choice.everyFromVendor || choice.category === null
        ? { categoryByUser: false }
        : { category: choice.category, categoryByUser: true },
    )
    .where(eq(transactions.id, id));
  await refreshVendors(db);
}
