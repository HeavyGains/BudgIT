import "server-only";
import { min } from "drizzle-orm";
import type { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { dataEnd } from "./bills-db";
import { spends, TRANSFERS } from "./budgets-db";
import { monthPace, movers, type Mover, type MonthPace } from "./trends";

type Db = Awaited<ReturnType<typeof getDb>>;

export type BudgetTrends = { asOf: string; pace: MonthPace; movers: Mover[] };

/**
 * This month against your usual, for the Budget page. The month total
 * counts bills; movers leave bills out (Home's bill watch covers them).
 * Transfers out are never spending.
 */
export async function loadTrends(db: Db): Promise<BudgetTrends | null> {
  const asOf = await dataEnd(db);
  if (!asOf) return null;
  const [[first], list] = await Promise.all([db.select({ d: min(transactions.postedOn) }).from(transactions), spends(db, asOf, 130)]);
  if (!first?.d) return null;
  const spending = list.filter((s) => s.category !== TRANSFERS);
  return { asOf, pace: monthPace(spending, asOf, first.d), movers: movers(spending.filter((s) => !s.bill), asOf, first.d) };
}
