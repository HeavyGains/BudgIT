import { formatCents } from "@/lib/money";
import { EXTRA_STEPS_CENTS, aprText, payoff, payoffDate } from "@/lib/payoff";
import { setCardPayoff } from "./actions";

const monthText = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** "3 mo", "1 yr 2 mo". */
function spanText(months: number) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yr` : "", m ? `${m} mo` : ""].filter(Boolean).join(" ") || "now";
}

/** Whole dollars drop the cents: "$700", "$512.50". */
const dollars = (cents: number) => formatCents(cents).replace(/\.00$/, "");

/** On Home's card panel: when the card hits $0 at your usual monthly payment, the interest it costs, and how extra speeds it up. */
export function CardPayoff({ id, owedCents, aprBps, monthlyCents, today }: { id: number; owedCents: number; aprBps: number | null; monthlyCents: number | null; today: string }) {
  if (owedCents <= 0) return null;
  const ready = aprBps !== null && monthlyCents !== null;
  const base = ready ? payoff(owedCents, aprBps, monthlyCents) : null;
  const rows = ready
    ? [0, ...EXTRA_STEPS_CENTS].map((extra) => ({ extra, pay: monthlyCents + extra, p: payoff(owedCents, aprBps, monthlyCents + extra) }))
    : [];

  let summary: string;
  if (!ready) summary = aprBps === null ? "Payoff timeline: import a card statement PDF or add the APR" : "Payoff timeline: add what you pay a month";
  else if (base!.months === null) summary = `Payoff: ${formatCents(monthlyCents)}/mo doesn't cover the interest`;
  else summary = `Payoff: $0 by ${monthText(payoffDate(today, base!.months))} · ${formatCents(base!.interestCents!)} interest`;

  return (
    <details className="safe-math card-payoff">
      <summary>{summary}</summary>
      <form action={setCardPayoff} className="card-plan payoff-form">
        <input type="hidden" name="account" value={id} />
        <label>
          <span className="muted">APR %</span>
          <input name="apr" inputMode="decimal" aria-label="APR percent" defaultValue={aprBps !== null ? aprText(aprBps) : ""} placeholder="24.99" />
        </label>
        <label>
          <span className="muted">Pay / month</span>
          <input name="monthly" inputMode="decimal" aria-label="Usual monthly payment" defaultValue={monthlyCents !== null ? (monthlyCents / 100).toFixed(2) : ""} placeholder="500.00" />
        </label>
        <button className="button button--primary">Save</button>
      </form>
      {ready && (
        <>
          <p className="muted card-note">
            At {aprText(aprBps)}%, {formatCents(owedCents)} adds about <span className="amount">{formatCents(base!.firstMonthInterestCents)}</span> interest this month.
          </p>
          <table className="payoff-table">
            <thead>
              <tr>
                <th>Pay / month</th>
                <th>$0 by</th>
                <th>Interest</th>
                <th>Saves</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ extra, pay, p }) => (
                <tr key={extra}>
                  <td className="amount">
                    {dollars(pay)}
                    {extra > 0 && <span className="muted"> +{dollars(extra)}</span>}
                  </td>
                  <td className="nowrap">
                    {p.months === null ? (
                      "Never"
                    ) : (
                      <>
                        {monthText(payoffDate(today, p.months))} <span className="muted">· {spanText(p.months)}</span>
                      </>
                    )}
                  </td>
                  <td className="amount">{p.interestCents === null ? "—" : formatCents(p.interestCents)}</td>
                  <td className="amount">
                    {extra === 0 || p.interestCents === null || base!.interestCents === null ? "" : formatCents(base!.interestCents - p.interestCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted card-note">Assumes you carry the balance month to month. Paying the full statement balance by the due date usually means no interest at all.</p>
        </>
      )}
    </details>
  );
}
