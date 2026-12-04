import { parseCents } from "@/lib/money";
import { parseDate, splitCsv, type CsvRow, type ParseResult } from "@/lib/sofi-csv";

/**
 * Reads any bank or card CSV by column number: a card export, or another
 * bank's checking file. Column picks are guessed from the header and can be
 * changed on the Import screen. -1 means the file has no such column.
 */
export type Mapping = {
  date: number;
  description: number;
  /** One signed amount column, or -1 when the file splits money out and in. */
  amount: number;
  debit: number;
  credit: number;
  balance: number;
  type: number;
  status: number;
  /** The file shows money out as positive, like most card exports. */
  flip: boolean;
};

const HINTS: Record<Exclude<keyof Mapping, "flip">, RegExp> = {
  date: /^(transaction |trans\.? |posted |post |posting )?date$/,
  description: /^(description|merchant|payee|name|memo|details|transaction description)$/,
  amount: /^(transaction )?amount( \(usd\))?$/,
  debit: /^(debit|withdrawal|withdrawals|money out|charges?)( amount)?$/,
  credit: /^(credit|deposit|deposits|money in|payments?)( amount)?$/,
  balance: /^(current |running |ending )?balance$/,
  type: /^(type|transaction type)$/,
  status: /^status$/,
};

/** Best guess at which column is which, from the header and the rows. */
export function guessMapping(header: string[], body: string[][], card: boolean): Mapping {
  const names = header.map((h) => h.trim().toLowerCase());
  const find = (re: RegExp) => names.findIndex((n) => re.test(n));
  const m = { flip: false } as Mapping;
  for (const key of Object.keys(HINTS) as (keyof typeof HINTS)[]) m[key] = find(HINTS[key]);
  // "Date" beats "Post Date" when both are there: it is when you spent.
  if (m.date < 0) m.date = names.findIndex((n) => n.includes("date"));
  if (m.description < 0) m.description = names.findIndex((n) => n.includes("description"));
  if (m.amount >= 0) m.debit = m.credit = -1;
  // A card file with purchases as positive numbers needs its signs flipped.
  if (card && m.amount >= 0) m.flip = purchasesPositive(body, m);
  return m;
}

/**
 * Payments and purchases tell the sign apart best: a payment shown as a
 * negative number, or a sale as a positive one, means the file counts what
 * you owe. With neither, most rows being positive means the same.
 */
function purchasesPositive(body: string[][], m: Mapping): boolean {
  let vote = 0;
  let positive = 0;
  let counted = 0;
  for (const r of body) {
    const v = parseAmount(r[m.amount] ?? "");
    if (!v) continue;
    counted++;
    if (v > 0) positive++;
    const words = `${m.type >= 0 ? r[m.type] : ""} ${r[m.description] ?? ""}`.toLowerCase();
    if (/\bpayment\b/.test(words)) vote += v < 0 ? 1 : -1;
    else if (/\b(sale|purchase)\b/.test(words)) vote += v > 0 ? 1 : -1;
  }
  return vote !== 0 ? vote > 0 : positive > counted / 2;
}

/** "$1,234.56", "-12", "(12.34)" -> cents. */
export function parseAmount(raw: string): number | null {
  const s = raw.trim();
  const paren = /^\((.*)\)$/.exec(s);
  const cents = parseCents(paren ? paren[1] : s);
  return cents === null ? null : paren ? -Math.abs(cents) : cents;
}

export function mappingProblem(m: Mapping): string | null {
  if (m.date < 0) return "Pick the date column.";
  if (m.description < 0) return "Pick the description column.";
  if (m.amount < 0 && m.debit < 0 && m.credit < 0) return "Pick the amount column, or the money out and money in columns.";
  return null;
}

/** Rows come back oldest first. balanceCents is 0 unless the file has a balance column. */
export function parseMapped(text: string, m: Mapping): ParseResult & { hasBalance: boolean } {
  const [, ...body] = splitCsv(text);
  const problem = mappingProblem(m);
  const hasBalance = m.balance >= 0;
  if (problem) return { rows: [], errors: [problem], hasBalance };
  const rows: CsvRow[] = [];
  const errors: string[] = [];
  body.forEach((cells, i) => {
    const line = i + 2;
    const cell = (at: number) => (at >= 0 ? (cells[at] ?? "").trim() : "");
    const date = parseDate(cell(m.date));
    let amount: number | null;
    if (m.amount >= 0) amount = parseAmount(cell(m.amount));
    else {
      const out = cell(m.debit) ? parseAmount(cell(m.debit)) : 0;
      const into = cell(m.credit) ? parseAmount(cell(m.credit)) : 0;
      amount = out === null || into === null ? null : Math.abs(into) - Math.abs(out);
    }
    const balance = hasBalance ? parseAmount(cell(m.balance)) : 0;
    if (!date || amount === null || balance === null) {
      errors.push(`Line ${line}: could not read the date or amount.`);
      return;
    }
    rows.push({
      line,
      date,
      description: cell(m.description),
      type: cell(m.type),
      amountCents: m.flip && m.amount >= 0 ? -amount : amount,
      balanceCents: balance,
      posted: cell(m.status).toLowerCase() !== "pending",
    });
  });
  // Most exports are newest first; a stable flip keeps same-day order.
  if (rows.length > 1 && rows[0].date > rows[rows.length - 1].date) rows.reverse();
  return { rows, errors, hasBalance };
}

/**
 * Fills a running balance into rows from a file with no balance column,
 * working back from the balance after the last row.
 */
export function fillBalances(rows: CsvRow[], endCents: number): void {
  let balance = endCents;
  for (let i = rows.length - 1; i >= 0; i--) {
    rows[i].balanceCents = balance;
    balance -= rows[i].amountCents;
  }
}

/** Dedupe keys for files with no balance column, so same-day repeats get #2, #3. */
export function mappedKeys(rows: CsvRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = ["m", r.date, r.amountCents, r.description.toLowerCase()].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  });
}
