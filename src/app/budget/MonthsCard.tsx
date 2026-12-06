import { formatCents } from "@/lib/money";
import type { MonthBar } from "@/lib/trends";

/** Colors for the biggest groups; the rest share REST_COLOR. */
const GROUP_COLORS = ["#1F7A4D", "#C9A227", "#4FA3C7", "#8E6BBF"];
const REST_COLOR = "#8A9A8F";

const dollars = (cents: number) => formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");

const monthName = (m: string, style: "short" | "long" = "short") => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: style, timeZone: "UTC" });

/** "$3.2k" for bar tops. */
function kilo(cents: number): string {
  if (cents < 100000) return dollars(cents);
  const k = (cents / 100000).toFixed(1);
  return `$${k.endsWith(".0") ? k.slice(0, -2) : k}k`;
}

/** C: stacked bars of spending by group for recent months, this month so far faded, with your usual month as a line. */
export function MonthsCard({ months }: { months: MonthBar[] }) {
  const whole = months.filter((m) => !m.partial);
  if (!whole.length) {
    return (
      <section className="card">
        <p className="muted">Once a whole month is imported, your months show here.</p>
      </section>
    );
  }
  const now = months.find((m) => m.partial);
  const recent = whole.slice(-3);
  const usual = Math.round(recent.reduce((t, m) => t + m.total, 0) / recent.length);
  // The 4 biggest groups get their own color; the rest are "Everything else".
  const totals = new Map<string, number>();
  for (const m of months) for (const [g, c] of m.byGroup) totals.set(g, (totals.get(g) ?? 0) + c);
  const top = [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, GROUP_COLORS.length)
    .map(([g]) => g);
  const hasRest = totals.size > top.length;
  const pieces = (m: MonthBar) => {
    const list = top.map((g, i) => ({ name: g, color: GROUP_COLORS[i], cents: m.byGroup.get(g) ?? 0 }));
    if (hasRest) list.push({ name: "Everything else", color: REST_COLOR, cents: m.total - list.reduce((t, p) => t + p.cents, 0) });
    return list.filter((p) => p.cents > 0);
  };
  const max = Math.max(usual, ...months.map((m) => m.total)) * 1.12 || 1;

  return (
    <section className="card trend-months" aria-labelledby="months-title">
      <h2 id="months-title">Spending by month</h2>
      <p className="muted">
        {now && (
          <>
            {monthName(now.month, "long")} so far <span className="budget-amount">{dollars(now.total)}</span> ·{" "}
          </>
        )}
        usual month <span className="budget-amount">{dollars(usual)}</span> ({recent.length === 1 ? "last month" : `avg of last ${recent.length}`})
      </p>
      <div className="trend-cols" role="img" aria-label={months.map((m) => `${monthName(m.month, "long")} ${dollars(m.total)}`).join(", ")}>
        <span className="trend-usual" style={{ bottom: `${(usual / max) * 100}%` }}>
          <span className="budget-amount">usual {kilo(usual)}</span>
        </span>
        {months.map((m) => (
          <span key={m.month} className={`trend-col${m.partial ? " trend-col--now" : ""}`}>
            <span className="trend-col-top budget-amount">{kilo(m.total)}</span>
            <span className="trend-stack" style={{ height: `${(m.total / max) * 100}%` }}>
              {pieces(m).map((p) => (
                <i key={p.name} style={{ height: `${(p.cents / Math.max(1, m.total)) * 100}%`, background: p.color }} />
              ))}
            </span>
          </span>
        ))}
      </div>
      <div className="trend-col-labels" aria-hidden="true">
        {months.map((m) => (
          <span key={m.month}>{monthName(m.month)}</span>
        ))}
      </div>
      <p className="trend-key muted">
        {top.map((g, i) => (
          <span key={g}>
            <i className="trend-dot" style={{ background: GROUP_COLORS[i] }} />
            {g}
          </span>
        ))}
        {hasRest && (
          <span>
            <i className="trend-dot" style={{ background: REST_COLOR }} />
            Everything else
          </span>
        )}
      </p>
      {now && <p className="muted trend-foot">Faded bar = {monthName(now.month, "long")} so far. Bills included, transfers left out.</p>}
    </section>
  );
}
