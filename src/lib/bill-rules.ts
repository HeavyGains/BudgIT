/**
 * Your notes on a bill, and what they mean for new charges. The AI turns
 * a note like "USAA stays the same for 6 months, then changes a little"
 * into a few numbers (the rules). Plain code then checks each new charge
 * against them, so no AI call is needed per transaction. Pure functions,
 * tested without the API.
 */
import { addDays, addMonths, amountsOf, CADENCES, type Cadence, type Charge } from "./recurrence";

/** Claude Haiku 5.5: plenty for reading a short note. */
export const RULES_MODEL = "claude-haiku-5-5";

export type BillRules = {
  /** What BudgIT understood, in a short sentence, shown under your note. */
  summary: string;
  /** The amount stays the same this many months between changes (6 for car insurance). */
  priceHoldMonths: number | null;
  /** How much the amount may move, in percent, before BudgIT asks. */
  tolerancePct: number | null;
  /** How big a change at the end of a price period can be without asking, in percent. */
  changePct: number | null;
  /** An amount the note states. */
  expectedCents: number | null;
  /** A day of the month the note says it is due. */
  dueDay: number | null;
  cadence: Cadence | null;
  /** Ask about any change at all. */
  alwaysAsk: boolean;
};

export const RULES_SYSTEM = `You read a person's note about one recurring bill in their budget app and turn it into rules the app checks each new charge against.
You get the vendor, how often it is charged, its recent charges (date and amount in dollars), and the note.
Fill in only what the note says or clearly implies; use null for the rest.
- priceHoldMonths: if the amount stays the same for a set number of months before it changes (an insurance premium renewing every 6 months is 6).
- tolerancePct: how much a charge may differ from the usual amount without asking, in percent. "Changes a little" or "a few dollars" is about 5. "Exactly the same" is 0.
- changePct: when the price changes at the end of a period, how big that change usually is, in percent. "A little bit" is about 10.
- expectedCents: an amount the note states, in cents.
- dueDay: a day of the month the note states.
- cadence: only if the note says how often it is charged.
- alwaysAsk: true if the person wants to be asked about any change.
- summary: at most 15 words, plainly saying what the app will now do, like "Same amount for 6 months, then up to 10% change; asks otherwise."`;

const money = (cents: number) => (cents / 100).toFixed(2);

export function rulesPrompt(bill: { vendor: string; cadence: Cadence; note: string }, charges: Charge[]): string {
  const label = CADENCES.find((c) => c.id === bill.cadence)?.label ?? bill.cadence;
  const lines = charges.slice(-13).map((c) => `${c.date}  ${money(c.cents)}`);
  return `Vendor: ${bill.vendor}\nCharged: ${label}\nRecent charges:\n${lines.join("\n")}\n\nNote: ${bill.note}`;
}

const nullable = (type: string) => ({ anyOf: [{ type }, { type: "null" }] });

export const RULES_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    priceHoldMonths: nullable("integer"),
    tolerancePct: nullable("number"),
    changePct: nullable("number"),
    expectedCents: nullable("integer"),
    dueDay: nullable("integer"),
    cadence: { anyOf: [{ type: "string", enum: CADENCES.map((c) => c.id) }, { type: "null" }] },
    alwaysAsk: { type: "boolean" },
  },
  required: ["summary", "priceHoldMonths", "tolerancePct", "changePct", "expectedCents", "dueDay", "cadence", "alwaysAsk"],
  additionalProperties: false,
} as const;

function num(v: unknown, lo: number, hi: number, int = false): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const n = int ? Math.round(v) : v;
  return n >= lo && n <= hi ? n : null;
}

