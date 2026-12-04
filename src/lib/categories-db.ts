import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, categories, questions, splitRules, transactionSplits, transactions, vendorRules, type Category } from "@/db/schema";
import { cleanCategoryName, swapChoice, type CategoryKind, type CategoryLists } from "./categories";
import { renameRulePart } from "./splits";
import { refreshVendors } from "./vendors-db";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Points every vendor split rule's from part at to (null = Uncategorized). */
async function renameInSplitRules(tx: Pick<Db, "select" | "update">, from: string, to: string | null) {
  for (const r of await tx.select().from(splitRules)) {
    const parts = renameRulePart(r.parts, from, to);
    if (parts !== r.parts) await tx.update(splitRules).set({ parts }).where(eq(splitRules.id, r.id));
  }
}

/** Every category, spending first, in list order. */
export async function listCategories(db: Db): Promise<Category[]> {
  return db
    .select()
    .from(categories)
    .orderBy(sql`case ${categories.kind} when 'spending' then 0 else 1 end`, asc(categories.sortOrder), asc(categories.id));
}

/** Category names by kind, for pickers and the AI. */
export async function categoryLists(db: Db): Promise<CategoryLists> {
  const rows = await listCategories(db);
  const spending = rows.filter((c) => c.kind === "spending").map((c) => c.name);
  const income = rows.filter((c) => c.kind === "income").map((c) => c.name);
  return { spending, income, all: [...spending, ...income] };
}

/** True when the name is one of your categories. */
export async function isCategory(db: Db, name: string): Promise<boolean> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.name, name));
  return !!row;
}

async function nameTaken(db: Db, name: string, exceptId = 0): Promise<boolean> {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(sql`lower(${categories.name}) = lower(${name})`, sql`${categories.id} <> ${exceptId}`));
  return !!row;
}

