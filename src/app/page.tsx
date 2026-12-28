import Link from "next/link";
import { getDb } from "@/db";
import { localToday, shortDate } from "@/lib/bills";
import { loadHome } from "@/lib/forecast-db";
import { saveMonthForecast } from "@/lib/actuals-db";
import { formatCents } from "@/lib/money";
import { refreshBills } from "@/lib/bills-db";
import { loadInsights } from "@/lib/insights-db";
import { reviewCount } from "@/lib/review-db";
import { Insights } from "./Insights";
import { refreshVendors } from "@/lib/vendors-db";
import { syncBank } from "@/lib/sync-db";
import { linkCardPlanAction, setCardPlan } from "./actions";
import { BalanceChart } from "./BalanceChart";
import { CardPayoff } from "./CardPayoff";
import { CashflowChart, type ChartItem, type ChartPoint } from "./CashflowChart";
import { addMonths } from "@/lib/recurrence";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const db = await getDb();
  // Bank sync, if it's due. Home waits up to 8 seconds; a slower sync finishes in the background.
  await Promise.race([syncBank(db, { auto: true }).catch(() => null), new Promise((done) => setTimeout(done, 8_000))]);
  await refreshVendors(db);
  await refreshBills(db);
  const today = localToday();
  await saveMonthForecast(db, today);
  const [home, insights, toReview] = await Promise.all([loadHome(db, today), loadInsights(db), reviewCount(db)]);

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
  // Never more than the card owes; the rest is room to spare.
  const owed = card ? Math.max(0, card.cents) : null;
  const payable = owed === null ? safe.cents : Math.min(safe.cents, owed);
  const spare = safe.cents - payable;
  const plan = card?.plan ?? null;
  // A plan still waiting on its payment; once paid, the form is ready for the next one.
  const planOpen = plan !== null && plan.status.kind !== "paid";
  // Card payments go in round chunks: suggest the safe amount rounded down to $100, unless it clears the card.
  const suggested = owed !== null && payable >= owed ? payable : payable >= 10000 ? Math.floor(payable / 10000) * 10000 : payable;

  return (
    <div className="screen">
      <h1 className="screen-title">Home</h1>
      <p className="screen-intro">Payoff mode: getting the card to $0 without dipping below your buffer.</p>

      <div className="home-grid">
        <section className="card home-chart" aria-labelledby="cashflow-title">
          <h2 id="cashflow-title">{home.checking.name} forecast</h2>
          <CashflowChart points={points} bufferCents={safe.bufferCents} dailyBudgets={f.daily} safeCents={payable} safeNote={card ? "card, now" : "now"} />
        </section>

        <div className="home-side">
          {toReview > 0 && (
            <Link href="/review" className="card home-review">
              <p>
                <strong>{toReview}</strong> new {toReview === 1 ? "charge" : "charges"} to review
              </p>
              <span aria-hidden="true">›</span>
            </Link>
          )}
          <Insights items={insights} />
          {!card && (
            <section className="card safe-card" aria-labelledby="safe-title">
              <h2 id="safe-title">Safe to pay today</h2>
              <p className="safe-amount">
                <span className="amount">{formatCents(payable)}</span>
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
                  <Link href="/budget">budgets</Link>. Your planned card payment is left out: this is the most it should be.
                </p>
              </details>
            </section>
          )}

          {card && (
            <section className="card bal-section card-panel" aria-labelledby="card-title">
              <div className="card-row">
                <h2 id="card-title">{card.name}</h2>
                <p className="card-stat">
                  <span className="muted">Owes</span> <span className="amount amount--out">{formatCents(card.cents)}</span>
                </p>
                <p className="card-stat" title={spare > 0 ? `Clears the card with ${formatCents(spare)} to spare above your buffer` : undefined}>
                  <span className="muted">Safe to pay</span> <span className="amount">{formatCents(payable)}</span>
                </p>
                <form action={setCardPlan} className="card-plan">
                  <input type="hidden" name="account" value={card.id} />
                  <label>
                    <span className="muted">Plan</span>
                    <input name="amount" inputMode="decimal" aria-label="Planned payment" defaultValue={planOpen ? (plan.cents / 100).toFixed(2) : ""} placeholder={(suggested / 100).toFixed(2)} />
                  </label>
                  <input name="on" type="date" aria-label="Payment date" min={today} defaultValue={plan?.status.kind === "upcoming" ? plan.on : today} />
                  <button className="button button--primary">{planOpen ? "Update" : "Forecast"}</button>
                  {planOpen && (
                    <button className="button button--quiet" name="clear" value="1">
                      Clear
                    </button>
                  )}
                </form>
              </div>
              {plan?.status.kind === "paid" && (
                <div className="card-note plan-paid">
                  <span>
                    ✓ Paid {formatCents(-plan.status.tx.cents)} on {shortDate(plan.status.tx.date, today)} ({plan.status.tx.vendor ?? plan.status.tx.description}), matching your {formatCents(plan.cents)} plan
                     for {shortDate(plan.on, today)}. It&apos;s already in your checking balance, so the forecast stops counting the plan.
                  </span>
                  <form action={linkCardPlanAction}>
                    <input type="hidden" name="account" value={card.id} />
                    <button className="button button--quiet" name="tx" value="0">
                      Not this one
                    </button>
                  </form>
                </div>
              )}
              {plan?.status.kind === "waiting" && (
                <p className="card-note muted">
                  Your planned {formatCents(plan.cents)} on {shortDate(plan.on, today)} hasn&apos;t shown up in checking yet, so the forecast still takes it out today.
                </p>
              )}
              {plan?.status.kind === "missed" && (
                <p className="warn card-note">
                  Your planned {formatCents(plan.cents)} on {shortDate(plan.on, today)} never showed up in checking, so the forecast stopped counting it. Set the next one above.
                </p>
              )}
              {plan?.status.kind === "upcoming" && (
                <p className={`card-note ${card.roomAfterPlanCents !== null && card.roomAfterPlanCents < 0 ? "warn" : "muted"}`}>
                  After {shortDate(plan.on, today)} the card owes {formatCents(Math.max(0, card.cents - (plan.cardHasIt ? 0 : plan.cents)))}
                  {card.roomAfterPlanCents !== null &&
                    (card.roomAfterPlanCents >= 0
                      ? `; checking stays ${formatCents(card.roomAfterPlanCents)} above your buffer through ${shortDate(card.afterPlanUntil!, today)}.`
                      : `; checking could dip ${formatCents(-card.roomAfterPlanCents)} below your buffer around ${shortDate(card.lowAfterPlanOn!, today)}.`)}
                </p>
              )}
              {plan && plan.choices.length > 0 && (
                <div className="card-note plan-choices">
                  <p className="muted">{plan.status.kind === "upcoming" ? "Already paid it? Pick the payment:" : "Is your payment one of these?"}</p>
                  <ul>
                    {plan.choices.map((c) => (
                      <li key={c.id}>
                        <span>
                          {c.vendor ?? c.description} · {shortDate(c.date, today)} · <span className="amount amount--out">{formatCents(-c.cents)}</span>
                        </span>
                        <form action={linkCardPlanAction}>
                          <input type="hidden" name="account" value={card.id} />
                          <button className="button button--quiet" name="tx" value={c.id}>
                            That&apos;s it
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <BalanceChart points={card.points} label="owed" compact projection={planOpen && plan.status.kind !== "missed" ? "With your planned payment and any bills on the card." : "Only bills on the card: set a planned payment to see it drop."} />
              <CardPayoff id={card.id} owedCents={card.cents} aprBps={card.aprBps} monthlyCents={card.payoffMonthlyCents} today={today} />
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
                <Link href="/budget">budgets</Link>. Your planned card payment is left out: this is the most it should be.
              </p>
            </details>
            </section>
          )}

          {home.savings && (
            <section className="card bal-section" aria-labelledby="savings-title">
              <div className="card-row">
                <h2 id="savings-title">{home.savings.name}</h2>
                <p className="card-stat">
                  <span className="amount">{formatCents(home.savings.cents)}</span>
                </p>
                <p className="muted card-note">
                  {home.savings.monthlyCents === null
                    ? "Not enough history yet to show a pace."
                    : `${home.savings.monthlyCents >= 0 ? "Growing" : "Shrinking"} about ${formatCents(Math.abs(home.savings.monthlyCents))} a month lately.`}
                </p>
              </div>
              <BalanceChart points={home.savings.points} label="balance" compact projection="Where it heads in six months at your recent pace." />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
