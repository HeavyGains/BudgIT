import "server-only";
import { and, eq, gte, min, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { settings, transactions } from "@/db/schema";
import { categoryHref } from "./activity-filter";
import { dataEnd, listBills, recentCharges } from "./bills-db";
import { spends, TRANSFERS } from "./budgets-db";
import { categoryLists } from "./categories-db";
import { billInsights, categoryInsights, payInsights, sortInsights, type BillFacts, type CategoryFacts, type Insight, type PayFacts } from "./insights";
import { listPaystubs } from "./paystubs-db";
import { addDays, type Charge } from "./recurrence";
import { categoryUsual, monthToDate } from "./usual";

type Db = Awaited<ReturnType<typeof getDb>>;

const DISMISSED = "insights_dismissed";

function idList(text: string): number[] {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

async function dismissedKeys(db: Db): Promise<string[]> {
  const [row] = await db.select().from(settings).where(eq(settings.key, DISMISSED));
  try {
    const list = JSON.parse(row?.value ?? "[]");
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** Hides an insight for good. Keeps the latest few hundred keys. */
export async function dismissInsight(db: Db, key: string) {
  const keys = [...(await dismissedKeys(db)).filter((k) => k !== key), key.slice(0, 200)].slice(-300);
  const value = JSON.stringify(keys);
  await db.insert(settings).values({ key: DISMISSED, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

async function billFacts(db: Db): Promise<BillFacts[]> {
  const rows = (await listBills(db)).filter((b) => b.status !== "ignored" && b.active);
  const charges = await recentCharges(db, rows, 8);
  return rows.map((b) => {
    const skips = new Set(idList(b.skipTxIds));
    const list: Charge[] = [...(charges.get(b.id) ?? [])].reverse().filter((c) => !skips.has(c.id));
    return { ...b, charges: list };
  });
}

/** Spending categories with their usual month and this month so far; bills and transfers left out (bills have their own watch). */
async function categoryFacts(db: Db, asOf: string): Promise<CategoryFacts[]> {
  const [[first], list, { spending }] = await Promise.all([db.select({ d: min(transactions.postedOn) }).from(transactions), spends(db, asOf, 130), categoryLists(db)]);
  if (!first?.d) return [];
  const kept = list.filter((s) => !s.bill && s.category !== null && s.category !== TRANSFERS && spending.includes(s.category));
  const usual = categoryUsual(kept, asOf, first.d);
  const mtd = monthToDate(kept, asOf);
  return [...usual].flatMap(([category, u]) => (category === null ? [] : [{ category, usual: u, monthToDateCents: mtd.get(category) ?? 0, href: categoryHref(category) }]));
}

/** Recent paychecks: from employers you saved a pay stub for, and any direct deposit. */
async function payFacts(db: Db, asOf: string): Promise<PayFacts[]> {
  const stubs = await listPaystubs(db);
  const byMatch = new Map(stubs.map((s) => [s.match, s]));
  const rows = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, key: transactions.vendorKey, vendor: transactions.vendor, type: transactions.type })
    .from(transactions)
    .where(and(sql`${transactions.amountCents} > 0`, sql`${transactions.vendorKey} is not null`, gte(transactions.postedOn, addDays(asOf, -200)), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`))
    .orderBy(transactions.postedOn, transactions.id);
  const by = new Map<string, { employer: string; deposits: Charge[] }>();
  for (const r of rows) {
    const match = r.key!.toLowerCase();
    if (r.type !== "DIRECT_DEPOSIT" && !byMatch.has(match)) continue;
    const entry = by.get(match) ?? { employer: byMatch.get(match)?.employer ?? r.vendor ?? r.key!, deposits: [] };
    entry.deposits.push({ id: r.id, date: r.date, cents: r.cents });
    by.set(match, entry);
  }
  return [...by].map(([match, e]) => ({ employer: e.employer, deposits: e.deposits.slice(-7), stub: byMatch.get(match) ?? null }));
}

/** Every current insight you haven't dismissed, newest first. */
export async function loadInsights(db: Db): Promise<Insight[]> {
  const asOf = await dataEnd(db);
  if (!asOf) return [];
  const [bills, cats, pay, dismissed] = await Promise.all([billFacts(db), categoryFacts(db, asOf), payFacts(db, asOf), dismissedKeys(db)]);
  const hidden = new Set(dismissed);
  const all = [...billInsights(bills, asOf), ...categoryInsights(cats, asOf), ...payInsights(pay, asOf)];
  return sortInsights(all.filter((i) => !hidden.has(i.key)));
}
