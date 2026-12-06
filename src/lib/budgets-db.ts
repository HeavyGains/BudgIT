import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, budgets, transactions, type BudgetRow } from "@/db/schema";
import { billView, isTracked, localToday } from "./bills";
import { cadenceInfo } from "./recurrence";
import { dataEnd, listBills } from "./bills-db";
import { BUDGET_DAYS, suggest, type Spend, type Suggestion } from "./budgets";
import { categoryLists } from "./categories-db";
import { addDays } from "./recurrence";
import { splitsFor } from "./splits-db";

type Db = Awaited<ReturnType<typeof getDb>>;

export type Pattern = BudgetRow["pattern"];

/**
 * The budget row for money moved out of checking to cash, savings or
 * crypto. Not spending, but checking still drops, so the forecast counts it.
 * Card payments and pass-throughs are left out.
 */
export const TRANSFERS = "__transfers";
export const TRANSFERS_LABEL = "Cash and transfers out";

/** A tracked bill's part in a category: all of it, or its split share. */
export type BillPart = { id: number; vendor: string; cadence: string; amountCents: number; monthlyCents: number; due: string };

export type Budget = Suggestion & {
  /** Bills in this category, forecast from Bills, and what they come to a month. */
  bills: BillPart[];
  billMonthlyCents: number;
  /** Your amount when you set one, else BudgIT's suggestion. */
  useCents: number;
  pattern: Pattern;
  day: number | null;
  yours: boolean;
  exclude: Set<number>;
};

