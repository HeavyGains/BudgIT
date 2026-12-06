"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { BIG_BILL } from "@/lib/forecast";
import { formatCents } from "@/lib/money";
import { useChartWidth } from "@/lib/use-chart-width";

export type ChartItem = {
  label: string;
  /** Signed cents; null for a marker with no amount, like the card's due date. */
  cents: number | null;
  kind: "pay" | "bill" | "budget" | "card-bill" | "card-due" | "posted" | "posted-card";
};

export type ChartPoint = {
  date: string;
  cents: number;
  lowCents: number;
  highCents: number;
  /** Today and later are forecast; earlier days are what happened. */
  future: boolean;
  items: ChartItem[];
};

const PAD_WIDE = { l: 56, r: 8, t: 22, b: 36 };
const PAD_PHONE = { l: 46, r: 6, t: 22, b: 34 };
const THOUSAND = 100000;

const short = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;
const day = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

const KIND_LABEL: Record<ChartItem["kind"], string> = {
  pay: "Income",
  bill: "Bill",
  budget: "Budget",
  "card-bill": "Bill on card",
  "card-due": "Card due",
  posted: "Posted",
  "posted-card": "Posted on card",
};

/**
 * Checking's balance: the last month as it happened, then the forecast
 * with its likely range. Paychecks, big bills, card due dates and budget
 * days are marked. Hovering previews a day in a small floating box; clicking
 * or tapping a day slides its full list open below the chart, pushing the
 * panels underneath down. Click the same day again (or Close) to fold it.
 */
