import "server-only";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { settings, transactions } from "@/db/schema";
import { addDays } from "./recurrence";
import { spends, TRANSFERS } from "./budgets-db";
import { listCategories } from "./categories-db";
import { nwsMonth, parseTargets, TARGETS_KEY, type Bucket, type NwsMonth, type Targets } from "./nws";
import { monthStart } from "./usual";

type Db = Awaited<ReturnType<typeof getDb>>;

export type NwsView = {
  /** Last whole month, then this month so far. */
  months: NwsMonth[];
  targets: Targets;
  /** Spending categories not sorted into a bucket yet that had spending in these months. */
  unsorted: string[];
};

/** Needs / Wants / Savings for last month and this month so far, from take-home pay (income categories) and spending. */
export async function loadNws(db: Db, asOf: string): Promise<NwsView> {
  const last = monthStart(asOf, 1);
  const thisMonth = monthStart(asOf);
  const [cats, list, [saved]] = await Promise.all([listCategories(db), spends(db, asOf, 70), db.select().from(settings).where(eq(settings.key, TARGETS_KEY))]);
  const bucket = new Map(cats.map((c) => [c.name, c.bucket as Bucket | null]));
  const income = cats.filter((c) => c.kind === "income").map((c) => c.name);
  const spending = list.filter((s) => s.category !== TRANSFERS);
  const pay = income.length
    ? await db
        .select({ date: transactions.postedOn, cents: transactions.amountCents })
        .from(transactions)
        .where(
          and(
            sql`${transactions.amountCents} > 0`,
            gte(transactions.postedOn, last),
            lte(transactions.postedOn, asOf),
            inArray(transactions.category, income),
            sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`,
          ),
        )
    : [];
  const payIn = (from: string, to: string) => pay.filter((p) => p.date >= from && p.date <= to).reduce((t, p) => t + p.cents, 0);
  const lastEnd = addDays(thisMonth, -1);
  const of = (c: string | null) => (c === null ? null : (bucket.get(c) ?? null));
  const months = [nwsMonth(spending, payIn(last, lastEnd), of, last, lastEnd), nwsMonth(spending, payIn(thisMonth, asOf), of, thisMonth, asOf)];
  const unsorted = [...new Set(spending.filter((s) => s.date >= last && s.category !== null && of(s.category) === null).map((s) => s.category!))].sort();
  return { months, targets: parseTargets(saved?.value), unsorted };
}

export async function saveTargets(db: Db, t: Targets) {
  const value = JSON.stringify(t);
  await db.insert(settings).values({ key: TARGETS_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}
