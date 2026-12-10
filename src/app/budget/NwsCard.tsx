import Link from "next/link";
import { formatCents } from "@/lib/money";
import { BUCKETS, savedCents, share, type NwsMonth } from "@/lib/nws";
import type { NwsView } from "@/lib/nws-db";
import { setNwsTargets } from "./actions";

const dollars = (cents: number) => formatCents(Math.round(cents / 100) * 100).replace(/\.00$/, "");
const monthName = (m: NwsMonth, current: boolean) =>
  new Date(`${m.month}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }) + (current ? " so far" : "");

/** Where take-home pay went: Needs, Wants and Savings & debt against targets like 50/30/20, for last month and this month so far. */
export function NwsCard({ view }: { view: NwsView }) {
  const { targets } = view;
  return (
    <section className="card nws" aria-labelledby="nws-title">
      <h2 id="nws-title">Needs, wants and savings</h2>
      <p className="muted">
        Share of take-home pay, against your {targets.need}/{targets.want}/{targets.save} target. Savings &amp; debt is what went to debt categories plus
        whatever pay was left over.
      </p>
      {view.months.map((m, i) => {
        const parts = [
          { key: "need", cents: m.needCents },
          { key: "want", cents: m.wantCents },
          { key: "save", cents: savedCents(m) },
        ] as const;
        const scale = Math.max(m.incomeCents, m.needCents + m.wantCents + m.saveSpentCents + m.unsortedCents, 1);
        return (
          <div key={m.month} className="nws-month">
            <h3 className="budget-sub">
              {monthName(m, i === view.months.length - 1)} · <span className="muted">pay</span> <span className="budget-amount">{dollars(m.incomeCents)}</span>
            </h3>
            <div className="nws-bar" aria-hidden="true">
              <i className="nws-need" style={{ width: `${(m.needCents / scale) * 100}%` }} />
              <i className="nws-want" style={{ width: `${(m.wantCents / scale) * 100}%` }} />
              <i className="nws-save" style={{ width: `${(savedCents(m) / scale) * 100}%` }} />
              {m.unsortedCents > 0 && <i className="nws-none" style={{ width: `${(m.unsortedCents / scale) * 100}%` }} />}
            </div>
            <ul className="nws-rows">
              {parts.map((p) => {
                const pct = share(p.cents, m.incomeCents);
                const target = targets[p.key];
                // Needs and wants should stay under target; savings should reach it.
                const off = pct === null ? false : p.key === "save" ? pct < target : pct > target;
                return (
                  <li key={p.key}>
                    <span className={`trend-dot nws-${p.key}`} />
                    <span>{BUCKETS.find((b) => b.key === p.key)!.label}</span>
                    <span className="budget-amount">{dollars(p.cents)}</span>
                    <span className={off ? "trend-up" : "muted"}>{pct === null ? "—" : `${pct}%`}</span>
                    <span className="muted">of {target}%</span>
                  </li>
                );
              })}
              {m.unsortedCents > 0 && (
                <li>
                  <span className="trend-dot nws-none" />
                  <span>Not sorted</span>
                  <span className="budget-amount">{dollars(m.unsortedCents)}</span>
                  <span className="muted">{share(m.unsortedCents, m.incomeCents) ?? "—"}%</span>
                  <span />
                </li>
              )}
              {m.leftCents < 0 && (
                <li className="warn">
                  <span />
                  <span>Spent more than pay by</span>
                  <span className="budget-amount">{dollars(-m.leftCents)}</span>
                  <span />
                  <span />
                </li>
              )}
            </ul>
          </div>
        );
      })}
      {view.unsorted.length > 0 && (
        <p className="muted">
          Not sorted yet: {view.unsorted.join(", ")}. Pick Need, Want or Savings for each in <Link href="/settings/categories">Settings › Categories</Link> (Edit).
        </p>
      )}
      <details className="safe-math">
        <summary>Change the target</summary>
        <form action={setNwsTargets} className="card-plan nws-targets">
          {BUCKETS.map((b) => (
            <label key={b.key}>
              <span className="muted">{b.label} %</span>
              <input name={b.key} inputMode="numeric" defaultValue={targets[b.key]} aria-label={`${b.label} percent`} />
            </label>
          ))}
          <button className="button button--primary">Save</button>
        </form>
        <p className="muted">The three must add up to 100. Which category counts as what is set in <Link href="/settings/categories">Settings › Categories</Link>.</p>
      </details>
    </section>
  );
}