export function CashflowChart({ points, bufferCents, dailyBudgets }: { points: ChartPoint[]; bufferCents: number; dailyBudgets: { label: string; cents: number }[] }) {
  const { ref, W, phone } = useChartWidth();
  const H = phone ? 250 : 300;
  const PAD = phone ? PAD_PHONE : PAD_WIDE;
  const todayIndex = Math.max(0, points.findIndex((p) => p.future));
  // Day under the mouse (floating preview), and the day opened below the chart.
  const [hover, setHover] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  // Remember the last opened day so the panel keeps its content while it folds away.
  const [shown, setShown] = useState(todayIndex);
  const swap = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (swap.current) clearTimeout(swap.current); }, []);
  const sel = hover ?? open ?? todayIndex;
  // The axis runs in whole $1,000 steps (wider steps if the range is huge).
  const top = Math.ceil(Math.max(...points.map((p) => p.highCents), bufferCents) / THOUSAND) * THOUSAND;
  const bottom = Math.floor(Math.min(...points.map((p) => p.lowCents), bufferCents, 0) / THOUSAND) * THOUSAND;
  const step = [1, 2, 5, 10, 20, 50].map((n) => n * THOUSAND).find((s) => (top - bottom) / s <= (phone ? 6 : 16)) ?? 100 * THOUSAND;
  const ticks = Array.from({ length: Math.floor((top - bottom) / step) + 1 }, (_, i) => bottom + i * step);
  const span = top - bottom || 1;
  const x = (i: number) => PAD.l + (i / (points.length - 1)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + ((top - c) / span) * (H - PAD.t - PAD.b);
  const path = (list: number[], from: number) => list.map((c, i) => `${i ? "L" : "M"}${x(from + i).toFixed(1)} ${y(c).toFixed(1)}`).join(" ");
  const past = points.slice(0, todayIndex + 1).map((p) => p.cents);
  const ahead = points.slice(todayIndex);
  const band = path(ahead.map((p) => p.highCents), todayIndex) + ahead.map((p, i) => `L${x(points.length - 1 - i).toFixed(1)} ${y(ahead[ahead.length - 1 - i].lowCents).toFixed(1)}`).join(" ") + "Z";
  const months = points.flatMap((p, i) => (p.date.endsWith("-01") ? [{ i, label: day(p.date, { month: "short" }) }] : []));
  // Weeks start on Sunday.
  const weeks = points.flatMap((p, i) => (new Date(`${p.date}T12:00:00Z`).getUTCDay() === 0 ? [{ i, label: String(Number(p.date.slice(8))) }] : []));
  // On a phone the Sunday numbers crowd together, so only every other one is labeled.
  const weekEvery = ((W - PAD.l - PAD.r) / Math.max(1, points.length - 1)) * 7 < 24 ? 2 : 1;
  const base = H - PAD.b;
  // Highest and lowest expected balance ahead, labeled on the line.
  const extremes = ahead.length > 1
    ? (() => {
        let hi = todayIndex, lo = todayIndex;
        ahead.forEach((a, k) => {
          if (a.cents > points[hi].cents) hi = todayIndex + k;
          if (a.cents < points[lo].cents) lo = todayIndex + k;
        });
        return hi === lo ? [] : [{ i: hi, cls: "cf-hi", above: true }, { i: lo, cls: "cf-lo", above: false }];
      })()
    : [];
  const p = points[sel];
  const clamp = (i: number) => Math.min(points.length - 1, Math.max(0, i));

  function indexAt(e: { clientX: number; currentTarget: Element }) {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * W;
    return clamp(Math.round(((at - PAD.l) / (W - PAD.l - PAD.r)) * (points.length - 1)));
  }
  function openDay(i: number | null) {
    const wasOpen = open !== null;
    setOpen(i);
    if (i === null) return;
    // Switching days while the list is open waits a moment and then fades the
    // new day in, so dragging across days doesn't flicker the list.
    if (swap.current) clearTimeout(swap.current);
    if (wasOpen) swap.current = setTimeout(() => setShown(i), 220);
    else setShown(i);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType === "mouse") setHover(indexAt(e));
    // Dragging a finger along the chart walks the open list day by day.
    else if (e.buttons && open !== null) openDay(indexAt(e));
  }
  function click(e: MouseEvent<SVGSVGElement>) {
    const i = indexAt(e);
    setHover(null);
    openDay(open === i ? null : i);
  }
  function key(e: KeyboardEvent<SVGSVGElement>) {
    if (e.key === "Escape") return openDay(null);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return openDay(open === null ? todayIndex : null);
    }
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -points.length, End: points.length }[e.key];
    if (!step) return;
    e.preventDefault();
    setHover(null);
    openDay(clamp((open ?? todayIndex) + step));
  }

  return (
    <figure className="cashflow">
      <div className="cf-plot" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label="Checking balance by day"
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={sel}
        aria-valuetext={`${day(p.date, { weekday: "short", month: "short", day: "numeric" })}: ${formatCents(p.cents)}`}
        aria-controls="cf-open"
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onClick={click}
        onKeyDown={key}
      >
        {!phone && points.map((_, i) => (
          <line key={`d${i}`} className="cf-tick" x1={x(i)} x2={x(i)} y1={base} y2={base + 3} />
        ))}
        {weeks.map((w, n) => (
          <g key={`w${w.i}`}>
            <line className="cf-week" x1={x(w.i)} x2={x(w.i)} y1={PAD.t} y2={base + 5} />
            {n % weekEvery === 0 && (
              <text className="cf-label cf-label--small" x={x(w.i)} y={base + 15} textAnchor="middle">
                {w.label}
              </text>
            )}
          </g>
        ))}
        {months.map((m) => (
          <line key={`m${m.i}`} className="cf-month" x1={x(m.i)} x2={x(m.i)} y1={PAD.t} y2={base + 5} />
        ))}
        <rect className="cf-pastbg" x={PAD.l} y={PAD.t} width={Math.max(0, x(todayIndex) - PAD.l)} height={base - PAD.t} />
        {ticks.map((t) => (
          <g key={`y${t}`}>
            <line className={t === 0 ? "cf-zero" : "cf-grid"} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="cf-label" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">
              {t < 0 ? "-" : ""}{phone && Math.abs(t) >= THOUSAND ? `$${Math.abs(t) / THOUSAND}k` : `$${(Math.abs(t) / 100).toLocaleString("en-US")}`}
            </text>
          </g>
        ))}
        {bottom < 0 && <line className="cf-zero" x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} />}
        <path className="cf-band" d={band} />
        <line className="cf-buffer" x1={PAD.l} x2={W - PAD.r} y1={y(bufferCents)} y2={y(bufferCents)} />
        <line className="cf-today" x1={x(todayIndex)} x2={x(todayIndex)} y1={PAD.t - 4} y2={base} />
        <text className="cf-today-label" x={x(todayIndex)} y={PAD.t - 8} textAnchor="middle">
          Today
        </text>
        {points.map((pt, i) =>
          pt.items.some((it) => it.kind === "card-due") ? <line key={`due${i}`} className="cf-due" x1={x(i)} x2={x(i)} y1={PAD.t} y2={H - PAD.b} /> : null,
        )}
        <path className="cf-past" d={path(past, 0)} />
        <path className="cf-line" d={path(ahead.map((a) => a.cents), todayIndex)} />
        {points.map((pt, i) => {
          const kinds = new Set(pt.items.filter((it) => it.kind !== "posted" || Math.abs(it.cents ?? 0) >= BIG_BILL).map((it) => (it.kind === "bill" && Math.abs(it.cents ?? 0) < BIG_BILL ? "small" : it.kind)));
          const cls = kinds.has("pay") ? "cf-dot cf-dot--pay" : kinds.has("bill") ? "cf-dot cf-dot--bill" : kinds.has("posted") ? "cf-dot cf-dot--posted" : kinds.has("budget") ? "cf-dot cf-dot--budget" : null;
          return cls ? <circle key={i} className={cls} cx={x(i)} cy={y(pt.cents)} r={kinds.has("budget") && kinds.size === 1 ? 2.5 : 4} /> : null;
        })}
        {months.map((m) => (
          <text key={m.i} className="cf-label" x={Math.min(x(m.i) + 3, W - 26)} y={H - 4}>
            {m.label}
          </text>
        ))}
        <text className="cf-label" x={phone ? W - PAD.r - 4 : PAD.l + 4} y={y(bufferCents) - 4} textAnchor={phone ? "end" : "start"}>
          Buffer {short(bufferCents)}
        </text>
        {extremes.map((m) => {
          const cx = x(m.i);
          const cy = y(points[m.i].cents);
          // Labels grow on phones, so keep them inside the chart by anchoring toward the middle.
          const anchor = cx > W * 0.62 ? "end" : cx < W * 0.38 ? "start" : "middle";
          return (
            <g key={m.cls} className={m.cls}>
              <circle className="cf-ext-dot" cx={cx} cy={cy} r={4} />
              <text className="cf-ext" x={cx} y={m.above ? Math.max(PAD.t + 26, cy - 8) : Math.min(base - 30, cy + 8)} dominantBaseline={m.above ? "auto" : "hanging"} textAnchor={anchor}>
                {m.above ? "High" : "Low"} {short(points[m.i].cents)} · {day(points[m.i].date, { month: "numeric", day: "numeric" })}
              </text>
            </g>
          );
        })}
        <line className="cf-sel" x1={x(sel)} x2={x(sel)} y1={PAD.t} y2={H - PAD.b} />
        <circle className="cf-sel-dot" cx={x(sel)} cy={y(p.cents)} r={5} />
      </svg>
      {hover !== null && hover !== open && (
        <div className={`cf-day cf-day--float ${x(hover) > W / 2 ? "cf-day--left" : "cf-day--right"}`} aria-hidden="true">
          <DayDetails p={points[hover]} isToday={hover === todayIndex} afterToday={hover > todayIndex} dailyBudgets={dailyBudgets} />
          <p className="muted cf-hint">Click to open the full list below</p>
        </div>
      )}
      </div>
      <div id="cf-open" className={`cf-open${open !== null ? " cf-open--on" : ""}`} aria-live="polite" inert={open === null}>
        <div className="cf-open-inner">
          <div className="cf-day cf-day--open" key={shown}>
            <DayDetails p={points[shown]} isToday={shown === todayIndex} afterToday={shown > todayIndex} dailyBudgets={dailyBudgets} onClose={() => openDay(null)} />
          </div>
        </div>
      </div>
      <ul className="cf-key muted" aria-hidden="true">
        <li><i className="cf-dot--pay" /> Paycheck</li>
        <li><i className="cf-dot--bill" /> Bill or charge $300+</li>
        <li><i className="cf-dot--budget" /> Budget day</li>
        <li><i className="cf-key-due" /> Card due</li>
        <li>Small numbers: each Sunday</li>
      </ul>

    </figure>
  );
}

