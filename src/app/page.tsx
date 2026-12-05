import Link from "next/link";
import { getDb } from "@/db";
import { localToday, relDays, shortDate } from "@/lib/bills";
import { daysBetween } from "@/lib/recurrence";
import { loadHome } from "@/lib/forecast-db";
import { formatCents } from "@/lib/money";
import { refreshBills } from "@/lib/bills-db";
import { refreshVendors } from "@/lib/vendors-db";
import { BIG_BILL } from "@/lib/forecast";
import { BalanceChart } from "./BalanceChart";
import { CashflowChart, type ChartItem, type ChartPoint } from "./CashflowChart";
import { addMonths } from "@/lib/recurrence";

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
    ...home.cardBills.filter((b) => b.date <= f.days[14].date).map((b) => ({ ...b, onCard: true })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  // Each day's markers and details: what posted before today, what is expected from today on.
  const extra = new Map<string, ChartItem[]>();
  const add = (date: string, item: ChartItem) => extra.set(date, [...(extra.get(date) ?? []), item]);
  for (const e of f.events) add(e.date, { label: e.label, cents: e.cents, kind: e.kind });
  for (const b of home.cardBills) add(b.date, { label: b.label, cents: b.cents, kind: "card-bill" });
  if (card?.dueDay) {
    for (let d = addMonths(today, 0, card.dueDay), n = 0; n < 5; d = addMonths(d, 1, card.dueDay), n++) {
      if (d >= today) add(d, { label: `${card.name} payment due`, cents: null, kind: "card-due" });
    }
  }
  const points: ChartPoint[] = [
    ...home.past.map((d) => ({
      date: d.date,
      cents: d.cents,
      lowCents: d.cents,
      highCents: d.cents,
      future: false,
      items: d.items.map((it): ChartItem => ({ label: it.label, cents: it.cents, kind: it.onCard ? "posted-card" : "posted" })),
    })),
    ...f.days.map((d) => ({ ...d, future: true, items: extra.get(d.date) ?? [] })),
  ];
  // Today shows what already posted today and what is still expected.
  const todayAt = home.past.findIndex((d) => d.date === today);
  if (todayAt >= 0) {
    const [posted] = points.splice(todayAt, 1);
    points[todayAt].items = [...posted.items, ...points[todayAt].items];
  }
  const bigBills = f.events.filter((e) => e.kind === "bill" && -e.cents >= BIG_BILL).length;
  // Never more than the card owes; the rest is room to spare.
  const owed = card ? Math.max(0, card.cents) : null;
  const payable = owed === null ? safe.cents : Math.min(safe.cents, owed);
  const spare = safe.cents - payable;
  const progress = card && card.highCents > 0 ? Math.min(1, Math.max(0, 1 - card.cents / card.highCents)) : 0;

  return (
    <div className="screen">
      <h1 className="screen-title">Home</h1>
      <p className="screen-intro">Payoff mode: getting the card to $0 without dipping below your buffer.</p>

      <div className="home-grid">
        <section className="card home-chart" aria-labelledby="cashflow-title">
          <h2 id="cashflow-title">{home.checking.name}: last 30 days and next 90</h2>
          <CashflowChart points={points} bufferCents={safe.bufferCents} dailyBudgets={f.daily} />
          <p className="muted">
            Lowest ahead: {formatCents(f.low.lowCents)} on {shortDate(f.low.date, today)}, if bills run high and pay runs low. {bigBills} bills of $300 or more in the next 90 days. Everyday spending comes from your <Link href="/budget">budgets</Link>, about {formatCents(home.budgetMonthlyCents)} a month from checking.
          </p>
        </section>

        <div className="home-side">
          <section className="card safe-card" aria-labelledby="safe-title">
            <h2 id="safe-title">{spare > 0 ? "Safe to pay off the card today" : "Safe to pay today"}</h2>
            <p className="safe-amount">
              <span className="amount">{formatCents(payable)}</span>
            </p>
            {spare > 0 && (
              <p className="muted">
                That clears the whole balance and still leaves <span className="amount">{formatCents(spare)}</span> above your buffer.
              </p>
            )}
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
                <dt>Room to pay</dt>
                <dd>{formatCents(safe.cents)}</dd>
                {owed !== null && (
                  <>
                    <dt>Card owes</dt>
                    <dd>{formatCents(owed)}</dd>
                  </>
                )}
                <dt>Safe to pay</dt>
                <dd>
                  <strong>{formatCents(payable)}</strong>
                </dd>
              </dl>
              <p className="muted">
                Counts every bill and paycheck until your second paycheck from today, with bills running high and pay running low, plus your category{" "}
                <Link href="/budget">budgets</Link>. The card payment itself is left out: that is what this number is for.
              </p>
            </details>
          </section>

          {card && (
            <section className="card bal-section" aria-labelledby="card-title">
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
                : about {formatCents(card.payoff.paidMonthlyCents)} a month in payments, {formatCents(card.payoff.spentMonthlyCents)} a month of new card charges.
              </p>
              <BalanceChart
                points={card.points}
                label="owed"
                projection={card.payoff.date ? `At your pace, paid off around ${shortDate(card.payoff.date, today)}.` : "At your pace the balance keeps growing."}
              />
            </section>
          )}

          {home.savings && (
            <section className="card bal-section" aria-labelledby="savings-title">
              <h2 id="savings-title">{home.savings.name}</h2>
              <p className="payoff-owed">
                <span className="amount">{formatCents(home.savings.cents)}</span>{" "}
                <span className="muted">
                  {home.savings.monthlyCents === null
                    ? "not enough history yet to show a pace"
                    : `${home.savings.monthlyCents >= 0 ? "growing" : "shrinking"} about ${formatCents(Math.abs(home.savings.monthlyCents))} a month lately`}
                </span>
              </p>
              <BalanceChart points={home.savings.points} label="balance" projection="Where it heads in six months at your recent pace." />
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
                      {"kind" in e && e.kind === "budget" && <span className="muted"> · budget</span>}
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
