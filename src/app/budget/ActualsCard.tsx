"use client";

import { Fragment, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { dayPoints, explain, lastDay, unforeseenIn, withoutUnforeseen, type DayPoint, type GapRow, type MonthData, type Reason } from "@/lib/actuals";
import { formatCents } from "@/lib/money";
import { useChartWidth } from "@/lib/use-chart-width";
import { tagUnforeseen } from "./actions";

const dollars = (cents: number) => formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");
const signed = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${dollars(Math.abs(cents))}`;
const day = (date: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
const $ = ({ c }: { c: number }) => <span className="budget-amount">{dollars(Math.abs(c))}</span>;

/** Rows a reason lists before the rest fold away. */
const ROWS_SHOWN = 5;
/** Charges smaller than this aren't worth a tag. */
const TAG_MIN_CENTS = 5000;

const REASONS: Record<Reason, { name: string; about: string }> = {
  timing: { name: "Timing", about: "Landed on a different day than predicted, so it evens out." },
  amounts: { name: "Different amounts", about: "Bills and paychecks that weren't what we predicted." },
  everyday: { name: "Everyday averages", about: "Budgets are predicted as an average, but you spend in trips." },
  unplanned: { name: "Not in the forecast", about: "Money in or out that nothing predicted." },
};

/** A month's checking balance as predicted on the 1st beside what really happened, and why they differ on any day you pick. */
export function ActualsCard({ months }: { months: MonthData[] }) {
  const [month, setMonth] = useState(months[0]?.month);
  const m = months.find((x) => x.month === month) ?? months[0];
  if (!m) {
    return (
      <section className="card">
        <p className="muted">Once checking has three months of history before a month, that month&apos;s prediction shows here beside what really happened.</p>
      </section>
    );
  }
  return (
    <section className="card pva" aria-labelledby="pva-title">
      <h2 id="pva-title">Predicted vs actual</h2>
      <div className="cf-ranges pva-months" role="group" aria-label="Month">
        {months.map((x) => (
          <button key={x.month} type="button" className="cf-range" aria-pressed={x.month === m.month} onClick={() => setMonth(x.month)}>
            {day(`${x.month}-01`, { month: "short" })}
          </button>
        ))}
      </div>
      <Month key={m.month} m={m} />
    </section>
  );
}

function Month({ m: all }: { m: MonthData }) {
  const left = unforeseenIn(all);
  // Unforeseen charges are left out until you ask to see them.
  const [leaveOut, setLeaveOut] = useState(true);
  const without = leaveOut && left.length > 0;
  const m = useMemo(() => (without ? withoutUnforeseen(all) : all), [all, without]);
  const points = useMemo(() => dayPoints(m), [m]);
  const last = lastDay(m);
  const [picked, setPicked] = useState(last);
  const gap = useMemo(() => explain(m, picked), [m, picked]);
  const actualName = without ? "Actual without unforeseen" : "Actual";
  return (
    <>
      <div className="cf-stats">
        <p>
          <span className="muted">Predicted</span>
          <span className="amount">{dollars(gap.planCents)}</span>
        </p>
        <p>
          <span className="muted">{without ? "Actual*" : "Actual"}</span>
          <span className="amount">{dollars(gap.actualCents)}</span>
        </p>
        <p>
          <span className="muted">Difference</span>
          <span className="amount">{signed(gap.gapCents)}</span>
        </p>
      </div>
      <Chart points={points} actualName={actualName} picked={picked} last={last} onPick={setPicked} />
      <p className="muted">
        Checking balance.{" "}
        {m.savedOn ? `Prediction saved ${day(m.savedOn)}.` : `Prediction redone using only what had posted before ${day(`${m.month}-01`)}, with today's budgets and categories.`}
      </p>

      {left.length > 0 && (
        <div className="pva-left">
          <label>
            <input type="checkbox" checked={leaveOut} onChange={(e) => setLeaveOut(e.target.checked)} />
            <span>
              {without && "* "}Leave out unforeseen (<span className="budget-amount">{signed(left.reduce((t, x) => t + x.cents, 0))}</span>)
            </span>
          </label>
          <ul>
            {left.map((x) => (
              <li key={x.id}>
                <span>
                  {x.label} <$ c={x.cents} /> on {day(x.date)}
                </span>
                <Tag id={x.id} label={x.label} on />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="pva-why">
        <h3>
          Why it was {gap.gapCents === 0 ? "right on" : `${gap.gapCents > 0 ? "higher" : "lower"} than predicted`} by {day(picked)}
        </h3>
        <p className="muted">
          These add up to the <span className="budget-amount">{signed(gap.gapCents)}</span> difference. Tap a day on the graph to see it as of that day.
        </p>
        {gap.groups.map((g, i) => (
          <details key={g.reason} className="pva-group" open={i === 0}>
            <summary>
              <b>{REASONS[g.reason].name}</b>
              <Diff cents={g.cents} />
              <span className="muted">{REASONS[g.reason].about}</span>
            </summary>
            <ul className="trend-list">
              {g.rows.slice(0, ROWS_SHOWN).map((r) => (
                <Row key={r.key} r={r} date={picked} />
              ))}
            </ul>
            {g.rows.length > ROWS_SHOWN && (
              <details className="pva-more">
                <summary>{g.rows.length - ROWS_SHOWN} smaller</summary>
                <ul className="trend-list">
                  {g.rows.slice(ROWS_SHOWN).map((r) => (
                    <Row key={r.key} r={r} date={picked} />
                  ))}
                </ul>
              </details>
            )}
          </details>
        ))}
      </div>

      <details className="pva-table pva-group">
        <summary>
          <b>Every day as a table</b>
        </summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Predicted</th>
              <th scope="col">Actual</th>
              <th scope="col">Difference</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <th scope="row">{day(p.date)}</th>
                <td className="budget-amount">{dollars(p.planCents)}</td>
                <td className="budget-amount">{p.actualCents === null ? "" : dollars(p.actualCents)}</td>
                <td className="budget-amount">{p.actualCents === null ? "" : signed(p.actualCents - p.planCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function Diff({ cents }: { cents: number }) {
  return <span className={`budget-amount trend-diff ${cents > 0 ? "trend-down" : cents < 0 ? "trend-up" : "muted"}`}>{signed(cents)}</span>;
}

function why(r: GapRow, date: string): ReactNode {
  const { kind, expected, came } = r.why;
  const on = expected ? day(expected) : "";
  if (kind === "early") return `Expected ${on}, came ${came ? day(came) : "early"}`;
  if (kind === "late") return `Expected ${on}, came ${came ? day(came) : "later"}`;
  if (kind === "due") return `Expected ${on}, not here yet`;
  if (kind === "missing") return `Expected ${on}, never came`;
  if (kind === "amount") {
    return (
      <>
        {r.count > 1 ? `${r.count} times: predicted ` : "Predicted "}
        <$ c={r.planCents} />, was <$ c={r.actualCents} />
      </>
    );
  }
  const perDay = Math.abs(r.planCents) / Number(date.slice(8));
  const charges = `${r.count} ${r.actualCents > 0 ? "deposit" : "charge"}${r.count === 1 ? "" : "s"}`;
  return (
    <>
      {kind === "new" ? (
        <>
          Nothing predicted, <$ c={r.actualCents} /> in {charges}
        </>
      ) : (
        <>
          Predicted <$ c={r.planCents} /> by then
          {kind === "spread" && perDay >= 100 && (
            <>
              {" "}
              (about <$ c={perDay} /> a day)
            </>
          )}
          , {r.count ? <>was <$ c={r.actualCents} /> in {charges}</> : "no charges"}
        </>
      )}
    </>
  );
}

function Tag({ id, label, on = false }: { id: number; label: string; on?: boolean }) {
  return (
    <form action={tagUnforeseen}>
      <input type="hidden" name="tx" value={id} />
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button className="button" aria-label={on ? `Put ${label} back` : `${label} was unforeseen`}>
        {on ? "Put back" : "Unforeseen"}
      </button>
    </form>
  );
}

function Row({ r, date }: { r: GapRow; date: string }) {
  return (
    <li className="pva-row">
      <span className="trend-name">{r.label}</span>
      <Diff cents={r.cents} />
      <span className="muted pva-wide">{why(r, date)}</span>
      {r.biggest.map((b, i) => (
        <Fragment key={i}>
          <span className="muted">
            {day(b.date)} · {b.label} <$ c={b.cents} />
          </span>
          {Math.abs(b.cents) >= TAG_MIN_CENTS ? <Tag id={b.id} label={b.label} /> : <span />}
        </Fragment>
      ))}
    </li>
  );
}

/** Predicted dashed, actual solid, on one scale. Hover shows a day; click, tap or arrow keys pick it for the reasons below. */
function Chart({ points, actualName, picked, last, onPick }: { points: DayPoint[]; actualName: string; picked: string; last: string; onPick: (date: string) => void }) {
  const { ref, W, phone } = useChartWidth();
  const [hover, setHover] = useState<number | null>(null);
  const H = phone ? 220 : 280;
  const PAD = phone ? { l: 4, r: 4, t: 14, b: 28 } : { l: 10, r: 10, t: 16, b: 30 };
  const lastIdx = points.findIndex((p) => p.date === last);
  const sel = points.findIndex((p) => p.date === picked);

  const values = points.flatMap((p) => (p.actualCents === null ? [p.planCents] : [p.planCents, p.actualCents]));
  const max = Math.max(...values);
  const min = Math.min(...values, 0);
  const step = [1, 2, 5].flatMap((n) => [100, 1000, 10000, 100000].map((k) => n * k * 100)).sort((a, b) => a - b).find((s) => (max - min) / s <= (phone ? 4 : 5)) ?? 1e9;
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const x = (i: number) => PAD.l + (i / (points.length - 1)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + ((top - c) / (top - bottom)) * (H - PAD.t - PAD.b);
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => bottom + i * step);
  const line = (vals: number[]) => vals.map((c, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(c).toFixed(1)}`).join("");
  const at = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    return Math.min(points.length - 1, Math.max(0, Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (points.length - 1))));
  };
  const pick = (i: number) => onPick(points[Math.min(lastIdx, Math.max(0, i))].date);
  function key(e: KeyboardEvent<SVGSVGElement>) {
    const d = { ArrowLeft: -1, ArrowRight: 1, PageUp: -7, PageDown: 7, Home: -31, End: 31 }[e.key];
    if (!d) return;
    e.preventDefault();
    pick(sel + d);
  }
  const p = points[hover ?? sel];

  return (
    <figure className="cashflow">
      <ul className="pva-key">
        <li>
          <svg viewBox="0 0 24 8" aria-hidden="true">
            <path className="pva-actual" d="M0,4H24" />
          </svg>
          {actualName}
        </li>
        <li>
          <svg viewBox="0 0 24 8" aria-hidden="true">
            <path className="pva-plan" d="M0,4H24" />
          </svg>
          Predicted
        </li>
      </ul>
      <div className="cf-plot" ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="slider"
          tabIndex={0}
          aria-label="Checking balance, predicted and actual. Arrow keys pick a day."
          aria-valuemin={1}
          aria-valuemax={lastIdx + 1}
          aria-valuenow={sel + 1}
          aria-valuetext={`${day(points[sel].date)}: predicted ${dollars(points[sel].planCents)}, actual ${dollars(points[sel].actualCents ?? 0)}`}
          onPointerMove={(e) => e.pointerType === "mouse" && setHover(at(e))}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => pick(at(e as unknown as PointerEvent<SVGSVGElement>))}
          onKeyDown={key}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? "cf-zero" : "cf-grid"} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
              <text className="cf-axis" x={W - PAD.r - 2} y={y(t) - 5} textAnchor="end">
                {dollars(t)}
              </text>
            </g>
          ))}
          {points.map((d, i) =>
            i % 7 === 0 ? (
              <text key={d.date} className="cf-axis" x={x(i)} y={H - PAD.b + 18} textAnchor={i === 0 ? "start" : i > points.length - 3 ? "end" : "middle"}>
                {day(d.date)}
              </text>
            ) : null,
          )}
          <path className="pva-plan" d={line(points.map((d) => d.planCents))} />
          <path className="pva-actual" d={line(points.slice(0, lastIdx + 1).map((d) => d.actualCents ?? 0))} />
          <line className="cf-sel" x1={x(hover ?? sel)} x2={x(hover ?? sel)} y1={PAD.t} y2={H - PAD.b} />
          <circle className="pva-plan-dot" cx={x(hover ?? sel)} cy={y(p.planCents)} r={4.5} />
          {p.actualCents !== null && <circle className="cf-sel-dot" cx={x(hover ?? sel)} cy={y(p.actualCents)} r={5} />}
        </svg>
        {hover !== null && (
          <div className={`cf-day ${x(hover) > W / 2 ? "cf-day--left" : "cf-day--right"}`}>
            <b>{day(p.date, { weekday: "short", month: "short", day: "numeric" })}</b>
            <span />
            <span className="muted">Predicted</span>
            <span className="amount">{dollars(p.planCents)}</span>
            {p.actualCents !== null && (
              <>
                <span className="muted">{actualName}</span>
                <span className="amount">{dollars(p.actualCents)}</span>
                <span className="muted">Difference</span>
                <span className="amount">{signed(p.actualCents - p.planCents)}</span>
              </>
            )}
          </div>
        )}
      </div>
    </figure>
  );
}
