import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { and, desc, eq, sql } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { categoryLists } from "@/lib/categories-db";
import { formatCents } from "@/lib/money";
import { getPaystub, listPaystubs, recentPaychecks } from "@/lib/paystubs-db";
import { stubNet } from "@/lib/paystubs";
import { refreshVendors } from "@/lib/vendors-db";
import { removeStub } from "./actions";
import { PaystubForm } from "./PaystubForm";

export const metadata: Metadata = { title: "Pay stubs" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

export default async function PaystubsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : null);
  const note = text(params.note);
  const employerKey = text(params.employer);
  const db = await getDb();
  await refreshVendors(db);

  if (employerKey) {
    const [paychecks, saved, cats] = await Promise.all([recentPaychecks(db, employerKey, 26), getPaystub(db, employerKey), categoryLists(db)]);
    if (!paychecks.length) {
      return (
        <Screen title="Pay stub">
          <p><Link href="/settings/paystubs">← Pay stubs</Link></p>
          <p className="card notice">No paychecks from that employer yet. Import your checking CSV first.</p>
        </Screen>
      );
    }
    const [named] = await db.select({ vendor: transactions.vendor }).from(transactions).where(eq(transactions.id, paychecks[0].id));
    const wanted = Number(text(params.tx));
    const txId = paychecks.some((p) => p.id === wanted) ? wanted : paychecks[0].id;
    return (
      <Screen title="Pay stub" intro="What comes out of your paycheck before it reaches the bank.">
        <p><Link href="/settings/paystubs">← Pay stubs</Link></p>
        <PaystubForm
          key={`${employerKey}:${txId}`}
          employer={saved?.employer ?? named?.vendor ?? employerKey}
          paychecks={paychecks}
          txId={txId}
          income={cats.income}
          spending={cats.spending}
          saved={saved}
        />
      </Screen>
    );
  }

  const [stubs, employers] = await Promise.all([
    listPaystubs(db),
    // Who pays you: vendors with direct deposits or paychecks.
    db
      .select({ key: transactions.vendorKey, name: sql<string>`max(coalesce(${transactions.vendor}, ${transactions.vendorKey}))`, n: sql<number>`count(*)` })
      .from(transactions)
      .where(
        and(
          sql`${transactions.amountCents} > 0`,
          sql`${transactions.vendorKey} is not null`,
          sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`,
          sql`(${transactions.type} = 'DIRECT_DEPOSIT' or ${transactions.category} = 'Paycheck')`,
        ),
      )
      .groupBy(transactions.vendorKey)
      .orderBy(desc(sql`count(*)`)),
  ]);
  const has = new Set(stubs.map((s) => s.match));
  const fresh = employers.filter((e) => e.key && !has.has(e.key.toLowerCase()));

  return (
    <Screen title="Pay stubs" intro="Your paycheck lands after taxes, benefits and savings come out. Add a pay stub and BudgIT counts your gross pay as income and each deduction in its category.">
      <p><Link href="/settings">← Settings</Link></p>
      {note && <p className="card" role="status">{note}</p>}
      {stubs.map((s) => (
        <section key={s.id} className="card stub-card">
          <div className="stub-card-head">
            <h2>{s.employer}</h2>
            <Link className="button" href={`/settings/paystubs?employer=${encodeURIComponent(s.match)}`}>Edit</Link>
          </div>
          <dl className="stub-sum">
            <dt>Gross pay <small className="muted">({s.incomeCategory ?? "Uncategorized"})</small></dt>
            <dd className="amount">{formatCents(s.grossCents)}</dd>
            {s.lines.map((l, i) => (
              <Fragment key={i}>
                <dt>{l.label} <small className="muted">({l.category ?? "Uncategorized"}{l.scales ? ", scales with pay" : ""})</small></dt>
                <dd className="amount">-{formatCents(l.cents)}</dd>
              </Fragment>
            ))}
            <dt>Take-home</dt>
            <dd className="amount">{formatCents(stubNet(s))}</dd>
          </dl>
          <form action={removeStub}>
            <input type="hidden" name="id" value={s.id} />
            <button className="button">Remove pay stub</button>
          </form>
        </section>
      ))}
      <section className="card">
        <h2>{stubs.length ? "Add another employer" : "Add a pay stub"}</h2>
        {fresh.length ? (
          <ul className="history">
            {fresh.map((e) => (
              <li key={e.key}>
                <Link href={`/settings/paystubs?employer=${encodeURIComponent(e.key!.toLowerCase())}`}>{e.name}</Link>
                <span className="muted">{Number(e.n)} deposits</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No other paychecks found. You can also open a paycheck in Activity and tap &ldquo;Add pay stub&rdquo;.</p>
        )}
      </section>
    </Screen>
  );
}
