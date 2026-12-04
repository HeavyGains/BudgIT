import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { categoryLists, categoryTotals, type CategoryTotal } from "@/lib/categories-db";
import { categoryHref } from "@/lib/activity-filter";
import { formatCents } from "@/lib/money";
import { refreshTransfers } from "@/lib/transfers-db";
import { refreshVendors } from "@/lib/vendors-db";

export const metadata: Metadata = { title: "Budget" };
export const dynamic = "force-dynamic";

export default async function BudgetPage() {
  const db = await getDb();
  await refreshTransfers(db);
  await refreshVendors(db);
  const [cats, totals] = await Promise.all([categoryLists(db), categoryTotals(db)]);
  const none: CategoryTotal = { count: 0, cents: 0 };
  const uncat = totals.get(null) ?? none;
  const groups: [string, string[]][] = [
    ["Spending", cats.spending],
    ["Income", cats.income],
  ];

  return (
    <Screen title="Budget" intro="Spending by category against what you meant to spend.">
      {groups.map(([title, names]) => (
        <section key={title} className="card">
          <h2>{title}</h2>
          {title === "Spending" && <p className="muted cat-hint">Tap a category to check its transactions and fix any that landed in the wrong place.</p>}
          <ul className="cat-totals">
            {names.map((name) => {
              const t = totals.get(name) ?? none;
              return (
                <li key={name}>
                  <Link href={categoryHref(name)}>
                    <span>{name}</span>
                    <small className="muted">{t.count} {t.count === 1 ? "transaction" : "transactions"}</small>
                    <span className={`amount ${t.cents < 0 ? "amount--out" : t.cents > 0 ? "amount--in" : "muted"}`}>{formatCents(t.cents)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {uncat.count > 0 && (
        <section className="card">
          <ul className="cat-totals">
            <li>
              <Link href={categoryHref(null)}>
                <span className="tx-uncat">Uncategorized</span>
                <small className="muted">{uncat.count} {uncat.count === 1 ? "transaction" : "transactions"}</small>
                <span className="amount muted">{formatCents(uncat.cents)}</span>
              </Link>
            </li>
          </ul>
        </section>
      )}
      <EmptyState
        title="No budget yet"
        body="Budget versus actual and monthly insights follow."
        pr="PR 17"
      />
    </Screen>
  );
}
