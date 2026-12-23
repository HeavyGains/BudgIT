import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, budgets, categories, categoryGroups, expected, forecastLines, paystubs, questions, splitRules, transactionSplits, transactions, unforeseen, vendorRules, type Category, type CategoryGroup } from "@/db/schema";
import { cleanCategoryName, layoutProblem, swapChoice, type CategoryKind, type CategoryLayout, type CategoryLists } from "./categories";
import { renameLines } from "./paystubs";
import { renameRulePart } from "./splits";
import { refreshVendors } from "./vendors-db";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Points every vendor split rule's and pay stub's from part at to (null = Uncategorized). */
async function renameInSplitRules(tx: Pick<Db, "select" | "update">, from: string, to: string | null) {
  for (const r of await tx.select().from(splitRules)) {
    const parts = renameRulePart(r.parts, from, to);
    if (parts !== r.parts) await tx.update(splitRules).set({ parts }).where(eq(splitRules.id, r.id));
  }
  // Pay stubs too: their deduction lines and the category gross pay counts in.
  for (const p of await tx.select().from(paystubs)) {
    const lines = renameLines(p.lines, from, to);
    const incomeCategory = p.incomeCategory === from ? to : p.incomeCategory;
    if (lines !== p.lines || incomeCategory !== p.incomeCategory) await tx.update(paystubs).set({ lines, incomeCategory }).where(eq(paystubs.id, p.id));
  }
}

/** Every category, spending first, then by group and list order. */
export async function listCategories(db: Db): Promise<Category[]> {
  const groupOrder = sql`(select ${categoryGroups.sortOrder} from ${categoryGroups} where ${categoryGroups.id} = ${categories.groupId})`;
  return db
    .select()
    .from(categories)
    .orderBy(
      sql`case ${categories.kind} when 'spending' then 0 else 1 end`,
      sql`coalesce(${groupOrder}, 1000000)`,
      asc(categories.sortOrder),
      asc(categories.id),
    );
}

