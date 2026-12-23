import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { localToday, shortDate } from "@/lib/bills";
import { categoryLists } from "@/lib/categories-db";
import { formatCents } from "@/lib/money";
import { reviewCount, reviewQueue } from "@/lib/review-db";
import { refreshVendors } from "@/lib/vendors-db";
import { reviewAll, reviewOne } from "./actions";

export const metadata: Metadata = { title: "Review" };
export const dynamic = "force-dynamic";

/** New charges from bank sync, one card each: check the category, fix it if it's wrong, and they leave the list. */
export default async function ReviewPage() {
  const db = await getDb();
  await refreshVendors(db);
  const [rows, total, cats] = await Promise.all([reviewQueue(db), reviewCount(db), categoryLists(db)]);
  const today = localToday();

  return (
    <Screen title="Review" intro="New charges from bank sync. Check each category: tap ✓ if it's right, or pick the right one first.">
      {rows.length === 0 ? (
        <section className="card empty">
          <h2>All caught up</h2>
          <p>
            Nothing new since your last look. <Link href="/activity">See all activity</Link>
          </p>
        </section>
      ) : (
        <>
          <section className="card review-head">
            <p>
              <strong>{total}</strong> new {total === 1 ? "charge" : "charges"} to check
            </p>
            <form action={reviewAll}>
              <button className="button">All look right</button>
            </form>
          </section>
          <ul className="review-list">
            {rows.map((r) => (
              <li key={r.id} className="card review-item">
                <div className="review-top">
                  <span className="review-vendor">{r.vendor}</span>
                  <span className={`amount ${r.cents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(Math.abs(r.cents))}</span>
                </div>
                <p className="muted review-meta">
                  {shortDate(r.date, today)} · {r.account}
                  {r.vendor !== r.description && <> · {r.description}</>}
                </p>
                <form action={reviewOne} className="review-form">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="was" value={r.category ?? ""} />
                  <select name="category" defaultValue={r.category ?? ""} aria-label={`Category for ${r.vendor}`} className={r.category ? "" : "review-none"}>
                    <option value="">Uncategorized</option>
                    <optgroup label="Spending">
                      {cats.spending.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Income">
                      {cats.income.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <label className="review-every">
                    <input type="checkbox" name="every" value="1" /> All from {r.vendor}
                  </label>
                  <button className="button button--primary" aria-label={`${r.vendor} is right`}>
                    ✓
                  </button>
                </form>
              </li>
            ))}
          </ul>
          {total > rows.length && <p className="muted">Showing the newest {rows.length}. The rest show up as you clear these.</p>}
        </>
      )}
    </Screen>
  );
}
