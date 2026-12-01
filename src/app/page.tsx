import { EmptyState } from "@/components/Screen";

export default function HomePage() {
  return (
    <div className="screen">
      <h1 className="screen-title">Home</h1>
      <p className="screen-intro">
        Payoff mode: getting the SoFi card to $0 without dipping below your
        buffer.
      </p>

      <div className="home-grid">
        <section className="card home-chart" aria-labelledby="cashflow-title">
          <h2 id="cashflow-title">Cash flow forecast</h2>
          <div className="chart-placeholder" role="img" aria-label="Chart placeholder">
            <svg viewBox="0 0 320 120" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 80 L40 70 L80 90 L120 60 L160 72 L200 45 L240 58 L280 35 L320 40" />
            </svg>
          </div>
          <p className="muted">
            Your checking balance over the next 60 days, with bills and
            paychecks marked. Arrives in PR 10.
          </p>
        </section>

        <div className="home-side">
          <section className="card safe-card" aria-labelledby="safe-title">
            <h2 id="safe-title">Safe to pay today</h2>
            <p className="safe-amount">
              <span className="amount">$—</span>
            </p>
            <p className="muted">
              What you can put on the card today and still cover every bill
              until your next paycheck. Arrives in PR 10.
            </p>
          </section>

          <EmptyState
            title="Upcoming"
            body="Bills and paychecks due in the next two weeks."
            pr="PR 9"
          />
        </div>
      </div>
    </div>
  );
}
