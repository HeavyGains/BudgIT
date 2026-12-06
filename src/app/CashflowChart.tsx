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

const PAD_WIDE = { l: 10, r: 10, t: 26, b: 8 };
const PAD_PHONE = { l: 8, r: 4, t: 24, b: 6 };
/** The strip under the line that holds paycheck, bill and card marks plus dates. */
const LANE_WIDE = 58;
const LANE_PHONE = 50;
const THOUSAND = 100000;
const RANGES = [30, 60, 90] as const;

const short = (cents: number) => `${cents < 0 ? "-" : ""}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const axis = (cents: number) => (cents === 0 ? "$0" : Math.abs(cents) >= THOUSAND ? `${cents < 0 ? "-" : ""}$${Math.abs(cents) / THOUSAND}k` : short(cents));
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

type Mark = "pay" | "card" | "due" | "bill";

/** The one mark a day gets in the lane: paycheck first, then a card payment, a big bill, the card's due date. */
function markOf(items: ChartItem[]): Mark | null {
  const big = (it: ChartItem) => Math.abs(it.cents ?? 0) >= BIG_BILL;
  if (items.some((it) => it.kind === "pay")) return "pay";
  if (items.some((it) => it.kind === "bill" && /^card payment/i.test(it.label))) return "card";
  if (items.some((it) => (it.kind === "bill" || it.kind === "posted") && big(it))) return "bill";
  if (items.some((it) => it.kind === "card-due")) return "due";
  return null;
}

function MarkIcon({ mark, cx, cy, r = 6 }: { mark: Mark; cx: number; cy: number; r?: number }) {
  if (mark === "pay")
    return (
      <g className="cf-mark cf-mark--pay">
        <circle cx={cx} cy={cy} r={r} />
        <path d={`M${cx - r / 2} ${cy + r / 6}L${cx} ${cy - r / 2}L${cx + r / 2} ${cy + r / 6}`} className="cf-mark-ink" />
      </g>
    );
  if (mark === "bill") return <rect className="cf-mark cf-mark--bill" x={cx - r + 0.5} y={cy - r + 0.5} width={2 * r - 1} height={2 * r - 1} rx={2.5} />;
  const d = `M${cx} ${cy - r - 1}L${cx + r + 1} ${cy}L${cx} ${cy + r + 1}L${cx - r - 1} ${cy}Z`;
  return <path className={`cf-mark cf-mark--${mark}`} d={d} />;
}

/**
 * Checking's balance: the numbers that matter on top (today, the lowest
 * point ahead, safe to pay), then a quiet chart. Gridline amounts sit inside
 * the chart on the right, paychecks, big bills and card payments get their own
 * lane under the line, and 30/60/90 day chips set how far ahead it looks.
 * Phones start at today; wider screens also show the last month as it happened.
 * Hovering previews a day in a small floating box; clicking or tapping a day
 * slides its full list open below the chart. Click the same day again (or
 * Close) to fold it.
 */
export function CashflowChart({ points, bufferCents, dailyBudgets, safeCents, safeNote }: { points: ChartPoint[]; bufferCents: number; dailyBudgets: { label: string; cents: number }[]; safeCents: number; safeNote: string }) {
  const { ref, W, phone } = useChartWidth();
  const PAD = phone ? PAD_PHONE : PAD_WIDE;
  const LANE = phone ? LANE_PHONE : LANE_WIDE;
  const H = (phone ? 210 : 290) + LANE;
  const todayIndex = Math.max(0, points.findIndex((p) => p.future));
  const [range, setRange] = useState<(typeof RANGES)[number]>(90);
  // The days drawn: from today on a phone (or the last month on wider screens) out to the chosen range.
  const from = phone ? todayIndex : 0;
  const to = Math.min(points.length - 1, todayIndex + range);
  const clamp = (i: number) => Math.min(to, Math.max(from, i));
  // Day under the mouse (floating preview), and the day opened below the chart.
  const [hover, setHover] = useState<number | null>(null);
  const [openAt, setOpen] = useState<number | null>(null);
  const open = openAt === null ? null : clamp(openAt);
  // Remember the last opened day so the panel keeps its content while it folds away.
  const [shown, setShown] = useState(todayIndex);
  const swap = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (swap.current) clearTimeout(swap.current); }, []);
  const sel = clamp(hover ?? open ?? todayIndex);
  const view = points.slice(from, to + 1);
  const ahead = points.slice(todayIndex, to + 1);
  const lowest = ahead.reduce((lo, a, k) => (a.cents < points[lo].cents ? todayIndex + k : lo), todayIndex);
  // Gridlines in round steps, few enough that each amount reads at full size.
  const top = Math.max(...view.map((p) => p.highCents), bufferCents, THOUSAND);
  const bottom = Math.min(...view.map((p) => p.lowCents), 0);
  const step = [1, 2, 5, 10, 20, 50].map((n) => n * THOUSAND).find((s) => (top - bottom) / s <= (phone ? 3 : 5)) ?? 100 * THOUSAND;
  const hi = Math.ceil(top / step) * step;
  const lo = Math.floor(bottom / step) * step;
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const span = hi - lo || 1;
  const base = H - LANE;
  const x = (i: number) => PAD.l + ((i - from) / Math.max(1, to - from)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + ((hi - c) / span) * (base - PAD.b - PAD.t);
  const path = (list: number[], at: number) => list.map((c, i) => `${i ? "L" : "M"}${x(at + i).toFixed(1)} ${y(c).toFixed(1)}`).join(" ");
  const past = points.slice(from, todayIndex + 1).map((p) => p.cents);
  const band = path(ahead.map((p) => p.highCents), todayIndex) + ahead.map((_, i) => `L${x(to - i).toFixed(1)} ${y(ahead[ahead.length - 1 - i].lowCents).toFixed(1)}`).join(" ") + "Z";
  const months = view.flatMap((p, k) => (p.date.endsWith("-01") ? [from + k] : []));
  const laneY = base + 14;
  const p = points[sel];

  function indexAt(e: { clientX: number; currentTarget: Element }) {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * W;
    return clamp(from + Math.round(((at - PAD.l) / (W - PAD.l - PAD.r)) * (to - from)));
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
    <figure className={`cashflow${phone ? "" : " cashflow--wide"}`}>
      <div className="cf-stats">
        <p>
          <span className="muted">Today</span>
          <span className="amount">{short(points[todayIndex].cents)}</span>
          <span className="muted">checking</span>
        </p>
        <p>
          <span className="muted">Lowest ahead</span>
          <span className={`amount${points[lowest].cents < bufferCents ? " amount--warn" : ""}`}>{short(points[lowest].cents)}</span>
          <span className="muted">{day(points[lowest].date, { month: "short", day: "numeric" })}</span>
        </p>
        <p>
          <span className="muted">Safe to pay</span>
          <span className="amount amount--safe">{short(safeCents)}</span>
          <span className="muted">{safeNote}</span>
        </p>
      </div>
      <div className="cf-ranges" role="group" aria-label="How far ahead">
        {RANGES.map((r) => (
          <button key={r} type="button" className="cf-range" aria-pressed={range === r} onClick={() => setRange(r)}>
            {r} days
          </button>
        ))}
      </div>
      <p className="cf-readout" aria-hidden="true">
        <strong>{day(p.date, { weekday: "short", month: "short", day: "numeric" })}</strong>
        <span className="muted">{sel === todayIndex ? "Today" : p.future ? "Forecast" : "What happened"}</span>
        <span className="amount">{formatCents(p.cents)}</span>
      </p>
      <div className="cf-plot" ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        tabIndex={0}
        aria-label="Checking balance by day"
        aria-valuemin={from}
        aria-valuemax={to}
        aria-valuenow={sel}
        aria-valuetext={`${day(p.date, { weekday: "short", month: "short", day: "numeric" })}: ${formatCents(p.cents)}`}
        aria-controls="cf-open"
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onClick={click}
        onKeyDown={key}
      >
        {from < todayIndex && <rect className="cf-pastbg" x={x(from)} y={PAD.t} width={Math.max(0, x(todayIndex) - x(from))} height={base - PAD.b - PAD.t} />}
        {bufferCents > lo && <rect className="cf-bufferzone" x={PAD.l} y={y(bufferCents)} width={W - PAD.l - PAD.r} height={Math.max(0, y(Math.max(lo, 0)) - y(bufferCents))} />}
        {ticks.map((t) => (
          <line key={`g${t}`} className={t === 0 ? "cf-zero" : "cf-grid"} x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
        ))}
        {months.map((i) => (
          <line key={`m${i}`} className="cf-month" x1={x(i)} x2={x(i)} y1={PAD.t} y2={base + 26} />
        ))}
        <path className="cf-band" d={band} />
        <line className="cf-today" x1={x(todayIndex)} x2={x(todayIndex)} y1={PAD.t - 4} y2={base - PAD.b} />
        <text className="cf-today-label" x={x(todayIndex)} y={PAD.t - 8} textAnchor={todayIndex - from < 3 ? "start" : "middle"}>
          Today
        </text>
        {past.length > 1 && <path className="cf-past" d={path(past, from)} />}
        <path className="cf-line" d={path(ahead.map((a) => a.cents), todayIndex)} />
        {ticks.map((t) => (
          <text key={`y${t}`} className="cf-axis" x={W - PAD.r - 2} y={y(t) - 5} textAnchor="end">
            {axis(t)}
          </text>
        ))}
        {bufferCents > lo && (
          <text className="cf-axis cf-axis--buffer" x={PAD.l + 4} y={y(bufferCents) - 5}>
            Buffer {short(bufferCents)}
          </text>
        )}
        <circle className="cf-lo-dot" cx={x(lowest)} cy={y(points[lowest].cents)} r={4.5} />
        <line className="cf-lane" x1={PAD.l} x2={W - PAD.r} y1={base + 26} y2={base + 26} />
        {view.map((pt, k) => {
          const mark = markOf(pt.items);
          return mark ? <MarkIcon key={`k${k}`} mark={mark} cx={x(from + k)} cy={laneY} r={phone ? 5.5 : 7} /> : null;
        })}
        {months.map((i) => (
          <text key={`ml${i}`} className="cf-axis" x={Math.min(x(i), W - PAD.r - 30)} y={H - 6} textAnchor="middle">
            {day(points[i].date, { month: "short", day: "numeric" })}
          </text>
        ))}
        <line className="cf-sel" x1={x(sel)} x2={x(sel)} y1={PAD.t} y2={base + 26} />
        <circle className="cf-sel-dot" cx={x(sel)} cy={y(p.cents)} r={5.5} />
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
        <li><svg width="16" height="16"><MarkIcon mark="pay" cx={8} cy={8} r={6} /></svg> Paycheck</li>
        <li><svg width="16" height="16"><MarkIcon mark="bill" cx={8} cy={8} r={6} /></svg> Bill $300+</li>
        <li><svg width="16" height="16"><MarkIcon mark="card" cx={8} cy={8} r={5} /></svg> Card payment</li>
        <li><svg width="16" height="16"><MarkIcon mark="due" cx={8} cy={8} r={5} /></svg> Card due</li>
        <li><i className="cf-key-zone" /> Under your buffer</li>
      </ul>
      <p className="muted cf-hint">{phone ? "Tap a day for its list; drag to move it." : "Click a day for its list; arrow keys move it."}</p>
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