function idList(text: string): number[] {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

/** Spending pieces from the last `days` days: split rows by their pieces, bills marked. */
export async function spends(db: Db, end: string, days = BUDGET_DAYS): Promise<Spend[]> {
  const [accts, bills, { spending }] = await Promise.all([db.select().from(accounts), listBills(db), categoryLists(db)]);
  const kind = new Map(accts.map((a) => [a.id, a.kind === "checking" ? "checking" : a.kind === "credit_card" ? "card" : "other"] as const));
  const billTx = new Set(bills.filter(isTracked).flatMap((b) => idList(b.txIds)));
  const rows = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, vendor: transactions.vendor, category: transactions.category, accountId: transactions.accountId })
    .from(transactions)
    .where(and(sql`${transactions.amountCents} < 0`, gte(transactions.postedOn, addDays(end, -days)), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`));
  const moved = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, vendor: transactions.vendor, note: transactions.flowNote, accountId: transactions.accountId })
    .from(transactions)
    .where(
      and(
        sql`${transactions.amountCents} < 0`,
        gte(transactions.postedOn, addDays(end, -days)),
        eq(transactions.flow, "transfer"),
        sql`coalesce(${transactions.flowNote}, '') <> 'Card payment' and coalesce(${transactions.flowNote}, '') not like 'Pass-through%'`,
      ),
    );
  const transfers: Spend[] = moved
    .filter((r) => kind.get(r.accountId) === "checking")
    .map((r) => ({ txId: r.id, date: r.date, vendor: r.note ? `${r.vendor ?? ""} (${r.note})` : (r.vendor ?? ""), category: TRANSFERS, cents: -r.cents, account: "checking", bill: false }));
  const pieces = await splitsFor(db, rows.map((r) => r.id));
  const isSpending = new Set(spending);
  return transfers.concat(rows.flatMap((r) => {
    const split = pieces.has(r.id);
    const parts = pieces.get(r.id)?.filter((p) => p.amountCents < 0).map((p) => ({ category: p.category, cents: -p.amountCents })) ?? [{ category: r.category, cents: -r.cents }];
    return parts
      .filter((p) => p.category === null || isSpending.has(p.category))
      .map((p) => ({ txId: r.id, date: r.date, vendor: r.vendor ?? "", category: p.category, cents: p.cents, account: kind.get(r.accountId) ?? "other", bill: billTx.has(r.id), split }));
  }));
}

/** Every spending category's budget: your settings over BudgIT's suggestion, biggest first. */
export async function listBudgets(db: Db): Promise<Budget[]> {
  const end = await dataEnd(db);
  if (!end) return [];
  const saved = new Map((await db.select().from(budgets)).map((b) => [b.category, b]));
  const exclude = new Map<string | null, Set<number>>([...saved].map(([c, b]) => [c, new Set(idList(b.excludeTxIds))]));
  exclude.set(null, exclude.get("") ?? new Set());
  const { spending } = await categoryLists(db);
  const found = new Map(suggest(await spends(db, end), end, exclude).map((s) => [s.category, s]));
  const billParts = await billsByCategory(db, localToday());
  for (const cat of billParts.keys()) if (!found.has(cat)) found.set(cat, { category: cat, monthlyCents: 0, checkingShare: 1, spends: [] });
  // Categories you set a budget for show up even without recent spending.
  for (const c of saved.keys()) {
    const cat = c === "" ? null : c;
    if (!found.has(cat) && (cat === null || cat === TRANSFERS || spending.includes(cat))) found.set(cat, { category: cat, monthlyCents: 0, checkingShare: 1, spends: [] });
  }
  return [...found.values()]
    .map((s) => {
      const row = saved.get(s.category ?? "");
      const bills = billParts.get(s.category) ?? [];
      return {
        ...s,
        bills,
        billMonthlyCents: bills.reduce((t, b) => t + b.monthlyCents, 0),
        useCents: row?.monthlyCents ?? s.monthlyCents,
        pattern: row?.pattern ?? "daily",
        day: row?.day ?? null,
        yours: row?.monthlyCents != null,
        exclude: exclude.get(s.category) ?? new Set<number>(),
      };
    })
    .sort((a, b) => b.useCents + b.billMonthlyCents - (a.useCents + a.billMonthlyCents));
}

/** Tracked bills by category; a split bill counts in each of its pieces' categories by share. */
async function billsByCategory(db: Db, today: string): Promise<Map<string | null, BillPart[]>> {
  const bills = (await listBills(db)).filter(isTracked);
  const latest = bills.map((b) => idList(b.txIds).at(-1)).filter((n): n is number => n !== undefined);
  const txs = latest.length ? await db.select({ id: transactions.id, category: transactions.category, cents: transactions.amountCents }).from(transactions).where(inArray(transactions.id, latest)) : [];
  const byId = new Map(txs.map((t) => [t.id, t]));
  const pieces = await splitsFor(db, latest);
  const out = new Map<string | null, BillPart[]>();
  for (const b of bills) {
    const v = billView(b, today);
    const last = idList(b.txIds).at(-1);
    const tx = last === undefined ? undefined : byId.get(last);
    const split = last === undefined ? [] : (pieces.get(last) ?? []);
    const shares = split.length && tx?.cents ? split.map((p) => ({ category: p.category, share: p.amountCents / tx.cents })) : [{ category: tx?.category ?? null, share: 1 }];
    for (const { category, share } of shares) {
      const part = { id: b.id, vendor: b.vendor, cadence: cadenceInfo(v.cadence).label, amountCents: Math.round(v.amountCents * share), monthlyCents: Math.round(v.monthlyCents * share), due: v.due };
      out.set(category, [...(out.get(category) ?? []), part]);
    }
  }
  return out;
}

/** How a budget's category reads on screen. */
export function budgetLabel(category: string | null): string {
  return category === TRANSFERS ? TRANSFERS_LABEL : (category ?? "Uncategorized");
}

/** Saves your amount (null = BudgIT's) and pattern for a category ("" = Uncategorized). */
export async function saveBudget(db: Db, category: string, monthlyCents: number | null, pattern: Pattern, day: number | null) {
  await db
    .insert(budgets)
    .values({ category, monthlyCents, pattern, day })
    .onConflictDoUpdate({ target: budgets.category, set: { monthlyCents, pattern, day } });
}

/** Leaves a transaction out of a category's suggestion, or puts it back. */
export async function toggleExclude(db: Db, category: string, txId: number) {
  const [row] = await db.select().from(budgets).where(eq(budgets.category, category));
  const list = new Set(row ? idList(row.excludeTxIds) : []);
  if (list.has(txId)) list.delete(txId);
  else list.add(txId);
  const excludeTxIds = JSON.stringify([...list]);
  await db.insert(budgets).values({ category, excludeTxIds }).onConflictDoUpdate({ target: budgets.category, set: { excludeTxIds } });
}

/** Your note on how to forecast a category; blank clears it. */
export async function saveBudgetNote(db: Db, category: string, text: string) {
  const note = text.trim().slice(0, 1000) || null;
  await db.insert(budgets).values({ category, note }).onConflictDoUpdate({ target: budgets.category, set: { note } });
}

/** Every category note, by budget key ("" = Uncategorized). */
export async function budgetNotes(db: Db): Promise<Map<string, string>> {
  const rows = await db.select({ category: budgets.category, note: budgets.note }).from(budgets);
  return new Map(rows.filter((r) => r.note).map((r) => [r.category, r.note!]));
}
