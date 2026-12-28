import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { localToday, shortDate } from "@/lib/bills";
import { refreshBills } from "@/lib/bills-db";
import { BUDGET_DAYS } from "@/lib/budgets";
import { budgetLabel, budgetNotes, listBudgets, TRANSFERS, type Budget } from "@/lib/budgets-db";
import { groupBars, VIEW_COOKIE } from "@/lib/trends";
import { loadTrends } from "@/lib/trends-db";
import { loadActuals, saveMonthForecast } from "@/lib/actuals-db";
import { loadNws } from "@/lib/nws-db";
import { listCategories, listGroups } from "@/lib/categories-db";
import { formatCents } from "@/lib/money";
import { refreshVendors } from "@/lib/vendors-db";
import { flipExclude, moveCharge, setBudget } from "./actions";
import { BudgetNote } from "./BudgetNote";
import { BudgetTrends } from "./BudgetTrends";
import { MoveCloser } from "./MoveCloser";

export const metadata: Metadata = { title: "Budget" };
export const dynamic = "force-dynamic";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What a category comes to a month: its bills plus its everyday budget. */
const monthTotal = (b: Budget) => (b.pattern !== "off" ? b.useCents : 0) + b.billMonthlyCents;

function patternText(b: Budget): string {
  if (b.pattern === "off") return "Not forecast";
  if (b.pattern === "weekly") return `Every ${WEEKDAYS[b.day ?? 0]}`;
  if (b.pattern === "monthly") return `Monthly on day ${b.day ?? 1}`;
  if (b.pattern === "every") return `Every ${b.day ?? 7} days`;
  return "Spread over each day";
}

