/**
 * Splitting one transaction across categories, like an insurance bill
 * that is part auto and part renters. Plain functions, so the rules are
 * tested without the database.
 */
import { formatCents, parseCents } from "./money";

/** One line of the split form, as typed: a category and a positive amount. */
export type SplitInput = { category: string; amount: string };
/** A saved piece, signed like its transaction. */
export type SplitLine = { category: string; amountCents: number };

export type SplitResult = { ok: true; lines: SplitLine[] } | { ok: false; error: string };

/** Size of a typed amount in cents, or null when it is not a positive amount. */
export function lineCents(amount: string): number | null {
  const cents = parseCents(amount);
  return cents === null || cents === 0 ? null : Math.abs(cents);
}

/**
 * Checks a split against its transaction. Blank lines are ignored; every
 * other line needs one of your categories and an amount above zero. There
 * must be at least two lines, and they must add up to the transaction.
 * The saved amounts take the transaction's sign.
 */
export function readSplits(inputs: SplitInput[], totalCents: number, categories: readonly string[]): SplitResult {
  const known = new Set(categories);
  const filled = inputs.filter((i) => i.category.trim() || i.amount.trim());
  if (filled.length < 2) return { ok: false, error: "A split needs at least two lines." };
  const lines: SplitLine[] = [];
  for (const [n, i] of filled.entries()) {
    if (!known.has(i.category)) return { ok: false, error: `Pick a category for line ${n + 1}.` };
    const cents = lineCents(i.amount);
    if (cents === null) return { ok: false, error: `Line ${n + 1} needs an amount above $0.00.` };
    lines.push({ category: i.category, amountCents: totalCents < 0 ? -cents : cents });
  }
  const left = splitLeft(lines.map((l) => Math.abs(l.amountCents)), totalCents);
  if (left !== 0) {
    return {
      ok: false,
      error: left > 0 ? `The lines are ${formatCents(left)} short of ${formatCents(Math.abs(totalCents))}.` : `The lines are ${formatCents(-left)} over ${formatCents(Math.abs(totalCents))}.`,
    };
  }
  return { ok: true, lines };
}

/** How much of the transaction the lines have not covered yet (negative when they go over). */
export function splitLeft(lineSizes: number[], totalCents: number): number {
  return Math.abs(totalCents) - lineSizes.reduce((a, b) => a + b, 0);
}

/** One part of a vendor's split rule: a category (null = Uncategorized) and its size in the example. */
export type RulePart = { category: string | null; cents: number };

/**
 * Splits a new amount in the same proportions as a rule's example. Cents
 * that rounding leaves over go to the parts that lost the most, so the
 * parts always add up exactly. The amounts take the transaction's sign.
 */
export function scaleSplit(totalCents: number, parts: RulePart[]): { category: string | null; amountCents: number }[] {
  const weight = parts.reduce((a, p) => a + Math.abs(p.cents), 0);
  const size = Math.abs(totalCents);
  if (!parts.length || weight === 0) return [];
  const exact = parts.map((p) => (size * Math.abs(p.cents)) / weight);
  const out = exact.map(Math.floor);
  let left = size - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return parts.map((p, i) => ({ category: p.category, amountCents: totalCents < 0 ? -out[i] : out[i] }));
}

/** A rule's parts from its stored JSON; anything malformed is dropped. */
export function readRuleParts(json: string): RulePart[] {
  let list: unknown = [];
  try {
    list = JSON.parse(json);
  } catch {}
  if (!Array.isArray(list)) return [];
  return list.flatMap((p) =>
    p && typeof p === "object" && (typeof p.category === "string" || p.category === null) && Number.isInteger(p.cents) && p.cents > 0
      ? [{ category: p.category as string | null, cents: p.cents as number }]
      : [],
  );
}

/** A rule's parts after a category is renamed (to a name) or removed (to null). */
export function renameRulePart(json: string, from: string, to: string | null): string {
  return JSON.stringify(readRuleParts(json).map((p) => (p.category === from ? { ...p, category: to } : p)));
}
