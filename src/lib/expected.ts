/**
 * Expected items: costs you know are coming but that are not in your
 * history yet, like a DMV registration each year. Pure functions, no
 * database, so they are easy to test.
 */
import type { ForecastEvent, Repeat } from "./forecast";
import { addMonths } from "./recurrence";

export type ExpectedItem = {
  id: number;
  label: string;
  category: string | null;
  /** Positive cents. */
  amountCents: number;
  repeat: "yearly" | "once";
  /** YYYY-MM-DD. */
  on: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written YYYY-MM-DD. */
export function isDate(text: string): boolean {
  if (!DATE.test(text)) return false;
  const d = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** The next date a yearly item falls on, on or after today. Feb 29 lands on Feb 28 in other years. */
export function nextYearly(on: string, today: string): string {
  const day = Number(on.slice(8));
  const month = Number(on.slice(5, 7));
  let year = Number(today.slice(0, 4));
  let d = addMonths(`${year}-${String(month).padStart(2, "0")}-01`, 0, day);
  if (d < today) {
    year += 1;
    d = addMonths(`${year}-${String(month).padStart(2, "0")}-01`, 0, day);
  }
  return d;
}

/** When the item comes next, or null for a one-time item already past. */
export function nextDate(item: Pick<ExpectedItem, "repeat" | "on">, today: string): string | null {
  if (item.repeat === "once") return item.on >= today ? item.on : null;
  return nextYearly(item.on, today);
}

/** How the forecast sees expected items: yearly ones repeat, one-time ones are single events. Money out of checking. */
export function forecastInputs(items: ExpectedItem[], today: string): { repeats: Repeat[]; once: ForecastEvent[] } {
  const repeats: Repeat[] = [];
  const once: ForecastEvent[] = [];
  for (const item of items) {
    const next = nextDate(item, today);
    if (!next) continue;
    const cents = -item.amountCents;
    if (item.repeat === "yearly") {
      repeats.push({ label: item.label, cadence: "yearly", anchorDay: Number(item.on.slice(8)), next, cents, lowCents: cents, highCents: cents, kind: "bill" });
    } else {
      once.push({ date: next, label: item.label, cents, lowCents: cents, highCents: cents, kind: "bill" });
    }
  }
  return { repeats, once };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Every year on Mar 14" or "Once, Mar 14 2027". */
export function whenText(item: Pick<ExpectedItem, "repeat" | "on">): string {
  const md = `${MONTHS[Number(item.on.slice(5, 7)) - 1]} ${Number(item.on.slice(8))}`;
  return item.repeat === "yearly" ? `Every year on ${md}` : `Once, ${md} ${item.on.slice(0, 4)}`;
}
