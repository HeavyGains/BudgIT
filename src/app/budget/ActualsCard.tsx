import Link from "next/link";
import type { MissRow, MonthActuals } from "@/lib/actuals";
import { categoryHref } from "@/lib/activity-filter";
import { formatCents } from "@/lib/money";
import { daysInMonth } from "@/lib/usual";
import { tagMiss } from "./actions";

const dollars = (cents: number) => formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");
const MISSES_SHOWN = 6;
const signed = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${dollars(Math.abs(cents))}`;
const day = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

/** Each month's forecast beside what really happened, with the misses first and a tag for the ones nobody could plan for. */
export function ActualsCard({ months }: { months: MonthActuals[] }) {
  if (!months.length) {
    return (
      <section className="card">
        <p className="muted">Once a whole month is imported, each month&apos;s forecast shows here beside what you really spent.</p>
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="fva-title">
      <h2 id="fva-title">Forecast vs actual</h2>
      <p className="muted">
        BudgIT saves its forecast at the start of each month and checks it against what really happened. Tag a one-off like a car repair as unforeseen, and
        it won&apos;t count against the forecast.
      </p>
      {months.map((m, i) => (
        <Month key={m.month} m={m} open={i === 0} />
      ))}
    </section>
  );
}

function Month({ m, open }: { m: MonthActuals; open: boolean }) {
  const first = `${m.month}-01`;
  const spendDiff = m.spendActualCents - m.spendForecastCents;
  const flagged = m.rows.filter((r) => r.miss || r.unforeseen);
  // The biggest misses show, and anything tagged, so a tag is easy to take off.
  const misses = flagged.filter((r, i) => i < MISSES_SHOWN || r.unforeseen);
  const rest = m.rows.filter((r) => !misses.includes(r));
  const tagged = m.rows.some((r) => r.unforeseen);
  const left = m.spendForecastCents - m.spendActualCents;
  return (
    <details className="fva-month" open={open}>
      <summary>
        <span>
          {day(first, { month: "long" })}
          {m.done ? "" : " so far"}
        </span>
        <span className="muted">
          {m.done ? (
            <>
              <span className="budget-amount">{dollars(Math.abs(spendDiff))}</span> {spendDiff > 0 ? "over" : "under"} forecast
            </>
          ) : (
            <>
              <span className="budget-amount">{dollars(Math.abs(left))}</span> {left >= 0 ? "left of" : "past"} forecast
            </>
          )}
        </span>
      </summary>
      <p className="muted">
        {m.savedOn
          ? `Forecast saved ${day(m.savedOn, { month: "short", day: "numeric" })}.`
          : "No forecast was saved for this month, so this one is your average of the whole months before it."}
        {m.done ? "" : ` Actuals through ${day(m.through, { month: "short", day: "numeric" })}, day ${Number(m.through.slice(8))} of ${daysInMonth(first)}.`}
      </p>
      <div className="fva-totals">
        <span />
        <span className="muted">Forecast</span>
        <span className="muted">Actual</span>
        <span className="muted">Difference</span>
        <span>Spending</span>
        <span className="budget-amount">{dollars(m.spendForecastCents)}</span>
        <span className="budget-amount">{dollars(m.spendActualCents)}</span>
        <span className="budget-amount">{signed(spendDiff)}</span>
        {tagged && (
          <>
            <span className="muted">Without unforeseen</span>
            <span />
            <span />
            <span className="budget-amount">{signed(m.tunedDiffCents)}</span>
          </>
        )}
        <span>Pay</span>
        <span className="budget-amount">{dollars(m.payForecastCents)}</span>
        <span className="budget-amount">{dollars(m.payActualCents)}</span>
        <span className="budget-amount">{signed(m.payActualCents - m.payForecastCents)}</span>
      </div>
      {misses.length ? (
        <ul className="trend-list">
          {misses.map((r) => (
            <Row key={r.category ?? ""} r={r} month={m.month} taggable />
          ))}
        </ul>
      ) : (
        <p className="muted">{m.done ? "Every category landed close to its forecast." : "No category is past its forecast so far."}</p>
      )}
      {rest.length > 0 && (
        <details className="fva-rest">
          <summary>
            {rest.length} more {rest.length === 1 ? "category" : "categories"}
          </summary>
          <ul className="trend-list">
            {rest.map((r) => (
              <Row key={r.category ?? ""} r={r} month={m.month} taggable={r.miss} />
            ))}
          </ul>
        </details>
      )}
    </details>
  );
}

function Row({ r, month, taggable = false }: { r: MissRow; month: string; taggable?: boolean }) {
  const name = r.category ?? "Uncategorized";
  const href = `${categoryHref(r.category)}&from=${month}-01&to=${month}-${daysInMonth(`${month}-01`)}`;
  return (
    <li className={`fva-row${r.unforeseen ? " fva-tagged" : ""}`}>
      <Link href={href} className="trend-name">
        {name}
      </Link>
      <span className={`budget-amount trend-diff ${taggable ? (r.diffCents > 0 ? "trend-up" : "trend-down") : "muted"}`}>{signed(r.diffCents)}</span>
      <span className="muted">
        <span className="budget-amount">{dollars(r.actualCents)}</span> vs <span className="budget-amount">{dollars(r.forecastCents)}</span> forecast
      </span>
      {taggable && (
        <form action={tagMiss}>
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="category" value={r.category ?? ""} />
          <input type="hidden" name="on" value={r.unforeseen ? "0" : "1"} />
          <button className="button" aria-pressed={r.unforeseen} aria-label={`${name}: unforeseen`}>
            Unforeseen
          </button>
        </form>
      )}
    </li>
  );
}