export default async function BudgetPage() {
  const db = await getDb();
  await refreshVendors(db);
  await refreshBills(db);
  const today = localToday();
  await saveMonthForecast(db, today);
  const [list, groupRows, cats, notes, trends] = await Promise.all([listBudgets(db), listGroups(db), listCategories(db), budgetNotes(db), loadTrends(db)]);
  // Budgets sit under their category's major group; transfers and Uncategorized go last.
  const groupOf = new Map(cats.map((c) => [c.name, c.groupId]));
  // Every category to move a charge to, under its group.
  const catOptions = groupRows.map((g) => ({ name: g.name, cats: cats.filter((c) => c.groupId === g.id).map((c) => c.name) })).filter((g) => g.cats.length);
  const groups = [...groupRows.map((g) => ({ key: String(g.id), name: g.name, id: g.id as number | null })), { key: "other", name: "Other", id: null }]
    .map((g) => {
      const items = list.filter((b) => (b.category === null || b.category === TRANSFERS || !groupRows.some((r) => r.id === groupOf.get(b.category!)) ? null : groupOf.get(b.category!)) === g.id);
      return { ...g, items, total: items.reduce((t, b) => t + monthTotal(b), 0) };
    })
    .filter((g) => g.items.length);
  const everyday = list.filter((b) => b.pattern !== "off").reduce((t, b) => t + b.useCents, 0);
  const billTotal = list.reduce((t, b) => t + b.billMonthlyCents, 0);
  // What spending is budgeted at a month, without money moved out.
  const spendBudget = list.filter((b) => b.category !== TRANSFERS).reduce((t, b) => t + monthTotal(b), 0);
  // Groups vs budget: every category in a group, including ones with no budget row yet; Other = Uncategorized.
  const groupSpend = trends
    ? groupBars(
        groups.map((g) => {
          const named = g.id === null ? [null] : cats.filter((c) => c.groupId === g.id).map((c) => c.name);
          const items = g.items.filter((b) => b.category !== TRANSFERS);
          return { name: g.name, categories: [...new Set([...named, ...items.map((b) => b.category)])], budgetCents: items.reduce((t, b) => t + monthTotal(b), 0) };
        }),
        trends.spent,
        trends.usualBy,
      )
    : [];
  const view = (await cookies()).get(VIEW_COOKIE)?.value ?? "movers";
  const [nws, actuals] = trends ? await Promise.all([loadNws(db, trends.asOf), loadActuals(db)]) : [null, []];

  return (
    <Screen title="Budget" intro="Everything each category costs a month: its bills (from Bills) and its everyday budget. Home's forecast uses both.">
      {trends && nws && list.length > 0 && <BudgetTrends trends={trends} budgetCents={spendBudget} groups={groupSpend} view={view} nws={nws} actuals={actuals} />}
      <section className="card setting">
        <div>
          <h2>
            <span className="budget-amount">{formatCents(everyday + billTotal)}</span> a month
          </h2>
          <p className="muted">
            Bills <span className="budget-amount">{formatCents(billTotal)}</span> · everyday <span className="budget-amount">{formatCents(everyday)}</span>
          </p>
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

      <MoveCloser />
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
                  <span className="muted budget-split">
                    {b.bills.length ? `bills ${formatCents(b.billMonthlyCents)} · ` : ""}everyday {formatCents(b.pattern === "off" ? 0 : b.useCents)}
                    {b.pattern !== "daily" || b.yours ? ` (${[b.pattern === "daily" ? "" : patternText(b), b.yours ? "yours" : ""].filter(Boolean).join(", ")})` : ""}
                  </span>
                  <span className="amount budget-amount">{formatCents(monthTotal(b))}</span>
                </summary>

                {b.bills.length > 0 && (
                  <>
                    <h3 className="budget-sub">Bills</h3>
                    <ul className="budget-tx">
                      {b.bills.map((bill) => (
                        <li key={bill.id}>
                          <span className="muted" title="Next due">{shortDate(bill.due, bill.due)}</span>
                          <span className="budget-tx-name">
                            {bill.vendor} <span className="muted">· {bill.cadence}, {formatCents(-bill.amountCents)}</span>
                          </span>
                          <span className="amount" title="A month">{formatCents(-bill.monthlyCents)}/mo</span>
                          <Link className="muted budget-tx-act" href="/bills">
                            On Bills
                          </Link>
                        </li>
                      ))}
                    </ul>
                    <h3 className="budget-sub">Everyday</h3>
                  </>
                )}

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
                      <option value="every">Every few days</option>
                      <option value="off">Don&apos;t forecast</option>
                    </select>
                  </label>
                  <label>
                    Day of month, or days apart
                    <input name="day" type="number" min={1} max={90} defaultValue={b.day ?? 1} />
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

                <BudgetNote category={key} label={budgetLabel(b.category)} note={notes.get(key) ?? ""} />

                <p className="muted">
                  BudgIT suggests {formatCents(b.monthlyCents)} a month from {counted.length - [...b.exclude].filter((id) => counted.some((s) => s.txId === id)).length} of{" "}
                  {counted.length} charges in the last {BUDGET_DAYS} days{b.checkingShare < 1 ? `, ${Math.round(b.checkingShare * 100)}% paid from checking` : ""}.
                </p>
                {b.spends.length > 0 && (
                  <ul className="budget-tx">
                    {b.spends.map((s, i) => {
                      const out = b.exclude.has(s.txId);
                      return (
                        <li key={`${s.txId}-${i}`} className={out ? "budget-tx--out" : s.bill ? "budget-tx--bill" : undefined}>
                          <span className="muted">{shortDate(s.date, today)}</span>
                          {s.category === TRANSFERS ? (
                            <span className="budget-tx-name">{s.vendor}</span>
                          ) : s.split ? (
                            <Link className="budget-tx-name" href={`/activity?tx=${s.txId}`} title="Split across categories: change it in Activity">
                              {s.vendor} <span className="muted">· split</span>
                            </Link>
                          ) : (
                            <details className="budget-move">
                              <summary className="budget-tx-name" title="Change category">
                                {s.vendor}
                                {s.account === "card" && <span className="muted"> · card</span>}
                              </summary>
                              <form action={moveCharge} className="budget-move-form">
                                <input type="hidden" name="tx" value={s.txId} />
                                <label>
                                  Category
                                  <select name="category" defaultValue={s.category ?? ""}>
                                    {!s.category && <option value="">Uncategorized</option>}
                                    {catOptions.map((g) => (
                                      <optgroup key={g.name} label={g.name}>
                                        {g.cats.map((c) => (
                                          <option key={c}>{c}</option>
                                        ))}
                                      </optgroup>
                                    ))}
                                  </select>
                                </label>
                                <label className="budget-move-every">
                                  <input type="checkbox" name="every" value="1" /> Every charge from {s.vendor}
                                </label>
                                <button className="button button--primary">Move</button>
                              </form>
                            </details>
                          )}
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
