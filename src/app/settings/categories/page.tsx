import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import type { Category } from "@/db/schema";
import { categoryHref } from "@/lib/activity-filter";
import { categoryTotals, listCategories } from "@/lib/categories-db";
import { formatCents } from "@/lib/money";
import { refreshVendors } from "@/lib/vendors-db";
import { add, remove, rename } from "./actions";

export const metadata: Metadata = { title: "Categories" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : null);
  const error = text(params.error);
  const note = text(params.note);
  const db = await getDb();
  await refreshVendors(db);
  const [list, counts] = await Promise.all([listCategories(db), categoryTotals(db)]);
  const uncat = counts.get(null) ?? { count: 0, cents: 0 };
  const groups: [string, Category[]][] = [
    ["Spending", list.filter((c) => c.kind === "spending")],
    ["Income", list.filter((c) => c.kind === "income")],
  ];

  return (
    <Screen title="Categories" intro="Add, rename or remove budget categories. A rename carries over to every transaction and vendor rule.">
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      {error && <p className="card notice" role="alert">{error}</p>}
      {note && !error && <p className="card" role="status">{note}</p>}

      <section className="card setting">
        <div>
          <h2>Add a category</h2>
          <p className="muted">It shows up in Activity, Questions and BudgIT&apos;s AI suggestions.</p>
        </div>
        <form action={add} className="cat-form">
          <input name="name" placeholder="Name, like Kids" maxLength={40} required aria-label="New category name" />
          <select name="kind" defaultValue="spending" aria-label="Spending or income">
            <option value="spending">Spending</option>
            <option value="income">Income</option>
          </select>
          <button className="button button--primary">Add</button>
        </form>
      </section>

      {groups.map(([title, cats]) => (
        <section key={title} className="card">
          <h2>{title}</h2>
          {title === "Spending" && <p className="muted cat-hint">Tap the transactions under a category to check them and fix any that landed in the wrong place.</p>}
          <ul className="cat-list">
            {cats.map((c) => {
              const t = counts.get(c.name) ?? { count: 0, cents: 0 };
              return (
                <li key={c.id} className="cat-row">
                  <form action={rename} className="cat-form">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" defaultValue={c.name} maxLength={40} required aria-label={`Name for ${c.name}`} />
                    <CategoryLink name={c.name} count={t.count} cents={t.cents} />
                    <button className="button">Rename</button>
                  </form>
                  <details>
                    <summary className="chip">Remove</summary>
                    <form action={remove} className="cat-form cat-remove">
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="old" value={c.name} />
                      <label>
                        Move its transactions to
                        <select name="moveTo" defaultValue="">
                          <option value="">Nothing (leave them Uncategorized)</option>
                          {list
                            .filter((o) => o.id !== c.id)
                            .map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button className="button button--danger">Remove {c.name}</button>
                    </form>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {uncat.count > 0 && (
        <section className="card">
          <h2 className="tx-uncat">Uncategorized</h2>
          <CategoryLink name={null} count={uncat.count} cents={uncat.cents} />
        </section>
      )}
    </Screen>
  );
}

/** "12 transactions · -$340.10 ›", opening Activity filtered to the category. */
function CategoryLink({ name, count, cents }: { name: string | null; count: number; cents: number }) {
  return (
    <Link className="cat-open" href={categoryHref(name)}>
      {count} {count === 1 ? "transaction" : "transactions"}
      {count > 0 && <> · <span className={`amount ${cents < 0 ? "amount--out" : cents > 0 ? "amount--in" : ""}`}>{formatCents(cents)}</span></>} ›
    </Link>
  );
}
