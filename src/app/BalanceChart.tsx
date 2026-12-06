"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import type { BalancePoint } from "@/lib/balance-history";
import { formatCents } from "@/lib/money";
import { useChartWidth } from "@/lib/use-chart-width";

const H_FULL = 220;
/** A shorter chart for panels that sit under the main one. */
const H_COMPACT = 150;
const PAD_WIDE = { l: 10, r: 10, t: 22, b: 30 };
const PAD_PHONE = { l: 4, r: 4, t: 22, b: 28 };

const short = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const day = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

/** One account's balance over time: history solid, the projection dashed. Hover or tap a day for its rows. */
export function BalanceChart({ points, label, projection, compact = false }: { points: BalancePoint[]; label: string; projection: string; compact?: boolean }) {
  const { ref, W, phone } = useChartWidth();
  const H = phone ? (compact ? 160 : 200) : compact ? H_COMPACT : H_FULL;
  const PAD = phone ? PAD_PHONE : PAD_WIDE;
  const todayIdx = Math.max(0, points.findLastIndex((p) => !p.future));
  const [sel, setSel] = useState(todayIdx);
  // The day's box floats over the chart while you point at it, so the page never changes length.
  const [active, setActive] = useState(false);
  if (points.length < 2) return null;

  const values = points.map((p) => p.cents);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  // About five gridlines in round steps.
  const step = [1, 2, 5].flatMap((n) => [100, 1000, 10000, 100000, 1000000].map((m) => n * m * 100)).sort((a, b) => a - b).find((s) => (max - min) / s <= (phone ? 3 : 5)) ?? 1e9;
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const x = (i: number) => PAD.l + (i / (points.length - 1)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + ((top - c) / (top - bottom)) * (H - PAD.t - PAD.b);
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => bottom + i * step);
  const path = (from: number, to: number) => points.slice(from, to + 1).map((p, i) => `${i ? "L" : "M"}${x(from + i).toFixed(1)},${y(p.cents).toFixed(1)}`).join("");
  const months = points.flatMap((p, i) => (p.date.endsWith("-01") ? [i] : []));
  const labelEvery = Math.ceil(months.length / (phone ? Math.max(3, Math.floor(W / 60)) : 12));

  function pick(e: PointerEvent<SVGSVGElement>) {
    setActive(true);
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setSel(Math.min(points.length - 1, Math.max(0, Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (points.length - 1)))));
  }
  function key(e: KeyboardEvent<SVGSVGElement>) {
    const d = { ArrowLeft: -1, ArrowRight: 1, PageUp: -30, PageDown: 30, Home: -points.length, End: points.length }[e.key];
    if (!d) return;
    e.preventDefault();
    setActive(true);
    setSel((s) => Math.min(points.length - 1, Math.max(0, s + d)));
  }

  const p = points[sel];
  return (
    <figure className="cashflow bal-chart">
      <div className="cf-plot" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label} from ${day(points[0].date, { month: "short", year: "numeric" })}, ${projection}`}
        tabIndex={0}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(false)}
        onKeyDown={key}
        onBlur={() => setActive(false)}
      >
        {todayIdx > 0 && <rect className="cf-pastbg" x={PAD.l} y={PAD.t} width={x(todayIdx) - PAD.l} height={H - PAD.t - PAD.b} />}
        {ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? "cf-zero" : "cf-grid"} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="cf-axis" x={W - PAD.r - 2} y={y(t) - 5} textAnchor="end">
              {phone && Math.abs(t) >= 100000 ? `${t < 0 ? "-" : ""}$${Math.round(Math.abs(t) / 100000)}k` : short(t)}
            </text>
          </g>
        ))}
        {months.map((i, n) => (
          <g key={i}>
            <line className="cf-month" x1={x(i)} x2={x(i)} y1={PAD.t} y2={H - PAD.b} />
            {n % labelEvery === 0 && (
              <text className="cf-axis" x={Math.min(x(i) + 3, W - 44)} y={H - PAD.b + 18}>
                {day(points[i].date, { month: "short" })}
                {points[i].date.slice(5, 7) === "01" ? ` '${points[i].date.slice(2, 4)}` : ""}
              </text>
            )}
          </g>
        ))}
        <path className="cf-past" d={path(0, todayIdx)} />
        {todayIdx < points.length - 1 && <path className="bal-future" d={path(todayIdx, points.length - 1)} />}
        <line className="cf-today" x1={x(todayIdx)} x2={x(todayIdx)} y1={PAD.t - 6} y2={H - PAD.b} />
        <text className="cf-today-label" x={x(todayIdx)} y={PAD.t - 9} textAnchor="middle">
          Today
        </text>
        <line className="cf-sel" x1={x(sel)} x2={x(sel)} y1={PAD.t} y2={H - PAD.b} />
        <circle className="cf-sel-dot" cx={x(sel)} cy={y(p.cents)} r={5} />
      </svg>
      <div className={`cf-day ${x(sel) > W / 2 ? "cf-day--left" : "cf-day--right"}${active ? "" : " cf-day--idle"}`} aria-live="polite">
        <div className="cf-day-head">
          <b>{day(p.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</b>
          <span className="muted">{p.future ? "projected" : label}</span>
          <span className="amount">{formatCents(p.cents)}</span>
        </div>
        {p.items.length > 0 && (
          <ul className="cf-items">
            {p.items.map((it, i) => (
              <li key={i}>
                <span>{it.label}</span>
                <span />
                <span className="amount">{formatCents(it.cents)}</span>
              </li>
            ))}
          </ul>
        )}
        {p.future && <p className="muted">{projection}</p>}
      </div>
      </div>
    </figure>
  );
}