function DayDetails({ p, isToday, afterToday, dailyBudgets, onClose }: { p: ChartPoint; isToday: boolean; afterToday: boolean; dailyBudgets: { label: string; cents: number }[]; onClose?: () => void }) {
  const moved = p.items.reduce((t, it) => t + (it.kind === "posted" ? (it.cents ?? 0) : 0), 0);
  return (
    <>
      <div className="cf-day-head">
        <strong>{day(p.date, { weekday: "short", month: "short", day: "numeric" })}</strong>
        <span className="muted">{p.future ? (isToday ? "Today" : "Forecast") : "What happened"}</span>
        <span className="amount">{formatCents(p.cents)}</span>
        {onClose && (
          <button type="button" className="cf-close" onClick={onClose} aria-label="Close day list">
            ×
          </button>
        )}
      </div>
      {p.future && p.highCents !== p.lowCents && (
        <p className="muted">
          Likely {formatCents(p.lowCents)} to {formatCents(p.highCents)}
        </p>
      )}
      {p.items.length ? (
        <ul className="cf-items">
          {p.items.map((it, i) => (
            <li key={i}>
              <span title={it.label}>{it.label}</span>
              <span className="muted">{KIND_LABEL[it.kind]}</span>
              {it.cents === null ? <span /> : <span className={`amount ${it.cents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(it.cents)}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{p.future ? "No bills or paychecks." : "Nothing posted."}</p>
      )}
      {p.future && afterToday && dailyBudgets.length > 0 && (
        <p className="muted">
          Plus everyday budgets: <span className="amount amount--out">{formatCents(dailyBudgets.reduce((t, d) => t + d.cents, 0))}</span> a day
        </p>
      )}
      {!p.future && p.items.length > 1 && <p className="muted">Checking moved {formatCents(moved)} this day.</p>}
    </>
  );
}
