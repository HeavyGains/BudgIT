import "server-only";
import { min } from "drizzle-orm";
import type { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { dataEnd } from "./bills-db";
import { spends, TRANSFERS } from "./budgets-db";
import { listCategories, listGroups } from "./categories-db";
import { monthlyByGroup, monthPace, movers, type MonthBar, type Mover, type MonthPace } from "./trends";
import { monthToDate, usualByDay } from "./usual";

type Db = Awaited<ReturnType<typeof getDb>>;

export type BudgetTrends = {
  asOf: string;
  pace: MonthPace;
  movers: Mover[];
  /** Per category, bills included: spent this month so far, and usual by this day. */
  spent: Map<string | null, number>;
  usualBy: Map<string | null, number>;
  /** Spending by group for the last 6 whole months and this month so far. */
  months: MonthBar[];
};

/**
 * This month against your usual, for the Budget page. The month total
 * counts bills; movers leave bills out (Home's bill watch covers them).
 * Transfers out are never spending.
 */
export async function loadTrends(db: Db): Promise<BudgetTrends | null> {
  const asOf = await dataEnd(db);
  if (!asOf) return null;
  const [[first], list, cats, groups] = await Promise.all([db.select({ d: min(transactions.postedOn) }).from(transactions), spends(db, asOf, 220), listCategories(db), listGroups(db)]);
  if (!first?.d) return null;
  const spending = list.filter((s) => s.category !== TRANSFERS);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const groupOf = new Map(cats.map((c) => [c.name, groupName.get(c.groupId as number) ?? "Other"]));
  return {
    asOf,
    pace: monthPace(spending, asOf, first.d),
    movers: movers(spending.filter((s) => !s.bill), asOf, first.d),
    spent: monthToDate(spending, asOf),
    usualBy: usualByDay(spending, asOf, first.d),
    months: monthlyByGroup(spending, (c) => (c === null ? "Other" : (groupOf.get(c) ?? "Other")), asOf, first.d),
  };
}
