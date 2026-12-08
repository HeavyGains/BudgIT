import { csvDescription } from "./card-statement";
import { unmatched } from "./overlap";

/**
 * Turns transactions from a bank feed (bank sync) into rows shaped like
 * the CSV import's, so they go through the same vendor cleanup,
 * categories, transfer detection and bills.
 */

/** One transaction as the feed gives it. Amounts are money in (+) or out (-). */
export type FeedTx = { id: string; date: string; amountCents: number; description: string; pending: boolean };

/** A row already saved for the account. */
export type SavedRow = { key: string; date: string; amountCents: number; description: string; type: string; balanceCents: number };

export type NewRow = { postedOn: string; description: string; type: string; amountCents: number; balanceCents: number; dedupeKey: string };

export type FeedPlan = { rows: NewRow[]; alreadyHad: number; pending: number };

/**
 * SoFi's feed puts the kind of transaction in front of the name, like
 * "Debit Card: JERSEY MIKES" or "ACH: CLOUDFLARE"; the CSV keeps that in its
 * Type column instead. Splits the two so names and rules line up.
 */
const KINDS: [RegExp, (amountCents: number) => string][] = [
  [/^debit card$/i, () => "DEBIT_CARD"],
  [/^ach$/i, (c) => (c > 0 ? "DIRECT_DEPOSIT" : "DIRECT_PAY")],
  [/^direct deposit$/i, () => "DIRECT_DEPOSIT"],
  [/^zelle$/i, () => "ZELLE"],
  [/^atm$/i, () => "ATM"],
  [/^interest( earned)?$/i, () => "INTEREST_EARNED"],
  [/^check( deposit)?$/i, () => "CHECK"],
];

export function splitFeedName(raw: string, amountCents: number): { description: string; type: string } {
  const m = /^([A-Za-z][A-Za-z ]{1,20}):\s*(.+)$/.exec(raw.trim());
  const kind = m && KINDS.find(([re]) => re.test(m[1].trim()));
  return kind ? { description: m[2].trim(), type: kind[1](amountCents) } : { description: raw.trim(), type: "" };
}

/** Feed rows are keyed by the feed's own id, so a second sync adds nothing. */
export const feedKey = (id: string) => `f|${id}`;

/**
 * The rows to save from a feed pull. Pending rows wait until they post.
 * Rows already saved from the feed are skipped by id; rows that came in
 * by CSV or PDF are skipped by amount and a date within 3 days. Names are
 * matched to the CSV's, and the type is borrowed from the newest saved row
 * with that name, so rules that read the type keep working.
 *
 * `history` (default: saved) is where names and types are learned from.
 *
 * Running balances count back from the feed's balance when given, else on
 * from the newest saved row.
 */
export function planFeed(feed: FeedTx[], saved: SavedRow[], balanceCents: number | null, history: SavedRow[] = saved): FeedPlan {
  const posted = feed.filter((t) => !t.pending);
  const keys = new Set(saved.map((s) => s.key));
  const unkeyed = posted.filter((t) => !keys.has(feedKey(t.id)));
  const fromFiles = saved.filter((s) => !s.key.startsWith("f|"));
  const byFile = unmatched(
    unkeyed.map((t) => ({ dates: [t.date], amountCents: t.amountCents })),
    fromFiles,
    3,
  ).map((i) => unkeyed[i]);
  // A bank can hand the same transaction a new id. A synced row whose id
  // is missing from this pull, with the same date, amount and name as a
  // row with an unseen id, is that row again.
  const pulled = new Set(posted.map((t) => feedKey(t.id)));
  const oldest = posted.reduce((min, t) => (t.date < min ? t.date : min), "9999");
  const orphans = saved.filter((s) => s.key.startsWith("f|") && !pulled.has(s.key) && s.date >= oldest);
  const fresh = byFile.filter((t) => {
    const name = splitFeedName(t.description, t.amountCents).description.toUpperCase();
    const at = orphans.findIndex((s) => s.date === t.date && s.amountCents === t.amountCents && name.startsWith(s.description.toUpperCase()));
    if (at < 0) return true;
    orphans.splice(at, 1);
    return false;
  });

  // Oldest first, like every import.
  const bySaved = [...saved].sort((a, b) => a.date.localeCompare(b.date));
  const learned = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const known = [...new Set(learned.map((s) => s.description))];
  const typeOf = new Map(learned.map((s) => [s.description.toUpperCase(), s.type]));
  const ordered = [...fresh].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const rows: NewRow[] = ordered.map((t) => {
    const split = splitFeedName(t.description, t.amountCents);
    const description = csvDescription(split.description, known);
    return {
      postedOn: t.date,
      description,
      type: typeOf.get(description.toUpperCase()) || split.type,
      amountCents: t.amountCents,
      balanceCents: 0,
      dedupeKey: feedKey(t.id),
    };
  });

  if (balanceCents !== null) {
    // Count back over every posted feed row, not just the new ones, so rows
    // already saved still move the balance.
    const after = new Map<string, number>();
    let balance = balanceCents;
    const all = [...posted].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    for (let i = all.length - 1; i >= 0; i--) {
      after.set(feedKey(all[i].id), balance);
      balance -= all[i].amountCents;
    }
    for (const r of rows) r.balanceCents = after.get(r.dedupeKey) ?? balanceCents;
  } else {
    let balance = bySaved.at(-1)?.balanceCents ?? 0;
    for (const r of rows) r.balanceCents = balance += r.amountCents;
  }
  return { rows, alreadyHad: posted.length - fresh.length, pending: feed.length - posted.length };
}
