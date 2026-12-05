import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { localToday, shortDate } from "@/lib/bills";
import { listCategories, listGroups } from "@/lib/categories-db";
import { nextDate, whenText } from "@/lib/expected";
import { listExpected } from "@/lib/expected-db";
import { formatCents } from "@/lib/money";
import { removeItem } from "./actions";
import { ItemForm } from "./ItemForm";

export const metadata: Metadata = { title: "Plan" };
export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const db = await getDb();
  const today = localToday();
  const [items, groups, cats] = await Promise.all([listExpected(db), listGroups(db), listCategories(db)]);
  const options = groups
    .filter((g) => g.kind === "spending")
    .map((g) => ({ group: g.name, names: cats.filter((c) => c.groupId === g.id).map((c) => c.name) }))
    .filter((g) => g.names.length);
  const rows = items.map((e) => ({ ...e, next: nextDate(e, today) })).sort((a, b) => (a.next ?? "9999") < (b.next ?? "9999") ? -1 : 1);
  const yearly = items.filter((e) => e.repeat === "yearly").reduce((t, e) => t + e.amountCents, 0);

  return (
    <Screen title="Plan" intro="Costs you know are coming but aren't in your history yet, like car registrations. Home's forecast counts them.">
      <section className="card">
        <h2>Expected</h2>
        {rows.length ? (
          <>
            <p className="muted">Yearly items come to {formatCents(yearly)} a year.</p>
            <ul className="plan-list">
              {rows.map((e) => (
                <li key={e.id}>
                  <details className="plan-item">
                    <summary>
                  <span className="plan-name">
                    {e.label}
                    <span className="muted">
                      {" "}
                      · {whenText(e)}
                      {e.category ? ` · ${e.category}` : ""}
                      {e.next ? ` · next ${shortDate(e.next, today)}` : " · past"}
                    </span>
                  </span>
                  <span className="amount">{formatCents(-e.amountCents)}</span>
                    </summary>
                    <ItemForm categories={options} item={e} />
                    <form action={removeItem}>
                      <input type="hidden" name="id" value={e.id} />
                      <button className="button button--danger">Remove</button>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted">
            Nothing yet. Add one below, or <Link href="/ask">ask BudgIT</Link> to add them for you.
          </p>
        )}
      </section>
      <section className="card">
        <h2>Add one</h2>
        <ItemForm categories={options} />
      </section>
    </Screen>
  );
}