/** Adds a category at the end of its list. Returns a problem to show, or null. */
export async function addCategory(db: Db, raw: string, kind: CategoryKind): Promise<string | null> {
  const name = cleanCategoryName(raw);
  if (!name) return "Type a name for the new category.";
  if (await nameTaken(db, name)) return `There is already a category named ${name}.`;
  const [last] = await db
    .select({ n: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
    .from(categories)
    .where(eq(categories.kind, kind));
  await db.insert(categories).values({ name, kind, sortOrder: Number(last?.n ?? 0) + 1 });
  return null;
}

/**
 * Renames a category everywhere: transactions, split pieces, vendor rules and
 * questions all move to the new name. Returns a problem to show, or null.
 */
export async function renameCategory(db: Db, id: number, raw: string): Promise<string | null> {
  const name = cleanCategoryName(raw);
  if (!name) return "A category needs a name.";
  const [cat] = await db.select().from(categories).where(eq(categories.id, id));
  if (!cat) return "That category is gone. Reload and try again.";
  if (cat.name === name) return null;
  if (await nameTaken(db, name, id)) return `There is already a category named ${name}. To merge them, remove this one and move its transactions there.`;
  const from = cat.name;
  const asked = await db.select().from(questions);
  await db.transaction(async (tx) => {
    await tx.update(categories).set({ name }).where(eq(categories.id, id));
    await tx.update(transactions).set({ category: name }).where(eq(transactions.category, from));
    await tx.update(transactionSplits).set({ category: name }).where(eq(transactionSplits.category, from));
    await renameInSplitRules(tx, from, name);
    await tx.update(vendorRules).set({ category: name }).where(eq(vendorRules.category, from));
    for (const q of asked) {
      const suggestion = q.suggestion === from ? name : q.suggestion;
      const set = {
        suggestion,
        answer: q.answer === from ? name : q.answer,
        choices: swapChoice(q.choices, from, name, suggestion),
      };
      if (set.suggestion !== q.suggestion || set.answer !== q.answer || set.choices !== q.choices) {
        await tx.update(questions).set(set).where(eq(questions.id, q.id));
      }
    }
  });
  await refreshVendors(db);
  return null;
}

/**
 * Removes a category. With moveTo, everything in it (your picks, vendor
 * rules and BudgIT's guesses) moves to that category. Without, those
 * transactions become Uncategorized. Returns a problem to show, or null.
 */
export async function removeCategory(db: Db, id: number, moveToId: number | null): Promise<string | null> {
  const [cat] = await db.select().from(categories).where(eq(categories.id, id));
  if (!cat) return "That category is gone. Reload and try again.";
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(categories);
  if (Number(count?.n ?? 0) <= 1) return "Keep at least one category.";
  let to: string | null = null;
  if (moveToId) {
    const [target] = await db.select().from(categories).where(eq(categories.id, moveToId));
    if (!target || target.id === id) return "Pick a different category to move them to.";
    to = target.name;
  }
  const from = cat.name;
  const open = await db.select().from(questions).where(eq(questions.status, "open"));
  await db.transaction(async (tx) => {
    if (to) {
      // BudgIT's guesses for this category become vendor rules, so those vendors keep landing in the new one.
      const guessed = await tx
        .selectDistinct({ vendorKey: transactions.vendorKey })
        .from(transactions)
        .where(and(eq(transactions.category, from), eq(transactions.categoryByUser, false)));
      for (const { vendorKey } of guessed) {
        if (!vendorKey) continue;
        const match = vendorKey.toLowerCase();
        const [rule] = await tx.select().from(vendorRules).where(eq(vendorRules.match, match));
        if (!rule) await tx.insert(vendorRules).values({ match, vendor: null, category: to });
        else if (rule.category === null || rule.category === from) await tx.update(vendorRules).set({ category: to }).where(eq(vendorRules.id, rule.id));
      }
      await tx.update(vendorRules).set({ category: to }).where(eq(vendorRules.category, from));
      await tx.update(transactions).set({ category: to }).where(eq(transactions.category, from));
      await tx.update(transactionSplits).set({ category: to }).where(eq(transactionSplits.category, from));
    } else {
      await tx.delete(vendorRules).where(and(eq(vendorRules.category, from), isNull(vendorRules.vendor)));
      await tx.update(vendorRules).set({ category: null }).where(eq(vendorRules.category, from));
      await tx.update(transactions).set({ category: null, categoryByUser: false }).where(eq(transactions.category, from));
      // Split pieces keep their amounts and become Uncategorized, so the split still adds up.
      await tx.update(transactionSplits).set({ category: null }).where(eq(transactionSplits.category, from));
    }
    for (const q of open) {
      const suggestion = q.suggestion === from ? to : q.suggestion;
      await tx
        .update(questions)
        .set({ suggestion, confidence: suggestion ? q.confidence : 0, choices: swapChoice(q.choices, from, to, suggestion) })
        .where(eq(questions.id, q.id));
    }
    await renameInSplitRules(tx, from, to);
    await tx.delete(categories).where(eq(categories.id, id));
  });
  await refreshVendors(db);
  return null;
}

/**
 * Transactions and net total per category (null key = Uncategorized),
 * leaving out transfers between your own accounts and archived accounts,
 * so it matches what Activity shows for ?cat=…&show=money. A split
 * transaction counts once in each category it has a piece in, with that
 * piece's amount.
 */
export async function categoryTotals(db: Db): Promise<Map<string | null, CategoryTotal>> {
  const category = sql<string | null>`(case when ${transactionSplits.id} is null then ${transactions.category} else ${transactionSplits.category} end)`;
  const rows = await db
    .select({
      category,
      n: sql<number>`count(distinct ${transactions.id})`,
      cents: sql<number>`coalesce(sum(coalesce(${transactionSplits.amountCents}, ${transactions.amountCents})), 0)`,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .leftJoin(transactionSplits, eq(transactionSplits.transactionId, transactions.id))
    .where(and(eq(accounts.archived, false), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`))
    .groupBy(category);
  return new Map(rows.map((r) => [r.category, { count: Number(r.n), cents: Number(r.cents) }]));
}

export type CategoryTotal = { count: number; cents: number };
