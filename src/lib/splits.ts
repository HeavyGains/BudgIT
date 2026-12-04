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
