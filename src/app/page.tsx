import Link from "next/link";
import { getDb } from "@/db";
import { localToday, relDays, shortDate } from "@/lib/bills";
import { daysBetween } from "@/lib/recurrence";
import { loadHome } from "@/lib/forecast-db";
import { formatCents } from "@/lib/money";
import { refreshBills } from "@/lib/bills-db";
import { refreshVendors } from "@/lib/vendors-db";
import { CashflowChart } from "./CashflowChart";

export const dynamic = "force-dynamic";

function Amount({ cents }: { cents: number }) {
  return <span className={`amount ${cents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(cents)}</span>;
}

export default async function HomePage() {
  const db = await getDb();
  await refreshVendors(db);
  await refreshBills(db);
  const today = localToday();
  const home = await loadHome(db, today);

  if (!home) {
    return (
      <div className="screen">
        <h1 className="screen-title">Home</h1>
        <section className="card empty">
          <h2>Nothing to forecast yet</h2>
          <p>
            Add a checking account and <Link href="/import">import a CSV</Link>, and Home will show what you can safely pay on the card.
          </p>
        </section>
      </div>
    );
  }

  const { forecast: f, safe, card } = home;
  const soonEnd = shortDate(f.days[14].date, today);
  const upcoming = [
    ...f.events.filter((e) => e.date <= f.days[14].date).map((e) => ({ ...e, onCard: false })),
    ...home.cardBills.map((b) => ({ ...b, onCard: true })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  const progress = card && card.highCents > 0 ? Math.min(1, Math.max(0, 1 - card.cents / card.highCents)) : 0;

  return (
    <div className="screen">
      <h1 className="screen-title">Home</h1>
      <p className="screen-intro">Payoff mode: getting the card to $0 without dipping below your buffer.</p>

      <div className="home-grid">
        <section className="card home-chart" aria-labelledby="cashflow-title">
          <h2 id="cashflow-title">{home.checking.name}, next 90 days</h2>
          <CashflowChart days={f.days} bufferCents={safe.bufferCents} low={f.low} />
        </section>

        <div className="home-side">
          <section className="card safe-card" aria-labelledby="safe-title">
            <h2 id="safe-title">Safe to pay today</h2>
            <p className="safe-amount">
              <span className="amount">{formatCents(safe.cents)}</span>
            </p>
            <details className="safe-math">
              <summary>How BudgIT got this</summary>
              <dl>
                <dt>Checking on {shortDate(home.checking.asOf, today)}</dt>
                <dd>{formatCents(home.checking.cents)}</dd>
                <dt>
                  Lowest before {shortDate(safe.until, today)} <span className="muted">({shortDate(safe.low.date, today)})</span>
                </dt>
                <dd>{formatCents(safe.low.lowCents)}</dd>
                <dt>Minus your buffer</dt>
                <dd>{formatCents(-safe.bufferCents)}</dd>
                <dt>Safe to pay</dt>
                <dd>
                  <strong>{formatCents(safe.cents)}</strong>
                </dd>
              </dl>
              <p className="muted">
                Counts every bill and paycheck until your second paycheck from today, with bills running high and pay running low, plus about{" "}
                {formatCents(home.dailySpendCents * 7)} a week of everyday spending. The card payment itself is left out: that is what this number is for.
              </p>
            </details>
          </section>

          {card && (
            <section className="card" aria-labelledby="card-title">
              <h2 id="card-title">{card.name}</h2>
              <p className="payoff-owed">
                <span className="amount amount--out">{formatCents(card.cents)}</span> <span className="muted">owed as of {shortDate(card.asOf, today)}</span>
              </p>
              <div className="payoff-bar" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Paid down from the highest balance">
                <span style={{ width: `${progress * 100}%` }} />
              </div>
              <p className="muted">
                {card.payoff.date
                  ? `Paid off around ${shortDate(card.payoff.date, today)} (${relDays(daysBetween(today, card.payoff.date))}) at your pace`
                  : "Not paid off at your current pace"}
                : about {formatCents(card.payoff.paidMonthlyCents)} a month in payments, {formatCents(card.payoff.spentMonthlyCents)} a month of new card charges
                {card.cardDataDays < 28 ? " (bills only: import more card history to count everyday card spending)" : ""}.
              </p>
            </section>
          )}

          <section className="card" aria-labelledby="soon-title">
            <h2 id="soon-title">Through {soonEnd}</h2>
            {upcoming.length ? (
              <ul className="soon-list">
                {upcoming.map((e, i) => (
                  <li key={i}>
                    <span className="muted">{shortDate(e.date, today)}</span>
                    <span>
                      {e.label}
                      {e.onCard && <span className="muted"> · card</span>}
                    </span>
                    <Amount cents={e.cents} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No bills or paychecks expected in the next two weeks.</p>
            )}
            <p className="muted">
              <Link href="/bills">All bills</Link>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
