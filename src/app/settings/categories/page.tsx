import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { categoryTotals, listCategories, listGroups } from "@/lib/categories-db";
import { refreshVendors } from "@/lib/vendors-db";
import { add, addGroupAction } from "./actions";
import { CategoryBoard, CategoryLink, type BoardGroup } from "./CategoryBoard";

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
  const [groupRows, list, counts] = await Promise.all([listGroups(db), listCategories(db), categoryTotals(db)]);
  const uncat = counts.get(null) ?? { count: 0, cents: 0 };

  // A category without a group (shouldn't happen) shows in the first group of its kind.
  const groups: BoardGroup[] = groupRows.map((g) => ({ id: g.id, name: g.name, kind: g.kind, cats: [] }));
  for (const c of list) {
    const home = groups.find((g) => g.id === c.groupId) ?? groups.find((g) => g.kind === c.kind);
    const t = counts.get(c.name) ?? { count: 0, cents: 0 };
    home?.cats.push({ id: c.id, name: c.name, count: t.count, cents: t.cents, bucket: c.bucket });
  }

  return (
    <Screen title="Categories" intro="Your categories, grouped. Rename, move or remove them here. A rename carries over to every transaction and vendor rule.">
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      {error && <p className="card notice" role="alert">{error}</p>}
      {note && !error && <p className="card" role="status">{note}</p>}

      <section className="card cg-add">
        <details>
          <summary className="chip">+ Category</summary>
          <form action={add} className="cat-form">
            <input name="name" placeholder="Name, like Kids" maxLength={40} required aria-label="New category name" />
            <select name="group" defaultValue={groups[0]?.id} aria-label="Group">
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button className="button button--primary">Add</button>
          </form>
        </details>
        <details>
          <summary className="chip">+ Group</summary>
          <form action={addGroupAction} className="cat-form">
            <input name="name" placeholder="Name, like Kids & School" maxLength={40} required aria-label="New group name" />
            <select name="kind" defaultValue="spending" aria-label="Spending or income">
              <option value="spending">Spending</option>
              <option value="income">Income</option>
            </select>
            <button className="button button--primary">Add</button>
          </form>
        </details>
      </section>

      <CategoryBoard groups={groups} />

      {uncat.count > 0 && (
        <section className="card cg-uncat">
          <h2 className="tx-uncat">Uncategorized</h2>
          <CategoryLink name={null} count={uncat.count} cents={uncat.cents} />
        </section>
      )}
    </Screen>
  );
}
