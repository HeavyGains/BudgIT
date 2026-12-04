import { parseCents } from "@/lib/money";

/**
 * Reads a SoFi checking or savings CSV export:
 * Date, Description, Type, Amount, Current balance, Status (newest first).
 */

export type CsvRow = {
  /** 1-based line in the file, for error messages. */
  line: number;
  date: string; // YYYY-MM-DD
  description: string;
  type: string;
  amountCents: number;
  balanceCents: number;
  posted: boolean;
};

export type ChainBreak = { date: string; description: string; expectedCents: number; actualCents: number };

/** Splits CSV text into cells, handling quotes, "" escapes and CRLF. */
export function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** "2025-11-17", "11/17/2025" or "11/17/25" -> "2025-11-17". */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s))) {
    [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 100) y += 2000;
  } else return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

const COLUMNS = {
  date: "date",
  description: "description",
  type: "type",
  amount: "amount",
  balance: "current balance",
  status: "status",
} as const;

export type ParseResult = { rows: CsvRow[]; errors: string[] };

/** True when the header has every SoFi checking column, so no column picks are needed. */
export function isSofiLayout(header: string[]): boolean {
  const names = header.map((h) => h.trim().toLowerCase());
  return Object.values(COLUMNS).every((label) => names.includes(label));
}

/** Rows come back oldest first, the order money actually moved. */
export function parseSofiCsv(text: string): ParseResult {
  const [header, ...body] = splitCsv(text);
  if (!header) return { rows: [], errors: ["The file is empty."] };
  const names = header.map((h) => h.trim().toLowerCase());
  const at = {} as Record<keyof typeof COLUMNS, number>;
  const missing: string[] = [];
  for (const [key, label] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string][]) {
    at[key] = names.indexOf(label);
    if (at[key] < 0) missing.push(label);
  }
  if (missing.length) {
    return { rows: [], errors: [`This does not look like a SoFi export. Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`] };
  }

  const rows: CsvRow[] = [];
  const errors: string[] = [];
  body.forEach((cells, i) => {
    const line = i + 2;
    const date = parseDate(cells[at.date] ?? "");
    const amountCents = parseCents(cells[at.amount] ?? "");
    const balanceCents = parseCents(cells[at.balance] ?? "");
    if (!date || amountCents === null || balanceCents === null) {
      errors.push(`Line ${line}: could not read the date, amount or balance.`);
      return;
    }
    rows.push({
      line,
      date,
      description: (cells[at.description] ?? "").trim(),
      type: (cells[at.type] ?? "").trim(),
      amountCents,
      balanceCents,
      posted: (cells[at.status] ?? "").trim().toLowerCase() !== "pending",
    });
  });
  // SoFi lists newest first. Flip to oldest first unless it is already that way.
  if (rows.length > 1 && rows[0].date >= rows[rows.length - 1].date) rows.reverse();
  return { rows, errors };
}

/** Each row's balance must equal the row before it plus its amount. */
export function chainBreaks(rows: CsvRow[]): ChainBreak[] {
  const breaks: ChainBreak[] = [];
  for (let i = 1; i < rows.length; i++) {
    const expectedCents = rows[i - 1].balanceCents + rows[i].amountCents;
    if (expectedCents !== rows[i].balanceCents) {
      breaks.push({
        date: rows[i].date,
        description: rows[i].description,
        expectedCents,
        actualCents: rows[i].balanceCents,
      });
    }
  }
  return breaks;
}

/**
 * A key that is the same for the same transaction in any export.
 * The running balance tells real repeats (two $300 ATM withdrawals) apart.
 * The rare exact repeat in one file gets a #2, #3 suffix.
 */
export function dedupeKeys(rows: CsvRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = [r.date, r.amountCents, r.balanceCents, r.type, r.description].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  });
}
