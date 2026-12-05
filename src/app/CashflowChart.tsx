import type { ForecastDay } from "@/lib/forecast";
import { formatCents } from "@/lib/money";

const W = 600;
const H = 220;
const PAD = { l: 8, r: 8, t: 12, b: 22 };

const short = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

/** Projected checking balance: the likely line, the range band, the buffer, and the low point. */
export function CashflowChart({ days, bufferCents, low }: { days: ForecastDay[]; bufferCents: number; low: ForecastDay }) {
  const top = Math.max(...days.map((d) => d.highCents), bufferCents);
  const bottom = Math.min(...days.map((d) => d.lowCents), bufferCents, 0);
  const span = top - bottom || 1;
  const x = (i: number) => PAD.l + (i / (days.length - 1)) * (W - PAD.l - PAD.r);
  const y = (c: number) => PAD.t + ((top - c) / span) * (H - PAD.t - PAD.b);
  const line = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.cents).toFixed(1)}`).join(" ");
  const band =
    days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.highCents).toFixed(1)}`).join(" ") +
    [...days].reverse().map((d, i) => `L${x(days.length - 1 - i).toFixed(1)} ${y(d.lowCents).toFixed(1)}`).join(" ") +
    "Z";
  const li = days.indexOf(low);
  const months = days.flatMap((d, i) => (d.date.endsWith("-01") ? [{ i, label: new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) }] : []));
  const lowLabel = `Lowest: ${formatCents(low.lowCents)} on ${new Date(`${low.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;

  return (
    <figure className="cashflow">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Projected checking balance for ${days.length - 1} days. ${lowLabel}.`}>
        {bottom < 0 && <line className="cf-zero" x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} />}
        <path className="cf-band" d={band} />
        <line className="cf-buffer" x1={PAD.l} x2={W - PAD.r} y1={y(bufferCents)} y2={y(bufferCents)} />
        <path className="cf-line" d={line} />
        {months.map((m) => (
          <g key={m.i}>
            <line className="cf-tick" x1={x(m.i)} x2={x(m.i)} y1={H - PAD.b} y2={H - PAD.b + 4} />
            <text className="cf-label" x={x(m.i)} y={H - 6} textAnchor="middle">
              {m.label}
            </text>
          </g>
        ))}
        <circle className="cf-low" cx={x(li)} cy={y(low.lowCents)} r={5} />
        <text className="cf-label" x={PAD.l + 2} y={PAD.t + 10}>
          {short(top)}
        </text>
        <text className="cf-label" x={PAD.l + 2} y={y(bufferCents) - 4}>
          Buffer {short(bufferCents)}
        </text>
      </svg>
      <figcaption className="muted">{lowLabel}, if bills run high and pay runs low. The band is the likely range.</figcaption>
    </figure>
  );
}