/** The AI's answer as rules. Anything out of range is dropped rather than trusted. */
export function readRules(answer: unknown): BillRules | null {
  const a = answer as Record<string, unknown> | null;
  if (!a || typeof a !== "object") return null;
  const cadence = typeof a.cadence === "string" && CADENCES.some((c) => c.id === a.cadence) ? (a.cadence as Cadence) : null;
  return {
    summary: typeof a.summary === "string" ? a.summary.trim().slice(0, 140) : "",
    priceHoldMonths: num(a.priceHoldMonths, 1, 24, true),
    tolerancePct: num(a.tolerancePct, 0, 100),
    changePct: num(a.changePct, 0, 100),
    expectedCents: num(a.expectedCents, 1, 100_000_000, true),
    dueDay: num(a.dueDay, 1, 31, true),
    cadence,
    alwaysAsk: a.alwaysAsk === true,
  };
}

export function parseRules(text: string | null): BillRules | null {
  if (!text) return null;
  try {
    return readRules(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Why a charge needs a look, and the amount BudgIT expected. */
export type Misfit = { reason: string; expectedCents: number };

const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The date the current price started: the first of the latest run of charges at the same amount. */
export function priceStart(prev: Charge[]): string | null {
  if (!prev.length) return null;
  const last = prev[prev.length - 1].cents;
  let start = prev[prev.length - 1].date;
  for (let i = prev.length - 2; i >= 0 && Math.abs(prev[i].cents - last) <= 100; i--) start = prev[i].date;
  return start;
}

/**
 * Does a new charge fit the bill? `prev` is the bill's charges before it,
 * oldest first, without ones you marked "just this once". Returns null
 * when it fits, or why it doesn't.
 */
export function checkCharge(
  charge: Charge,
  prev: Charge[],
  bill: { fixed: boolean; userCents: number | null },
  rules: BillRules | null,
): Misfit | null {
  if (!prev.length) return null;
  const seen = amountsOf(prev);
  const expected = bill.userCents ?? rules?.expectedCents ?? seen.typicalCents;
  const off = Math.abs(charge.cents - expected);
  const share = expected ? off / expected : 1;
  const when = new Date(`${charge.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const head = `Charged ${dollars(charge.cents)} on ${when}`;

  if (rules?.dueDay) {
    const day = Number(charge.date.slice(8, 10));
    const gap = Math.min(Math.abs(day - rules.dueDay), 31 - Math.abs(day - rules.dueDay));
    if (gap > 5) return { reason: `${head}, but your note says it comes around day ${rules.dueDay}.`, expectedCents: expected };
  }
  if (off <= 100 && !(rules?.alwaysAsk && off > 0)) return null;
  if (rules?.alwaysAsk) return { reason: `${head}; it was ${dollars(expected)}.`, expectedCents: expected };

  if (rules?.priceHoldMonths) {
    const start = priceStart(prev);
    const tol = (rules.tolerancePct ?? 0) / 100;
    if (share <= tol) return null;
    const renews = start ? addMonths(start, rules.priceHoldMonths, Number(start.slice(8, 10))) : null;
    const atRenewal = renews !== null && charge.date >= addDays(renews, -20);
    if (atRenewal && share <= (rules.changePct ?? 15) / 100) return null;
    if (!atRenewal && renews) {
      return { reason: `${head}, but the ${dollars(expected)} price should hold until about ${new Date(`${renews}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}.`, expectedCents: expected };
    }
    return { reason: `${head}, a bigger change than usual from ${dollars(expected)}.`, expectedCents: expected };
  }

  if (rules?.tolerancePct !== null && rules?.tolerancePct !== undefined) {
    if (share <= rules.tolerancePct / 100) return null;
    return { reason: `${head}; you usually pay ${dollars(expected)}.`, expectedCents: expected };
  }
  if (bill.fixed || bill.userCents !== null) {
    if (share <= 0.03) return null;
    return { reason: `${head}; you usually pay ${dollars(expected)}.`, expectedCents: expected };
  }
  // A bill whose amount moves: ask only when it lands well outside its recent range.
  if (charge.cents >= seen.lowCents * 0.85 && charge.cents <= seen.highCents * 1.15) return null;
  return { reason: `${head}; lately it has been ${dollars(seen.lowCents)} to ${dollars(seen.highCents)}.`, expectedCents: expected };
}
