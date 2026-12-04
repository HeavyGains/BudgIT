/**
 * Activity search and filters. Everything lives in the page URL
 * (?q=coffee&dir=out&from=2026-01-01), so a filtered view can be
 * bookmarked and the back button works.
 */
import { parseCents } from "./money";

export const PAGE_SIZE = 100;
const MAX_LIMIT = 5000;

export type Direction = "all" | "in" | "out";
/** Everything, only real spending and income, or only transfers. */
export type Show = "all" | "money" | "transfers";

export type ActivityFilter = {
  /** Words to find in the description, or an amount like "64.13". */
  q: string;
  accountId: number | null;
  type: string | null;
  /** A budget category, or "none" for rows without one. */
  category: string | null;
  dir: Direction;
  show: Show;
  /** YYYY-MM-DD, both ends included. */
  from: string | null;
  to: string | null;
  /** Size of the amount in cents, ignoring in or out. */
  minCents: number | null;
  maxCents: number | null;
  limit: number;
};

/** When the search text is an amount: the range of cents it matches. */
export type AmountMatch = { lo: number; hi: number };

type Params = Record<string, string | string[] | undefined>;

function one(params: Params, key: string): string {
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v ?? "").trim();
}

function isoDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(Date.parse(`${value}T12:00:00`)) ? null : value;
}

function size(value: string): number | null {
  const cents = parseCents(value);
  return cents === null ? null : Math.abs(cents);
}

export function parseActivityFilter(params: Params): ActivityFilter {
  const account = Number(one(params, "account"));
  const dir = one(params, "dir");
  const show = one(params, "show");
  const limit = Number(one(params, "limit"));
  let minCents = size(one(params, "min"));
  let maxCents = size(one(params, "max"));
  if (minCents !== null && maxCents !== null && minCents > maxCents) [minCents, maxCents] = [maxCents, minCents];
  let from = isoDate(one(params, "from"));
  let to = isoDate(one(params, "to"));
  if (from && to && from > to) [from, to] = [to, from];
  return {
    q: one(params, "q").slice(0, 100),
    accountId: Number.isInteger(account) && account > 0 ? account : null,
    type: one(params, "type") || null,
    category: one(params, "cat").slice(0, 40) || null,
    dir: dir === "in" || dir === "out" ? dir : "all",
    show: show === "money" || show === "transfers" ? show : "all",
    from,
    to,
    minCents,
    maxCents,
    limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_LIMIT) : PAGE_SIZE,
  };
}

/**
 * "64.13" matches exactly $64.13. "64" or "$64" matches $64.00 to $64.99,
 * so you can find a charge when you only remember the dollars.
 * Words return null and are searched in the description only.
 */
export function amountMatch(q: string): AmountMatch | null {
  const text = q.replace(/[$,\s]/g, "").replace(/^-/, "");
  if (!/^\d+(\.\d{0,2})?$/.test(text)) return null;
  const cents = parseCents(text);
  if (cents === null) return null;
  return text.includes(".") && text.split(".")[1].length === 2
    ? { lo: cents, hi: cents }
    : text.includes(".")
      ? { lo: cents, hi: cents + 9 }
      : { lo: cents, hi: cents + 99 };
}

/** Text for a SQL LIKE that finds q anywhere, with % and _ taken literally. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** How many filters (not counting search) are on, for the Filters button. */
export function activeFilterCount(f: ActivityFilter): number {
  return [f.accountId, f.type, f.category, f.dir !== "all" || null, f.show !== "all" || null, f.from, f.to, f.minCents, f.maxCents].filter((v) => v !== null).length;
}

/** The URL query for a filter, leaving out anything at its default. */
export function filterQuery(f: ActivityFilter, change: Partial<ActivityFilter> = {}): string {
  const g = { ...f, ...change };
  const out = new URLSearchParams();
  if (g.q) out.set("q", g.q);
  if (g.accountId) out.set("account", String(g.accountId));
  if (g.type) out.set("type", g.type);
  if (g.category) out.set("cat", g.category);
  if (g.dir !== "all") out.set("dir", g.dir);
  if (g.show !== "all") out.set("show", g.show);
  if (g.from) out.set("from", g.from);
  if (g.to) out.set("to", g.to);
  if (g.minCents !== null) out.set("min", (g.minCents / 100).toFixed(2));
  if (g.maxCents !== null) out.set("max", (g.maxCents / 100).toFixed(2));
  if (g.limit !== PAGE_SIZE) out.set("limit", String(g.limit));
  const s = out.toString();
  return s ? `?${s}` : "";
}

/** Activity for one category (null = Uncategorized), transfers left out so the count matches the category totals. */
export function categoryHref(name: string | null): string {
  return `/activity?${new URLSearchParams({ cat: name ?? "none", show: "money" })}`;
}