/** Every category group, in list order. */
export async function listGroups(db: Db): Promise<CategoryGroup[]> {
  return db.select().from(categoryGroups).orderBy(asc(categoryGroups.sortOrder), asc(categoryGroups.id));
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

async function nextSortInGroup(db: Pick<Db, "select">, groupId: number): Promise<number> {
  const [last] = await db
    .select({ n: sql<number>`coalesce(max(${categories.sortOrder}), 0)` })
    .from(categories)
    .where(eq(categories.groupId, groupId));
  return Number(last?.n ?? 0) + 1;
}

/** Adds a category at the end of a group. Returns a problem to show, or null. */
export async function addCategory(db: Db, raw: string, groupId: number): Promise<string | null> {
  const name = cleanCategoryName(raw);
  if (!name) return "Type a name for the new category.";
  if (await nameTaken(db, name)) return `There is already a category named ${name}.`;
  const [group] = await db.select().from(categoryGroups).where(eq(categoryGroups.id, groupId));
  if (!group) return "Pick a group for the new category.";
  await db.insert(categories).values({ name, kind: group.kind, groupId, sortOrder: await nextSortInGroup(db, groupId) });
  return null;
}

/** Moves a category to the end of another group; it takes that group's kind. */
export async function moveCategoryToGroup(db: Db, id: number, groupId: number): Promise<string | null> {
  const [cat] = await db.select().from(categories).where(eq(categories.id, id));
  if (!cat) return "That category is gone. Reload and try again.";
  const [group] = await db.select().from(categoryGroups).where(eq(categoryGroups.id, groupId));
  if (!group) return "That group is gone. Reload and try again.";
  if (cat.groupId === groupId) return null;
  await db
    .update(categories)
    .set({ groupId, kind: group.kind, sortOrder: await nextSortInGroup(db, groupId) })
    .where(eq(categories.id, id));
  return null;
}

async function groupNameTaken(db: Db, name: string, exceptId = 0): Promise<boolean> {
  const [row] = await db
    .select({ id: categoryGroups.id })
    .from(categoryGroups)
    .where(and(sql`lower(${categoryGroups.name}) = lower(${name})`, sql`${categoryGroups.id} <> ${exceptId}`));
  return !!row;
}

/** Adds an empty group at the end of the list. Returns a problem to show, or null. */
export async function addGroup(db: Db, raw: string, kind: CategoryKind): Promise<string | null> {
  const name = cleanCategoryName(raw);
  if (!name) return "Type a name for the new group.";
  if (await groupNameTaken(db, name)) return `There is already a group named ${name}.`;
  const [last] = await db.select({ n: sql<number>`coalesce(max(${categoryGroups.sortOrder}), 0)` }).from(categoryGroups);
  await db.insert(categoryGroups).values({ name, kind, sortOrder: Number(last?.n ?? 0) + 1 });
  return null;
}

/** Renames a group. Returns a problem to show, or null. */
export async function renameGroup(db: Db, id: number, raw: string): Promise<string | null> {
  const name = cleanCategoryName(raw);
  if (!name) return "A group needs a name.";
  const [group] = await db.select().from(categoryGroups).where(eq(categoryGroups.id, id));
  if (!group) return "That group is gone. Reload and try again.";
  if (group.name === name) return null;
  if (await groupNameTaken(db, name, id)) return `There is already a group named ${name}.`;
  await db.update(categoryGroups).set({ name }).where(eq(categoryGroups.id, id));
  return null;
}

/**
 * Removes a group. Its categories move to the end of moveTo, which must be
 * a group of the same kind; an empty group needs no moveTo.
 */
export async function removeGroup(db: Db, id: number, moveToId: number | null): Promise<string | null> {
  const [group] = await db.select().from(categoryGroups).where(eq(categoryGroups.id, id));
  if (!group) return "That group is gone. Reload and try again.";
  const inside = await db.select().from(categories).where(eq(categories.groupId, id)).orderBy(asc(categories.sortOrder), asc(categories.id));
  let target: CategoryGroup | undefined;
  if (inside.length) {
    if (moveToId) [target] = await db.select().from(categoryGroups).where(eq(categoryGroups.id, moveToId));
    if (!target || target.id === id || target.kind !== group.kind) return `Pick another ${group.kind} group to move ${group.name}'s categories to.`;
  }
  await db.transaction(async (tx) => {
    if (target) {
      let sort = await nextSortInGroup(tx, target.id);
      for (const c of inside) await tx.update(categories).set({ groupId: target.id, sortOrder: sort++ }).where(eq(categories.id, c.id));
    }
    await tx.delete(categoryGroups).where(eq(categoryGroups.id, id));
  });
  return null;
}

/**
 * Saves the order of groups and of the categories inside each (from
 * dragging). A category moved into a group takes that group's kind.
 */
export async function saveLayout(db: Db, layout: CategoryLayout): Promise<string | null> {
  const [groups, cats] = await Promise.all([db.select().from(categoryGroups), db.select().from(categories)]);
  const problem = layoutProblem(layout, groups.map((g) => g.id), cats.map((c) => c.id));
  if (problem) return problem;
  const kindOf = new Map(groups.map((g) => [g.id, g.kind]));
  const before = new Map(cats.map((c) => [c.id, c]));
  await db.transaction(async (tx) => {
    for (const [gi, g] of layout.entries()) {
      if (groups.find((x) => x.id === g.id)?.sortOrder !== gi + 1) await tx.update(categoryGroups).set({ sortOrder: gi + 1 }).where(eq(categoryGroups.id, g.id));
      for (const [ci, id] of g.categoryIds.entries()) {
        const c = before.get(id)!;
        const kind = kindOf.get(g.id)!;
        if (c.groupId !== g.id || c.sortOrder !== ci + 1 || c.kind !== kind) {
          await tx.update(categories).set({ groupId: g.id, sortOrder: ci + 1, kind }).where(eq(categories.id, id));
        }
      }
    }
  });
  return null;
}

/** Saved forecasts and "unforeseen" tags follow a category to its new name (null = Uncategorized). */
async function moveForecastHistory(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], from: string, to: string | null) {
  await tx.update(forecastLines).set({ category: to }).where(eq(forecastLines.category, from));
  const tagged = await tx.delete(unforeseen).where(eq(unforeseen.category, from)).returning({ month: unforeseen.month });
  if (tagged.length) await tx.insert(unforeseen).values(tagged.map((t) => ({ month: t.month, category: to ?? "" }))).onConflictDoNothing();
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
    await tx.update(budgets).set({ category: name }).where(eq(budgets.category, from));
    await tx.update(expected).set({ category: name }).where(eq(expected.category, from));
    await moveForecastHistory(tx, from, name);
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
    await tx.delete(budgets).where(eq(budgets.category, from));
    await tx.update(expected).set({ category: to }).where(eq(expected.category, from));
    await moveForecastHistory(tx, from, to);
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
