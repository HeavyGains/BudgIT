import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import type { BillRow } from "@/db/schema";
import { billQuestions, listBills, recentCharges, refreshBills } from "@/lib/bills-db";
import { parseRules } from "@/lib/bill-rules";
import { billView, GROUPS, localToday, relDays, shortDate, type BillView } from "@/lib/bills";
import { formatCents } from "@/lib/money";
import { refreshVendors } from "@/lib/vendors-db";
import { confirmMany, setStatus } from "./actions";
import { BillEdit } from "./BillEdit";
import { BillNote } from "./BillNote";
import { BillQuestions } from "./BillQuestions";

export const metadata: Metadata = { title: "Bills" };
export const dynamic = "force-dynamic";

type Item = { row: BillRow; view: BillView };
type Charges = Map<number, { id: number; date: string; cents: number }[]>;

const dollars = (cents: number) => (cents / 100).toFixed(2);

export default async function BillsPage() {
  const db = await getDb();
  await refreshVendors(db);
  await refreshBills(db);
  const today = localToday();
  const rows = await listBills(db);
  const items: Item[] = rows.map((row) => ({ row, view: billView(row, today) }));

  const tracked = items.filter((i) => i.row.active && i.row.status !== "ignored" && (i.row.status === "confirmed" || i.row.confidence !== "low"));
  const maybe = items.filter((i) => i.row.active && i.row.status === "suggested" && i.row.confidence === "low");
  const stopped = items.filter((i) => !i.row.active && i.row.status !== "ignored");
  const ignored = items.filter((i) => i.row.status === "ignored");
  const [charges, asks] = await Promise.all([recentCharges(db, rows), billQuestions(db)]);

  if (!items.length) {
    return (
      <Screen title="Bills" intro="What repeats, how much, and when it is due next.">
        <section className="card empty">
          <h2>No bills found yet</h2>
          <p>
            BudgIT spots rent, subscriptions and utilities once it sees them repeat, usually after three months of history.{" "}
            <Link href="/import">Import a CSV</Link> to get started.
          </p>
        </section>
      </Screen>
    );
  }

  const monthly = tracked.reduce((sum, i) => sum + i.view.monthlyCents, 0);
  const soon = tracked.filter((i) => i.view.inDays <= 14).sort((a, b) => (a.view.due < b.view.due ? -1 : 1));
  const soonTotal = soon.reduce((sum, i) => sum + i.view.amountCents, 0);
  const sure = tracked.filter((i) => i.row.status === "suggested" && i.row.confidence === "high");
  const fresh = tracked.filter((i) => i.row.status === "suggested").length;

  return (
    <Screen title="Bills" intro="What repeats, how much, and when it is due next. Found from your imported history.">
      <section className="card bills-summary">
        <div>
          <p className="muted">Bills come to about</p>
          <p className="total-amount"><span className="amount">{formatCents(monthly)}</span><small className="muted"> a month</small></p>
          <p className="muted">
            {tracked.length} bills{fresh > 0 && `, ${fresh} waiting for you to confirm`}
          </p>
        </div>
        <div>
          <h2>Next 14 days</h2>
          {soon.length ? (
            <>
              <ul className="bills-soon">
                {soon.map(({ row, view }) => (
                  <li key={row.id}>
                    <span className={view.late ? "warn" : undefined}>{shortDate(view.due, today)}</span>
                    <span className="bills-soon-name">{row.vendor}</span>
                    <span className="amount">{formatCents(view.amountCents)}</span>
                  </li>
                ))}
              </ul>
              <p className="muted">
                <span className="amount">{formatCents(soonTotal)}</span> in all
              </p>
            </>
          ) : (
            <p className="muted">Nothing due.</p>
          )}
        </div>
      </section>

      <BillQuestions items={asks} />

      {sure.length > 1 && (
        <form action={confirmMany} className="card setting">
          <p className="muted">
            BudgIT is sure about {sure.length} of the new ones: each has charged on schedule for months. Confirm them all,
            or go through them one by one below.
          </p>
          {sure.map((i) => (
            <input key={i.row.id} type="hidden" name="id" value={i.row.id} />
          ))}
          <button className="button button--primary">Confirm {sure.length} bills</button>
        </form>
      )}

      {GROUPS.map((group) => {
        const list = tracked.filter((i) => i.view.group === group).sort((a, b) => (a.view.due < b.view.due ? -1 : a.view.due > b.view.due ? 1 : a.row.vendor.localeCompare(b.row.vendor)));
        if (!list.length) return null;
        const total = list.reduce((sum, i) => sum + i.view.monthlyCents, 0);
        return (
          <section key={group} className="bill-group">
            <h2>
              <span>{group}</span>
              <span className="muted amount">{formatCents(total)}/mo</span>
            </h2>
            <ul className="bill-list">
              {list.map((i) => (
                <BillCard key={i.row.id} item={i} today={today} charges={charges} />
              ))}
            </ul>
          </section>
        );
      })}

      {maybe.length > 0 && (
        <details className="card bill-more">
          <summary>Maybe bills ({maybe.length})</summary>
          <p className="muted">These repeated only a few times. Confirm the ones that are real bills.</p>
          <ul className="bill-list">
            {maybe.map((i) => (
              <BillCard key={i.row.id} item={i} today={today} charges={charges} />
            ))}
          </ul>
        </details>
      )}

      {stopped.length > 0 && (
        <details className="card bill-more">
          <summary>Looks stopped ({stopped.length})</summary>
          <p className="muted">No charge since the date it was due. If one is still a bill, its next charge brings it back.</p>
          <ul className="history">
            {stopped.map(({ row }) => (
              <li key={row.id}>
                <span>{row.vendor}</span>
                <span>
                  last <span className="amount">{formatCents(row.typicalCents)}</span> on {shortDate(row.lastDate, today)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {ignored.length > 0 && (
        <details className="card bill-more">
          <summary>Not bills ({ignored.length})</summary>
          <ul className="history">
            {ignored.map(({ row }) => (
              <li key={row.id}>
                <span>{row.vendor}</span>
                <form action={setStatus}>
                  <input type="hidden" name="id" value={row.id} />
                  <button className="button button--quiet" name="status" value="suggested">
                    Track again
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Screen>
  );
}

function BillCard({ item: { row, view }, today, charges }: { item: Item; today: string; charges: Charges }) {
  const auto = billView({ ...row, userNextDate: null }, today);
  const edited = row.userCents !== null || row.userNextDate !== null;
  const recent = charges.get(row.id) ?? [];
  const due = view.late
    ? `was due ${shortDate(view.due, today)}, not imported yet`
    : `due ${shortDate(view.due, today)}, ${relDays(view.inDays)}`;
  return (
    <li className="card bill" id={`bill-${row.id}`}>
      <div className="bill-head">
        <div>
          <h3>
            {row.vendor}
            {row.status === "suggested" && <span className="chip chip--new">New</span>}
          </h3>
          <p className="muted">
            {row.category ?? "Uncategorized"} · <span className={view.late ? "warn" : undefined}>{due}</span>
          </p>
          {row.note && <p className="bill-note-line">Note: {row.note}</p>}
        </div>
        <div className="bill-amount">
          <span className="amount">{formatCents(view.amountCents)}</span>
          {row.userCents === null && !row.fixed ? (
            <small className="muted">
              {formatCents(row.lowCents)}–{formatCents(row.highCents)}
            </small>
          ) : (
            row.userCents !== null && <small className="muted">your amount</small>
          )}
        </div>
      </div>
      {row.status === "suggested" && (
        <form action={setStatus} className="bill-actions">
          <input type="hidden" name="id" value={row.id} />
          <button className="button button--primary" name="status" value="confirmed">
            Confirm
          </button>
          <button className="button" name="status" value="ignored">
            Not a bill
          </button>
        </form>
      )}
      <details className="bill-details">
        <summary>Details</summary>
        <p className="muted">
          Seen {row.count} times since {shortDate(row.firstDate, today)}
          {!row.fixed && `; the amount moves, so BudgIT plans for the middle of recent bills`}.
        </p>
        <ul className="history">
          {recent.map((c) => (
            <li key={c.id}>
              <span>{shortDate(c.date, today)}</span>
              <span className="amount">{formatCents(c.cents)}</span>
            </li>
          ))}
        </ul>
        <BillNote id={row.id} note={row.note ?? ""} summary={parseRules(row.rules)?.summary || null} />
        <BillEdit
          id={row.id}
          amount={row.userCents === null ? "" : dollars(row.userCents)}
          next={row.userNextDate ?? ""}
          typical={{ amount: dollars(row.typicalCents), next: auto.due }}
          edited={edited}
        />
        {row.status === "confirmed" && (
          <form action={setStatus}>
            <input type="hidden" name="id" value={row.id} />
            <button className="button button--quiet" name="status" value="ignored">
              Stop tracking
            </button>
          </form>
        )}
      </details>
    </li>
  );
}

