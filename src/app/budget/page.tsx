import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { localToday, shortDate } from "@/lib/bills";
import { refreshBills } from "@/lib/bills-db";
import { BUDGET_DAYS } from "@/lib/budgets";
import { budgetLabel, listBudgets, TRANSFERS, type Budget } from "@/lib/budgets-db";
import { listCategories, listGroups } from "@/lib/categories-db";
import { formatCents } from "@/lib/money";
import { refreshVendors } from "@/lib/vendors-db";
import { flipExclude, setBudget } from "./actions";

export const metadata: Metadata = { title: "Budget" };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function patternText(b: Budget): string {
  if (!b.yours && b.spends.length > 0 && b.spends.every((s) => s.bill)) return "Only bills, forecast from Bills";
  if (b.pattern === "off") return "Not forecast";
  if (b.pattern === "weekly") return `Every ${WEEKDAYS[b.day ?? 0]}`;
  if (b.pattern === "monthly") return `Monthly on day ${b.day ?? 1}`;
  return "Spread over each day";
}

export default async function BudgetPage() {
  const db = await getDb();
  await refreshVendors(db);
  await refreshBills(db);
  const today = localToday();
  const [list, groupRows, cats] = await Promise.all([listBudgets(db), listGroups(db), listCategories(db)]);
  // Budgets sit under their category's major group; transfers and Uncategorized go last.
  const groupOf = new Map(cats.map((c) => [c.name, c.groupId]));
  const groups = [...groupRows.map((g) => ({ key: String(g.id), name: g.name, id: g.id as number | null })), { key: "other", name: "Other", id: null }]
    .map((g) => {
      const items = list.filter((b) => (b.category === null || b.category === TRANSFERS || !groupRows.some((r) => r.id === groupOf.get(b.category!)) ? null : groupOf.get(b.category!)) === g.id);
      return { ...g, items, total: items.filter((b) => b.pattern !== "off").reduce((t, b) => t + b.useCents, 0) };
    })
    .filter((g) => g.items.length);
  const forecast = list.filter((b) => b.pattern !== "off").reduce((t, b) => t + b.useCents, 0);

  return (
    <Screen title="Budget" intro="What each category costs a month, not counting its bills, which are forecast on their own. Home's forecast takes these out of checking.">
      <section className="card setting">
        <div>
          <h2>
            <span className="budget-amount">{formatCents(forecast)}</span> a month in budgets
          </h2>
          <p className="muted">
            Suggestions are your average over the last {BUDGET_DAYS} days. Open a category to set your own amount, pick when it comes out, or leave
            one-off charges out of the suggestion.
          </p>
        </div>
        <Link className="button" href="/settings/categories">
          Categories
        </Link>
      </section>

      {!list.length && (
        <section className="card empty">
          <h2>No spending yet</h2>
          <p>
            <Link href="/import">Import a CSV</Link> and budgets are suggested from your spending.
          </p>
        </section>
      )}

      <div className="budget-groups">
        {groups.map((g) => (
          <details key={g.key} className="card budget-group">
            <summary className="budget-group-head">
              <span>{g.name}</span>
              <span className="muted">{g.items.length}</span>
              <span className="amount budget-amount">{formatCents(g.total)}</span>
            </summary>
            <ul className="budget-list">
        {g.items.map((b) => {
          const key = b.category ?? "";
          const counted = b.spends.filter((s) => !s.bill);
          return (
            <li key={key} className="budget-item">
              <details>
                <summary className="budget-row">
                  <span className="budget-name">{budgetLabel(b.category)}</span>
                  <span className="muted">{[b.pattern === "daily" && !b.spends.every((x) => x.bill) ? "" : patternText(b), b.yours ? "yours" : ""].filter(Boolean).join(" · ")}</span>
                  <span className="amount budget-amount">{formatCents(b.useCents)}</span>
                </summary>

                <form action={setBudget} className="form budget-form">
                  <input type="hidden" name="category" value={key} />
                  <label>
                    A month
                    <input name="amount" inputMode="decimal" defaultValue={b.yours ? (b.useCents / 100).toFixed(2) : ""} placeholder={(b.monthlyCents / 100).toFixed(2)} />
                  </label>
                  <label>
                    Comes out
                    <select name="pattern" defaultValue={b.pattern === "weekly" ? `weekly:${b.day ?? 0}` : b.pattern}>
                      <option value="daily">Spread over each day</option>
                      {WEEKDAYS.map((d, i) => (
                        <option key={d} value={`weekly:${i}`}>
                          Every {d}
                        </option>
                      ))}
                      <option value="monthly">Once a month</option>
                      <option value="off">Don&apos;t forecast</option>
                    </select>
                  </label>
                  <label>
                    Day of month
                    <input name="day" type="number" min={1} max={31} defaultValue={b.day ?? 1} />
                  </label>
                  <div className="budget-buttons">
                    <button className="button button--primary">Save</button>
                    {b.yours && (
                      <button className="button button--quiet" name="reset" value="1">
                        Use BudgIT&apos;s {formatCents(b.monthlyCents)}
                      </button>
                    )}
                  </div>
                </form>

                <p className="muted">
                  BudgIT suggests {formatCents(b.monthlyCents)} a month from {counted.length - [...b.exclude].filter((id) => counted.some((s) => s.txId === id)).length} of{" "}
                  {counted.length} charges in the last {BUDGET_DAYS} days{b.checkingShare < 1 ? `, ${Math.round(b.checkingShare * 100)}% paid from checking` : ""}.
                </p>
                {b.spends.length > 0 && (
                  <ul className="budget-tx">
                    {b.spends.map((s, i) => {
                      const out = b.exclude.has(s.txId);
                      return (
                        <li key={`${s.txId}-${i}`} className={out || s.bill ? "budget-tx--out" : undefined}>
                          <span className="muted">{shortDate(s.date, today)}</span>
                          <span className="budget-tx-name">
                            {s.vendor}
                            {s.account === "card" && <span className="muted"> · card</span>}
                          </span>
                          <span className="amount">{formatCents(-s.cents)}</span>
                          {s.bill ? (
                            <Link className="muted budget-tx-act" href="/bills">
                              Bill
                            </Link>
                          ) : (
                            <form action={flipExclude}>
                              <input type="hidden" name="category" value={key} />
                              <input type="hidden" name="tx" value={s.txId} />
                              <button className="button button--quiet budget-tx-act">{out ? "Put back" : "Leave out"}</button>
                            </form>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            </li>
          );
        })}
            </ul>
          </details>
        ))}
      </div>
    </Screen>
  );
}
