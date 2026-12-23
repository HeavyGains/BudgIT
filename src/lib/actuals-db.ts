import "server-only";
import { and, eq, gte, inArray, min, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, forecastLines, forecastMonths, transactions, unforeseen, type ForecastLineRow } from "@/db/schema";
import { compareMonth, datesInMonth, rebuilt, SAVE_BY_DAY, type MonthActuals } from "./actuals";
import { billView, isTracked } from "./bills";
import { dataEnd, listBills } from "./bills-db";
import { budgetLabel, listBudgets, spends, TRANSFERS } from "./budgets-db";
import { categoryLists } from "./categories-db";
import { nextDate } from "./expected";
import { listExpected } from "./expected-db";
import { paychecks } from "./forecast-db";
import { categoryUsual, monthOf, monthStart } from "./usual";

type Db = Awaited<ReturnType<typeof getDb>>;
type Line = Omit<ForecastLineRow, "id" | "month">;

/** Whole months shown besides the current one. */
const MONTHS_BACK = 3;

/** Paychecks and other income (income categories, transfers left out) from a date on. */
async function income(db: Db, from: string) {
  const { income: cats } = await categoryLists(db);
  if (!cats.length) return [];
  return db
    .select({ date: transactions.postedOn, cents: transactions.amountCents, vendor: transactions.vendor, vendorKey: transactions.vendorKey })
    .from(transactions)
    .where(and(sql`${transactions.amountCents} > 0`, gte(transactions.postedOn, from), inArray(transactions.category, cats), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`));
}

/**
 * What the forecast expects this month, all accounts: each bill on its
 * dates, everyday budgets, Plan items and paychecks. Bills and paychecks
 * that already came this month count at their expected amount, so a
 * forecast saved on the 3rd still covers the 1st.
 */
async function monthLines(db: Db, today: string, end: string): Promise<Line[]> {
  const month = monthOf(today);
  const start = monthStart(today);
  const [budgets, billRows, items, came, open] = await Promise.all([listBudgets(db), listBills(db), listExpected(db), income(db, start), db.select().from(accounts).where(eq(accounts.archived, false)).orderBy(accounts.id)]);
  const posted = new Map((await db.select({ id: transactions.id, date: transactions.postedOn }).from(transactions).where(gte(transactions.postedOn, start))).map((t) => [t.id, t.date]));
  const billDates = new Map(
    billRows.filter(isTracked).map((b) => {
      const paid = (JSON.parse(b.txIds) as number[]).flatMap((id) => posted.get(id) ?? []).filter((d) => monthOf(d) === month);
      return [b.id, [...paid, ...datesInMonth(b.userNextDate ?? b.nextDate, billView(b, today).cadence, b.anchorDay, month)]];
    }),
  );
  const lines: Line[] = [];
  for (const b of budgets) {
    const transfer = b.category === TRANSFERS;
    const category = transfer ? null : b.category;
    if (b.pattern !== "off" && b.useCents > 0) lines.push({ kind: transfer ? "transfer" : "everyday", label: budgetLabel(b.category), category, on: null, cents: b.useCents });
    for (const bill of b.bills) for (const on of billDates.get(bill.id) ?? []) lines.push({ kind: "bill", label: bill.vendor, category, on, cents: bill.amountCents });
  }
  for (const item of items) {
    const on = nextDate(item, start);
    if (on && monthOf(on) === month) lines.push({ kind: "planned", label: item.label, category: item.category, on, cents: item.amountCents });
  }
  const checking = open.find((a) => a.kind === "checking");
  if (checking) {
    // Only steady deposits that count as income, so they compare with the income that really came in.
    const paid = new Set((await income(db, "0000")).map((r) => r.vendor ?? r.vendorKey));
    const seen = new Set<string>();
    for (const p of await paychecks(db, checking.id, end)) {
      if (!paid.has(p.label)) continue;
      const already = seen.has(p.label) ? [] : came.filter((r) => (r.vendor ?? r.vendorKey) === p.label && monthOf(r.date) === month).map((r) => r.date);
      seen.add(p.label);
      for (const on of [...already, ...datesInMonth(p.next, p.cadence, p.anchorDay, month)]) lines.push({ kind: "pay", label: p.label, category: null, on, cents: p.cents });
    }
  }
  return lines;
}

/**
 * Saves this month's forecast, once, in its first days. Safe to call on
 * every visit: it does nothing when the month is saved or already well under way.
 */
export async function saveMonthForecast(db: Db, today: string): Promise<boolean> {
  if (Number(today.slice(8)) > SAVE_BY_DAY) return false;
  const month = monthOf(today);
  const saved = await db.select().from(forecastMonths).where(eq(forecastMonths.month, month));
  if (saved.length) return false;
  const end = await dataEnd(db);
  if (!end) return false;
  const lines = await monthLines(db, today, end);
  if (!lines.length) return false;
  // One batch, so two visits at once can't mix: the month is unique, and the
  // second one fails whole. A page never breaks over this; the next visit tries again.
  try {
    await db.batch([db.insert(forecastMonths).values({ month, takenOn: today }), db.insert(forecastLines).values(lines.map((l) => ({ month, ...l })))]);
    return true;
  } catch (error) {
    const [other] = await db.select().from(forecastMonths).where(eq(forecastMonths.month, month));
    if (!other) console.error("Could not save this month's forecast; trying again on the next visit.", error);
    return false;
  }
}

/** This month so far and the last few whole months, each beside its forecast, newest first. */
export async function loadActuals(db: Db): Promise<MonthActuals[]> {
  const asOf = await dataEnd(db);
  if (!asOf) return [];
  const months = Array.from({ length: MONTHS_BACK + 1 }, (_, back) => monthOf(monthStart(asOf, back)));
  // The oldest month shown may need the three before it to work out its forecast.
  const from = monthStart(asOf, MONTHS_BACK + 3);
  const [[first], list, pay, saved, lines, tags] = await Promise.all([
    db.select({ d: min(transactions.postedOn) }).from(transactions),
    spends(db, asOf, 220),
    income(db, from),
    db.select().from(forecastMonths).where(inArray(forecastMonths.month, months)),
    db.select().from(forecastLines).where(inArray(forecastLines.month, months)),
    db.select().from(unforeseen).where(inArray(unforeseen.month, months)),
  ]);
  if (!first?.d) return [];
  const spending = list.filter((s) => s.category !== TRANSFERS);
  const payRows = pay.map((p) => ({ date: p.date, cents: p.cents, category: null }));
  return months.flatMap((month) => {
    const row = saved.find((s) => s.month === month);
    let forecast: Map<string | null, number> | null;
    let payForecastCents: number;
    if (row) {
      const mine = lines.filter((l) => l.month === month);
      forecast = new Map();
      for (const l of mine) if (l.kind !== "pay" && l.kind !== "transfer") forecast.set(l.category, (forecast.get(l.category) ?? 0) + l.cents);
      payForecastCents = mine.filter((l) => l.kind === "pay").reduce((t, l) => t + l.cents, 0);
    } else {
      forecast = rebuilt(spending, month, first.d!);
      payForecastCents = categoryUsual(payRows, `${month}-01`, first.d!).get(null)?.monthlyCents ?? 0;
    }
    if (!forecast) return [];
    const tagged = new Set(tags.filter((t) => t.month === month).map((t) => t.category || null));
    return [compareMonth({ month, savedOn: row?.takenOn ?? null, asOf, forecast, payForecastCents, spends: spending, pay: payRows, unforeseen: tagged })];
  });
}

/** Tags a category's miss in a month as unforeseen, or takes the tag off. */
export async function setUnforeseen(db: Db, month: string, category: string | null, on: boolean) {
  const key = { month, category: category ?? "" };
  if (on) await db.insert(unforeseen).values(key).onConflictDoNothing();
  else await db.delete(unforeseen).where(and(eq(unforeseen.month, key.month), eq(unforeseen.category, key.category)));
}
