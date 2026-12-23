import Link from "next/link";
import { categoryHref } from "@/lib/activity-filter";
import { formatCents } from "@/lib/money";
import type { GroupBar } from "@/lib/trends";
import type { BudgetTrends as Trends } from "@/lib/trends-db";
import type { NwsView } from "@/lib/nws-db";
import type { MonthActuals } from "@/lib/actuals";
import { ActualsCard } from "./ActualsCard";
import { MonthsCard } from "./MonthsCard";
import { NwsCard } from "./NwsCard";
import { TrendSwitch } from "./TrendSwitch";

const pct = (part: number, whole: number) => `${Math.max(0, Math.min(100, whole > 0 ? (part / whole) * 100 : 0)).toFixed(1)}%`;

/** "$2,184", dropping cents so phone labels stay short. */
const dollars = (cents: number) => formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");

const dayName = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Top of the Budget page: this month's pace, then a switch between the biggest movers and each group against its budget. */
export function BudgetTrends({ trends, budgetCents, groups, view, nws, actuals }: { trends: Trends; budgetCents: number; groups: GroupBar[]; view: string; nws: NwsView; actuals: MonthActuals[] }) {
  const { pace, asOf } = trends;
  const ahead = pace.spentCents - pace.usualByCents;
  const scale = Math.max(budgetCents, pace.spentCents, pace.usualByCents);
  const tone = pace.months === 0 ? "" : ahead > Math.max(2500, pace.usualByCents * 0.1) ? "warn" : ahead < 0 ? "good" : "";
  const biggest = Math.max(1, ...trends.movers.map((m) => Math.abs(m.diffCents)));
  const moversCard = trends.movers.length ? (
    <section className="card trend-movers" aria-labelledby="movers-title">
          <h2 id="movers-title">Biggest changes vs usual</h2>
          <p className="muted">This month so far against what you usually spend by day {Number(asOf.slice(8, 10))}, from your last {pace.months} whole month{pace.months === 1 ? "" : "s"}. Bills are left out; Home watches those.</p>
          <ul className="trend-list">
            {trends.movers.map((m) => {
              const up = m.diffCents > 0;
              const w = pct(Math.abs(m.diffCents), biggest);
              return (
                <li key={m.category}>
                  <Link href={categoryHref(m.category)} className="trend-row">
                    <span className="trend-name">{m.category}</span>
                    <span className={`budget-amount trend-diff trend-${up ? "up" : "down"}`}>
                      {up ? "+" : "−"}
                      {dollars(Math.abs(m.diffCents))}
                    </span>
                    <span className="trend-bars" aria-hidden="true">
                      <span className="trend-half trend-half--l">{!up && <i style={{ width: w }} />}</span>
                      <span className="trend-half trend-half--r">{up && <i style={{ width: w }} />}</span>
                    </span>
                    <span className="muted trend-sub">
                      <span className="budget-amount">{dollars(m.spentCents)}</span> vs usual <span className="budget-amount">{dollars(m.usualByCents)}</span>
                      {m.pct === null ? " · new" : ` · ${up ? "+" : ""}${m.pct}%`}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
  ) : (
    <section className="card">
      <p className="muted">{pace.months ? "No category is far from its usual so far this month." : "Once a whole month is imported, the biggest changes show here."}</p>
    </section>
  );

  return (
    <>
      <section className="card trend-pace" aria-labelledby="pace-title">
        <p className="muted trend-label" id="pace-title">
          Spent this month, through {dayName(asOf)}
        </p>
        <p className="trend-big amount budget-amount">{dollars(pace.spentCents)}</p>
        <p className="muted">
          of <span className="budget-amount">{dollars(budgetCents)}</span> budget a month
        </p>
        {pace.months > 0 ? (
          <>
            <div className="trend-meter" role="img" aria-label={`Spent ${dollars(pace.spentCents)}; usually ${dollars(pace.usualByCents)} by now`}>
              <i className={`trend-fill trend-fill--${tone || "ok"}`} style={{ width: pct(pace.spentCents, scale) }} />
              <b className="trend-mark" style={{ left: pct(pace.usualByCents, scale) }} />
            </div>
            <p className="trend-legend">
              <span>
                {Math.abs(ahead) < 500 ? (
                  "Right on your usual pace"
                ) : (
                  <>
                    <span className={`budget-amount trend-${ahead > 0 ? "up" : "down"}`}>{dollars(Math.abs(ahead))}</span> {ahead > 0 ? "more" : "less"} than usual by now
                  </>
                )}
              </span>
              <span className="muted">| = usual by today</span>
            </p>
          </>
        ) : (
          <p className="muted">Once a whole month is imported, this compares against your usual.</p>
        )}
      </section>

      <TrendSwitch
        initial={view}
        views={[
          { key: "movers", label: "Changes", body: moversCard },
          { key: "groups", label: "Groups", body: <GroupsCard groups={groups} months={pace.months} /> },
          { key: "months", label: "Over time", body: <MonthsCard months={trends.months} /> },
          { key: "nws", label: "Needs/Wants", body: <NwsCard view={nws} /> },
          { key: "actuals", label: "Forecast vs actual", body: <ActualsCard months={actuals} /> },
        ]}
      />
    </>
  );
}

/** B: each category group, filled to what it has spent against its monthly budget, with a mark at its usual by today. */
function GroupsCard({ groups, months }: { groups: GroupBar[]; months: number }) {
  if (!groups.length) return null;
  return (
    <section className="card trend-groups" aria-labelledby="groups-title">
      <h2 id="groups-title">Each group vs its budget</h2>
      <ul className="trend-list">
        {groups.map((g) => {
          const scale = Math.max(g.budgetCents, g.spentCents, g.usualByCents, 1);
          return (
            <li key={g.name} className="trend-group">
              <span className="trend-name">{g.name}</span>
              <span className="trend-of">
                <span className={`budget-amount${g.tone === "over" ? " trend-up" : ""}`}>{dollars(g.spentCents)}</span>
                <span className="muted"> / {dollars(g.budgetCents)}</span>
              </span>
              <span className="trend-meter trend-meter--sm" aria-hidden="true">
                <i className={`trend-fill trend-fill--${g.tone}`} style={{ width: pct(g.spentCents, scale) }} />
                {months > 0 && <b className="trend-mark" style={{ left: pct(g.usualByCents, scale) }} />}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="trend-key muted">
        <span><i className="trend-dot trend-fill--ok" />on track</span>
        <span><i className="trend-dot trend-fill--ahead" />ahead of usual</span>
        <span><i className="trend-dot trend-fill--over" />over budget</span>
        {months > 0 && <span>| = usual by today</span>}
      </p>
    </section>
  );
}
