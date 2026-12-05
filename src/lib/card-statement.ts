/**
 * Reads a SoFi credit card statement (its PDF text, one string per page):
 * the purchases and payments, the interest and fees, and the summary.
 * Amounts use the card's sign: purchases and charges negative, payments
 * and credits positive. Pure functions, no database, so they are easy to test.
 */

export type StatementRow = {
  /** YYYY-MM-DD. */
  date: string;
  postDate: string;
  /** The bank's reference number, or a made-up one for interest and fees. */
  ref: string;
  description: string;
  type: "Sale" | "Payment" | "Interest" | "Fee";
  amountCents: number;
  /** What the card owed after this row (negative = owed), worked back from the new balance. */
  balanceCents: number;
};

export type Statement = {
  closingDate: string;
  dueDate: string | null;
  previousCents: number;
  /** What the card owed at closing (positive = owed). */
  newBalanceCents: number;
  minimumCents: number | null;
  aprPct: number | null;
  rows: StatementRow[];
  /** Problems that stop the import, like a total that doesn't add up. */
  errors: string[];
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "$1,348.96" -> 134896; "$500.00-" -> -50000. */
function cents(text: string): number {
  const credit = text.trim().endsWith("-");
  const n = Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100);
  return credit ? -n : n;
}

/** "September 13, 2026" or "October 08, 2026" -> "2026-09-13". */
function longDate(text: string): string | null {
  const m = text.trim().match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

/** "08/28" on a statement closing 2026-09-13 -> "2026-08-28"; a December row on a January statement is last year. */
function shortDate(mmdd: string, closing: string): string {
  const [m, d] = mmdd.split("/");
  const year = Number(closing.slice(0, 4)) - (Number(m) > Number(closing.slice(5, 7)) ? 1 : 0);
  return `${year}-${m}-${d}`;
}

function field(lines: string[], label: RegExp): string | null {
  for (const line of lines) {
    const m = line.match(label);
    if (m) return m[1];
  }
  return null;
}

const MONEY = String.raw`\$[\d,]+\.\d{2}-?`;

/** Lines between a heading and the TOTAL line under it, like the interest charges. */
function charges(lines: string[], heading: string): { label: string; cents: number }[] {
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return [];
  const out: { label: string; cents: number }[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^TOTAL\b/i.test(line.trim())) break;
    const m = line.trim().match(new RegExp(`^(.+?)\\s+(${MONEY})$`));
    if (m) out.push({ label: m[1], cents: cents(m[2]) });
  }
  return out;
}

export function isSofiStatement(pages: string[]): boolean {
  const text = pages.join("\n");
  return /Statement Closing Date/i.test(text) && /TRANSACTIONS/.test(text) && /SoFi/i.test(text);
}

export function parseStatement(pages: string[]): Statement {
  const lines = pages.join("\n").split("\n").map((l) => l.trim());
  const errors: string[] = [];
  const closingDate = longDate(field(lines, /^Statement Closing Date\s+(.+)$/i) ?? "");
  if (!closingDate) {
    return { closingDate: "", dueDate: null, previousCents: 0, newBalanceCents: 0, minimumCents: null, aprPct: null, rows: [], errors: ["This doesn't look like a SoFi card statement: no closing date."] };
  }
  const num = (label: RegExp) => {
    const v = field(lines, label);
    return v === null ? null : cents(v);
  };
  const previousCents = num(new RegExp(`^Previous Balance\\s+(${MONEY})$`, "i")) ?? 0;
  const newBalanceCents = num(new RegExp(`^New Balance\\s+(${MONEY})$`, "i"));
  const minimumCents = num(new RegExp(`^Minimum Payment Due.*?\\s+(${MONEY})$`, "i"));
  const dueDate = longDate(field(lines, /^Payment Due Date\s+(.+)$/i) ?? "");
  const apr = field(lines, /^Purchases\s+([\d.]+)%/i);
  if (newBalanceCents === null) errors.push("The statement's new balance wasn't found.");

  // Transactions: "08/28 08/28 7518412L1S66HYVMX MORRO BAY VETERINARY MORRO BAY CA $209.09"
  const found: Omit<StatementRow, "balanceCents">[] = [];
  const rowRe = new RegExp(`^(\\d{2}/\\d{2})\\s+(\\d{2}/\\d{2})\\s+([A-Z0-9]{8,})\\s+(.+?)\\s+(${MONEY})$`);
  for (const line of lines) {
    const m = line.match(rowRe);
    if (!m) continue;
    const owed = cents(m[5]);
    found.push({
      date: shortDate(m[1], closingDate),
      postDate: shortDate(m[2], closingDate),
      ref: m[3],
      description: m[4].replace(/\s{2,}/g, " "),
      type: owed < 0 ? "Payment" : "Sale",
      amountCents: -owed,
    });
  }
  // Interest and fees land on the closing date.
  for (const [heading, type] of [
    ["INTEREST CHARGED", "Interest"],
    ["FEES", "Fee"],
  ] as const) {
    charges(lines, heading).forEach((c, i) => {
      if (c.cents !== 0) found.push({ date: closingDate, postDate: closingDate, ref: `${type.toLowerCase()}-${closingDate}-${i}`, description: c.label, type, amountCents: -c.cents });
    });
  }

  // Does it add up? previous + charges - payments = new balance.
  const net = found.reduce((t, r) => t - r.amountCents, 0);
  if (newBalanceCents !== null && previousCents + net !== newBalanceCents) {
    errors.push(`The rows don't add up to the new balance (off by $${(Math.abs(previousCents + net - newBalanceCents) / 100).toFixed(2)}), so some may not have been read.`);
  }

  // Running balance, worked back from the new balance (negative = owed).
  found.sort((a, b) => (a.postDate === b.postDate ? 0 : a.postDate < b.postDate ? -1 : 1));
  let balance = -(newBalanceCents ?? 0) - found.reduce((t, r) => t + r.amountCents, 0);
  const rows = found.map((r) => {
    balance += r.amountCents;
    return { ...r, balanceCents: balance };
  });
  return { closingDate, dueDate, previousCents, newBalanceCents: newBalanceCents ?? 0, minimumCents, aprPct: apr ? Number(apr) : null, rows, errors };
}

/**
 * Which statement rows are already saved (from a CSV import): same amount,
 * posted within two days of the transaction or post date. Each saved row
 * matches once. Returns the indexes of rows that are new.
 */
export function newRows(rows: StatementRow[], saved: { date: string; amountCents: number }[]): number[] {
  const left = [...saved];
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 2 * 86_400_000;
  return rows.flatMap((r, i) => {
    const at = left.findIndex((s) => s.amountCents === r.amountCents && (near(s.date, r.date) || near(s.date, r.postDate)));
    if (at < 0) return [i];
    left.splice(at, 1);
    return [];
  });
}

/**
 * The statement prints the merchant, city and state run together
 * ("MORRO BAY VETERINARY MORRO BAY CA"); the card's CSV keeps only the
 * merchant, up to 25 characters. Use a saved CSV description that starts
 * the same way, so both land on one vendor; else the first 25 characters,
 * cut back to a whole word.
 */
export function csvDescription(text: string, known: string[]): string {
  const upper = text.toUpperCase();
  const match = known.filter((k) => k.length >= 4 && upper.startsWith(k.toUpperCase())).sort((a, b) => b.length - a.length)[0];
  if (match) return match;
  if (text.length <= 25) return text;
  const cut = text.slice(0, 25);
  return text[25] === " " ? cut : cut.replace(/\s+\S*$/, "") || cut;
}
