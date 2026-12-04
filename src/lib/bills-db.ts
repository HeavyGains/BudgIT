import "server-only";
import { and, eq, inArray, max, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { bills, transactions, type BillRow } from "@/db/schema";
import { addDays, findSeries, isCadence, looksStopped, type Charge, type Series } from "./recurrence";
import { splitsFor } from "./splits-db";

type Db = Awaited<ReturnType<typeof getDb>>;

type Found = Series & { match: string; vendor: string; category: string | null; active: boolean };

/** The last day there is imported data for: "stopped" is judged against it, not today. */
export async function dataEnd(db: Db): Promise<string | null> {
  const [row] = await db.select({ d: max(transactions.postedOn) }).from(transactions);
  return row?.d ?? null;
}

/** Every bill in your spending history, active or seemingly stopped. */
async function detect(db: Db, asOf: string): Promise<Found[]> {
  const rows = await db
    .select({
      id: transactions.id,
      date: transactions.postedOn,
      amountCents: transactions.amountCents,
      vendorKey: transactions.vendorKey,
      vendor: transactions.vendor,
      category: transactions.category,
    })
    .from(transactions)
    .where(and(sql`${transactions.amountCents} < 0`, sql`${transactions.vendorKey} is not null`, sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`));
  const byVendor = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.vendorKey!.toLowerCase();
    byVendor.set(key, [...(byVendor.get(key) ?? []), r]);
  }
  const info = new Map(rows.map((r) => [r.id, r]));
  const found: Found[] = [];
  for (const [match, list] of byVendor) {
    const charges: Charge[] = list.map((r) => ({ id: r.id, date: r.date, cents: -r.amountCents }));
    const series = findSeries(charges).map((s) => ({ s, active: !looksStopped(s.nextDate, s.cadence, asOf) }));
    for (const { s, active } of series) {
      // A stopped series only matters when it was clearly a bill, and not
      // when the same bill carries on at a new price (a plan change).
      if (!active && (s.confidence === "low" || !(s.fixed || s.charges.length >= 5))) continue;
      if (!active && series.some((o) => o.active && o.s.cadence === s.cadence && o.s.charges[0].date >= s.lastDate)) continue;
      const latest = info.get(s.charges[s.charges.length - 1].id)!;
      found.push({ ...s, match, vendor: latest.vendor ?? latest.vendorKey ?? match, category: latest.category, active });
    }
  }
  // A split bill (USAA's auto and renters halves) shows the split's categories.
  const splits = await splitsFor(db, found.map((f) => f.charges[f.charges.length - 1].id));
  for (const f of found) {
    const pieces = splits.get(f.charges[f.charges.length - 1].id);
    if (pieces?.length) {
      const names = [...pieces].sort((a, b) => a.amountCents - b.amountCents).map((p) => p.category ?? "Uncategorized");
      f.category = [...new Set(names)].join(" + ");
    }
  }
  return found;
}

function ids(row: BillRow): number[] {
  try {
    return JSON.parse(row.txIds) as number[];
  } catch {
    return [];
  }
}

/** The saved bill a found series is, if any: one sharing charges, else the same cadence at a similar amount. */
function pickRow(f: Found, rows: BillRow[]): BillRow | undefined {
  const mine = new Set(f.charges.map((c) => c.id));
  const shared = rows.find((r) => ids(r).some((id) => mine.has(id)));
  if (shared) return shared;
  let best: BillRow | undefined;
  for (const r of rows) {
    if (r.cadence !== f.cadence) continue;
    const gap = Math.abs(r.typicalCents - f.typicalCents) / Math.max(r.typicalCents, f.typicalCents, 1);
    if (gap > 0.5) continue;
    if (!best || gap < Math.abs(best.typicalCents - f.typicalCents) / Math.max(best.typicalCents, f.typicalCents, 1)) best = r;
  }
  return best;
}

/**
 * Finds bills in your history and saves them, keeping what you chose
 * (confirmed, not a bill, your amount). Cheap enough to run on each
 * Bills visit, so a new import shows up right away. A suggestion that is
 * no longer found goes; one you confirmed or dismissed stays, marked stopped.
 */
export async function refreshBills(db: Db): Promise<void> {
  const asOf = await dataEnd(db);
  if (!asOf) return;
  const [found, saved] = await Promise.all([detect(db, asOf), db.select().from(bills)]);
  const byMatch = new Map<string, BillRow[]>();
  for (const r of saved) byMatch.set(r.match, [...(byMatch.get(r.match) ?? []), r]);
  const kept = new Set<number>();
  const inserts: (typeof bills.$inferInsert)[] = [];
  const updates: { id: number; set: Partial<typeof bills.$inferInsert> }[] = [];

  // Longer series claim their saved row first.
  for (const f of [...found].sort((a, b) => b.charges.length - a.charges.length)) {
    const fields = {
      match: f.match,
      vendor: f.vendor,
      category: f.category,
      cadence: f.cadence,
      fixed: f.fixed,
      typicalCents: f.typicalCents,
      lowCents: f.lowCents,
      highCents: f.highCents,
      anchorDay: f.anchorDay,
      firstDate: f.charges[0].date,
      lastDate: f.lastDate,
      nextDate: f.nextDate,
      count: f.charges.length,
      confidence: f.confidence,
      txIds: JSON.stringify(f.charges.map((c) => c.id)),
      active: f.active,
    };
    const row = pickRow(f, (byMatch.get(f.match) ?? []).filter((r) => !kept.has(r.id)));
    if (!row) {
      inserts.push(fields);
      continue;
    }
    kept.add(row.id);
    // Your next date stands until a charge lands near or after it.
    const userNextDate = row.userNextDate && f.lastDate < addDays(row.userNextDate, -5) ? row.userNextDate : null;
    const set: Partial<typeof bills.$inferInsert> = {};
    for (const [k, v] of Object.entries({ ...fields, userNextDate }) as [keyof typeof fields, unknown][]) {
      if (row[k] !== v) (set as Record<string, unknown>)[k] = v;
    }
    if (Object.keys(set).length) updates.push({ id: row.id, set: { ...set, updatedAt: new Date().toISOString().replace("T", " ").slice(0, 19) } });
  }

  const gone = saved.filter((r) => !kept.has(r.id));
  const drop = gone.filter((r) => r.status === "suggested").map((r) => r.id);
  const stale = gone.filter((r) => r.status !== "suggested" && r.active).map((r) => r.id);
  if (!inserts.length && !updates.length && !drop.length && !stale.length) return;
  await db.transaction(async (t) => {
    if (inserts.length) await t.insert(bills).values(inserts);
    for (const u of updates) await t.update(bills).set(u.set).where(eq(bills.id, u.id));
    if (drop.length) await t.delete(bills).where(inArray(bills.id, drop));
    if (stale.length) await t.update(bills).set({ active: false }).where(inArray(bills.id, stale));
  });
}

export async function listBills(db: Db): Promise<BillRow[]> {
  const rows = await db.select().from(bills);
  return rows.filter((r) => isCadence(r.cadence));
}

/** The latest few charges of each bill, for its details. */
export async function recentCharges(db: Db, rows: BillRow[], per = 6): Promise<Map<number, { id: number; date: string; cents: number }[]>> {
  const want = new Map(rows.map((r) => [r.id, ids(r).slice(-per)]));
  const all = [...new Set([...want.values()].flat())];
  const out = new Map<number, { id: number; date: string; cents: number }[]>();
  if (!all.length) return out;
  const txs = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents })
    .from(transactions)
    .where(inArray(transactions.id, all));
  const byId = new Map(txs.map((t) => [t.id, { ...t, cents: -t.cents }]));
  for (const [billId, list] of want) out.set(billId, list.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).reverse());
  return out;
}

export async function setBillStatus(db: Db, ids: number[], status: BillRow["status"]) {
  if (ids.length) await db.update(bills).set({ status }).where(inArray(bills.id, ids));
}

/** Your amount and next date for a bill; null clears each back to BudgIT's. Confirms it too. */
export async function editBill(db: Db, id: number, userCents: number | null, userNextDate: string | null) {
  await db.update(bills).set({ userCents, userNextDate, status: "confirmed" }).where(eq(bills.id, id));
}
