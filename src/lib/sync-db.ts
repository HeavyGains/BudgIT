import "server-only";
import { and, desc, eq, gte, inArray, like } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, balances, settings, transactions } from "@/db/schema";
import { planFeed, splitFeedName } from "./feed";
import { addDays } from "./recurrence";
import { saveRows } from "./save-rows";
import { fetchAccounts, getLinks } from "./simplefin-db";
import { localToday } from "./bills";

type Db = Awaited<ReturnType<typeof getDb>>;

/** What the last sync did, shown on Settings > Bank sync. */
export type SyncResult = { at: string; added: number; alreadyHad: number; pending: number; errors: string[] };

const LAST = "simplefin_last_sync";
/** Automatic syncs wait this long after the last one. SimpleFIN allows about 24 calls a day and refreshes about daily. */
const AUTO_EVERY_MS = 6 * 60 * 60 * 1000;
/** Ask again for the last week, so rows that post late still come in. */
const OVERLAP_DAYS = 7;
/** How far back a sync reaches at most. SimpleFIN warns at 44 days back, so stay well inside its 45-day limit. */
const FIRST_DAYS = 30;

export async function lastSync(db: Db): Promise<SyncResult | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, LAST));
  try {
    return row ? (JSON.parse(row.value) as SyncResult) : null;
  } catch {
    return null;
  }
}

let running: Promise<SyncResult | null> | null = null;

/**
 * Brings new transactions in from SimpleFIN for every linked account.
 * One sync at a time; a second caller waits for the first.
 * With auto, it does nothing if the last sync was under 6 hours ago.
 */
export function syncBank(db: Db, opts: { auto?: boolean } = {}): Promise<SyncResult | null> {
  running ??= run(db, opts).finally(() => {
    running = null;
  });
  return running;
}

/**
 * Rows synced before names were split from their "Debit Card:" or "ACH:"
 * prefix get the same cleanup now. Vendor names and categories follow on
 * the next page visit.
 */
export async function repairFeedNames(db: Db): Promise<number> {
  const rows = await db
    .select({ id: transactions.id, description: transactions.description, type: transactions.type, amountCents: transactions.amountCents })
    .from(transactions)
    .where(like(transactions.dedupeKey, "f|%"));
  let fixed = 0;
  for (const r of rows) {
    const split = splitFeedName(r.description, r.amountCents);
    if (split.description === r.description) continue;
    await db.update(transactions).set({ description: split.description, type: r.type || split.type }).where(eq(transactions.id, r.id));
    fixed++;
  }
  return fixed;
}

async function run(db: Db, { auto = false }: { auto?: boolean }): Promise<SyncResult | null> {
  await repairFeedNames(db);
  const links = await getLinks(db);
  const ids = Object.keys(links);
  if (!ids.length) return null;
  if (auto) {
    const last = await lastSync(db);
    if (last && Date.now() - Date.parse(last.at) < AUTO_EVERY_MS) return null;
  }

  const today = localToday();
  const mine = await db.select().from(accounts).where(inArray(accounts.id, Object.values(links)));
  const kinds = new Map(mine.filter((a) => !a.archived).map((a) => [a.id, a.kind]));

  // Start a week before the oldest "newest row" among linked accounts.
  let start = addDays(today, -FIRST_DAYS);
  const newestOf = new Map<number, string | null>();
  for (const accountId of kinds.keys()) {
    const [newest] = await db.select({ d: transactions.postedOn }).from(transactions).where(eq(transactions.accountId, accountId)).orderBy(desc(transactions.postedOn)).limit(1);
    newestOf.set(accountId, newest?.d ?? null);
  }
  const froms = [...newestOf.values()].map((d) => (d ? addDays(d, -OVERLAP_DAYS) : addDays(today, -FIRST_DAYS)));
  if (froms.length) start = froms.sort()[0];
  if (start < addDays(today, -FIRST_DAYS)) start = addDays(today, -FIRST_DAYS);

  const { accounts: remote, errors } = await fetchAccounts(db, { startDate: start, accountIds: ids });
  const result: SyncResult = { at: new Date().toISOString(), added: 0, alreadyHad: 0, pending: 0, errors: [...errors] };

  for (const r of remote) {
    const accountId = links[r.id];
    const kind = kinds.get(accountId);
    if (!kind) continue;
    const card = kind === "credit_card";
    // Rows keep money against you as negative. Some banks report a card's
    // balance owed as a positive number; turn that around.
    const balanceCents = card && r.balanceCents > 0 ? -r.balanceCents : r.balanceCents;

    const saved = await db
      .select({ key: transactions.dedupeKey, date: transactions.postedOn, amountCents: transactions.amountCents, description: transactions.description, type: transactions.type, balanceCents: transactions.balanceCents })
      .from(transactions)
      .where(and(eq(transactions.accountId, accountId), gte(transactions.postedOn, addDays(start, -400))));
    // Matching uses the recent window; names and types are learned from a year of history.
    const recent = saved.filter((s) => s.date >= addDays(start, -3));
    const plan = planFeed(r.transactions, recent, balanceCents, saved);
    result.alreadyHad += plan.alreadyHad;
    result.pending += plan.pending;
    if (plan.rows.length) {
      result.added += await saveRows(
        db,
        accountId,
        { fileName: "Bank sync", fileHash: `sync|${result.at}`, rowCount: r.transactions.length, firstDate: plan.rows[0].postedOn, lastDate: plan.rows.at(-1)!.postedOn },
        plan.rows,
        { card, setsBalance: false },
      );
    }
    // The bank's own balance, as of its date, unless a newer one is saved.
    const asOf = r.balanceDate > today ? today : r.balanceDate;
    const [newest] = await db.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf)).limit(1);
    const owed = card ? -balanceCents : balanceCents;
    if (!newest || newest.asOf < asOf) await db.insert(balances).values({ accountId, asOf, balanceCents: owed });
    else if (newest.asOf === asOf && newest.balanceCents !== owed) await db.update(balances).set({ balanceCents: owed }).where(eq(balances.id, newest.id));
  }

  const value = JSON.stringify(result);
  await db.insert(settings).values({ key: LAST, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  return result;
}
