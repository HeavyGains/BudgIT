/**
 * Pay stubs: what comes out of gross pay before the deposit lands, like
 * taxes, 401(k) and insurance. Plain functions, so the math is tested
 * without the database.
 */
import { formatCents, parseCents } from "./money";

/** One deduction on a stub. cents is positive; scales means it grows with pay, like taxes. */
export type PaystubLine = { label: string; category: string | null; cents: number; scales: boolean };

/** A stub: gross pay, the category it counts in, and its deductions. */
export type Paystub = { grossCents: number; incomeCategory: string | null; lines: PaystubLine[] };

/** One line of the stub form, as typed. */
export type PaystubInput = { label: string; category: string; amount: string; scales: boolean };

/** The lines the form starts with, in pay stub order. */
export const DEFAULT_LINES: { label: string; category: string; scales: boolean }[] = [
  { label: "Federal income tax", category: "Federal income tax", scales: true },
  { label: "State income tax", category: "State income tax", scales: true },
  { label: "Social Security", category: "Social Security", scales: true },
  { label: "Medicare", category: "Medicare", scales: true },
  { label: "401(k)", category: "401(k)", scales: true },
  { label: "HSA", category: "HSA", scales: false },
  { label: "Medical", category: "Health insurance", scales: false },
  { label: "Dental", category: "Dental", scales: false },
  { label: "Vision", category: "Vision", scales: false },
  { label: "Life insurance", category: "Life insurance", scales: false },
  // Part of the check sent to another bank account, like a spouse's. Only the rest reaches yours.
  { label: "Other direct deposit", category: "Payments to people", scales: false },
];

/** Take-home pay on the stub: gross minus every deduction. */
export function stubNet(stub: Paystub): number {
  return stub.grossCents - stub.lines.reduce((a, l) => a + l.cents, 0);
}

/** A typed label, tidied: single spaces, at most 40 characters. */
function cleanLabel(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 40).trim();
}

export type StubResult = { ok: true; stub: Paystub } | { ok: false; error: string };

/**
 * Checks the stub form. Blank lines are ignored; every other line needs a
 * category and an amount above zero. With an example deposit, gross minus
 * the deductions must come to exactly that deposit.
 */
export function readPaystub(
  grossText: string,
  incomeCategory: string,
  inputs: PaystubInput[],
  depositCents: number | null,
  categories: readonly string[],
): StubResult {
  const known = new Set(categories);
  const gross = parseCents(grossText);
  if (gross === null || gross <= 0) return { ok: false, error: "Type your gross pay from the stub." };
  if (!known.has(incomeCategory)) return { ok: false, error: "Pick the category gross pay counts in." };
  const lines: PaystubLine[] = [];
  for (const i of inputs) {
    if (!i.amount.trim()) continue;
    const label = cleanLabel(i.label) || i.category;
    const cents = parseCents(i.amount);
    if (cents === null || cents <= 0) return { ok: false, error: `${label || "A line"} needs an amount above $0.00.` };
    if (!known.has(i.category)) return { ok: false, error: `Pick a category for ${label || "each line"}.` };
    lines.push({ label: label || i.category, category: i.category, cents, scales: i.scales });
  }
  if (!lines.length) return { ok: false, error: "Type at least one deduction." };
  const stub: Paystub = { grossCents: gross, incomeCategory, lines };
  const net = stubNet(stub);
  if (net <= 0) return { ok: false, error: "The deductions add up to more than gross pay." };
  if (depositCents !== null && net !== depositCents) {
    const gap = net - depositCents;
    return {
      ok: false,
      error: `Gross minus deductions is ${formatCents(net)}, but the deposit was ${formatCents(depositCents)} (${formatCents(Math.abs(gap))} ${gap > 0 ? "too much" : "short"}). Check for a line you missed.`,
    };
  }
  return { ok: true, stub };
}

/** One piece of a paycheck: gross pay is positive, each deduction negative. */
export type PayPiece = { category: string | null; amountCents: number };

/**
 * Splits a paycheck deposit using a stub. Fixed lines stay as typed;
 * lines that scale keep their share of gross, so a bigger check (overtime)
 * gets bigger taxes. Gross pay is the deposit plus every deduction, so the
 * pieces always add up to the deposit exactly. Empty when it can't be done.
 */
export function paycheckPieces(depositCents: number, stub: Paystub): PayPiece[] {
  if (depositCents <= 0 || stub.grossCents <= 0 || !stub.lines.length) return [];
  const fixed = stub.lines.filter((l) => !l.scales).reduce((a, l) => a + l.cents, 0);
  const scaling = stub.lines.filter((l) => l.scales).reduce((a, l) => a + l.cents, 0);
  const keep = 1 - scaling / stub.grossCents;
  if (keep <= 0) return [];
  const gross = (depositCents + fixed) / keep;
  const deductions = stub.lines
    .map((l) => ({ category: l.category, cents: l.scales ? Math.round((gross * l.cents) / stub.grossCents) : l.cents }))
    .filter((d) => d.cents > 0);
  const total = deductions.reduce((a, d) => a + d.cents, 0);
  return [{ category: stub.incomeCategory, amountCents: depositCents + total }, ...deductions.map((d) => ({ category: d.category, amountCents: -d.cents }))];
}

/** A stub's lines from their stored JSON; anything malformed is dropped. */
export function readLines(json: string): PaystubLine[] {
  let list: unknown = [];
  try {
    list = JSON.parse(json);
  } catch {}
  if (!Array.isArray(list)) return [];
  return list.flatMap((l) =>
    l && typeof l === "object" && typeof l.label === "string" && (typeof l.category === "string" || l.category === null) && Number.isInteger(l.cents) && l.cents > 0
      ? [{ label: l.label as string, category: l.category as string | null, cents: l.cents as number, scales: l.scales === true }]
      : [],
  );
}

/** A stub's lines after a category is renamed (to a name) or removed (to null). */
export function renameLines(json: string, from: string, to: string | null): string {
  return JSON.stringify(readLines(json).map((l) => (l.category === from ? { ...l, category: to } : l)));
}
