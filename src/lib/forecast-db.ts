import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, balances, transactions } from "@/db/schema";
import { billView } from "./bills";
import { dataEnd, listBills } from "./bills-db";
import { dailySpend, forecast, payoff, safeToPay, type Forecast, type Payoff, type Repeat, type SafeToPay } from "./forecast";
import { addDays, cadenceInfo, findSeries, looksStopped, monthlyCents, type Charge } from "./recurrence";

type Db = Awaited<ReturnType<typeof getDb>>;

export type CardBill = { label: string; date: string; cents: number };

export type Home = {
  checking: { name: string; cents: number; asOf: string };
  forecast: Forecast;
  safe: SafeToPay;
  dailySpendCents: number;
  /** Bills charged to the card in the forecast window: they don't move checking. */
  cardBills: CardBill[];
  card: { name: string; cents: number; asOf: string; highCents: number; payoff: Payoff; cardDataDays: number } | null;
};

const notTransfer = sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`;

async function latestBalance(db: Db, accountId: number) {
  const rows = await db.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf), desc(balances.id));
  return { now: rows[0] ?? null, highCents: Math.max(0, ...rows.map((r) => r.balanceCents)) };
}

/** Paychecks and other steady deposits into checking, found the same way bills are. */
async function paychecks(db: Db, accountId: number, asOf: string): Promise<Repeat[]> {
  const rows = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, vendorKey: transactions.vendorKey, vendor: transactions.vendor })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), sql`${transactions.amountCents} > 0`, sql`${transactions.vendorKey} is not null`, notTransfer));
  const byVendor = new Map<string, typeof rows>();
  for (const r of rows) byVendor.set(r.vendorKey!.toLowerCase(), [...(byVendor.get(r.vendorKey!.toLowerCase()) ?? []), r]);
  const out: Repeat[] = [];
  for (const list of byVendor.values()) {
    const charges: Charge[] = list.map((r) => ({ id: r.id, date: r.date, cents: r.cents }));
    for (const s of findSeries(charges)) {
      // Pay that moves week to week reads as "low" confidence for a bill; a long run is still a paycheck.
      if (s.charges.length < 4 || cadenceInfo(s.cadence).days > 32 || looksStopped(s.nextDate, s.cadence, asOf)) continue;
      const last = list.find((r) => r.id === s.charges[s.charges.length - 1].id)!;
      out.push({ label: last.vendor ?? last.vendorKey!, cadence: s.cadence, anchorDay: s.anchorDay, next: s.nextDate, cents: s.typicalCents, lowCents: s.lowCents, highCents: s.highCents, kind: "pay" });
    }
  }
  return out;
}

/** Everything Home needs: the checking forecast, safe to pay, and the card's payoff pace. */
export async function loadHome(db: Db, today: string): Promise<Home | null> {
  const open = await db.select().from(accounts).where(eq(accounts.archived, false)).orderBy(accounts.id);
  const checkingAcct = open.find((a) => a.kind === "checking");
  const end = await dataEnd(db);
  if (!checkingAcct || !end) return null;
  const { now: bal } = await latestBalance(db, checkingAcct.id);
  if (!bal) return null;

  // Bills the Bills screen tracks, sorted by the account their latest charge came from.
  const bills = (await listBills(db)).filter((b) => b.active && b.status !== "ignored" && (b.status === "confirmed" || b.confidence !== "low"));
  const lastTx = bills.map((b) => (JSON.parse(b.txIds) as number[]).at(-1)!).filter(Boolean);
  const txAccount = new Map(
    lastTx.length ? (await db.select({ id: transactions.id, a: transactions.accountId }).from(transactions).where(inArray(transactions.id, lastTx))).map((t) => [t.id, t.a]) : [],
  );
  const billIds = new Set(bills.flatMap((b) => JSON.parse(b.txIds) as number[]));
  const repeats: Repeat[] = await paychecks(db, checkingAcct.id, end);
  const onCard: typeof bills = [];
  for (const b of bills) {
    const v = billView(b, today);
    const r: Repeat = { label: b.vendor, cadence: v.cadence, anchorDay: b.anchorDay, next: v.due, cents: -v.amountCents, lowCents: -Math.max(v.amountCents, b.highCents), highCents: -Math.min(v.amountCents, b.lowCents), kind: "bill" };
    if (b.userCents !== null || b.fixed) Object.assign(r, { lowCents: r.cents, highCents: r.cents });
    const from = txAccount.get((JSON.parse(b.txIds) as number[]).at(-1)!);
    if (from === checkingAcct.id) repeats.push(r);
    else if (open.find((a) => a.id === from)?.kind === "credit_card") onCard.push(b);
  }

  // Everyday checking spending: what is not a transfer and not a bill.
  const since = addDays(end, -7 * 12);
  const outs = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents })
    .from(transactions)
    .where(and(eq(transactions.accountId, checkingAcct.id), sql`${transactions.amountCents} < 0`, gte(transactions.postedOn, since), notTransfer));
  const daily = dailySpend(outs.filter((o) => !billIds.has(o.id)).map((o) => ({ date: o.date, cents: -o.cents })), end);

  const f = forecast(bal.balanceCents, today, repeats, daily);
  const safe = safeToPay(f, checkingAcct.bufferCents ?? 0);
  const cardBills = onCard
    .map((b) => ({ b, v: billView(b, today) }))
    .filter(({ v }) => v.due <= addDays(today, 14))
    .map(({ b, v }) => ({ label: b.vendor, date: v.due, cents: -v.amountCents }));

  const cardAcct = open.find((a) => a.kind === "credit_card");
  let card: Home["card"] = null;
  if (cardAcct) {
    const { now, highCents } = await latestBalance(db, cardAcct.id);
    if (now) {
      // Pace: card payments out of checking over the last 90 days; spending: bills on the card plus card purchases.
      const [paid] = await db
        .select({ c: sql<number>`coalesce(sum(-${transactions.amountCents}), 0)` })
        .from(transactions)
        .where(and(eq(transactions.accountId, checkingAcct.id), eq(transactions.flowNote, "Card payment"), gte(transactions.postedOn, addDays(end, -90))));
      const cardRows = await db
        .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents })
        .from(transactions)
        .where(and(eq(transactions.accountId, cardAcct.id), notTransfer));
      const dates = cardRows.map((r) => r.date).sort();
      const cardDataDays = dates.length ? Math.max(1, (Date.parse(dates.at(-1)!) - Date.parse(dates[0])) / 86_400_000) : 0;
      const billMonthly = onCard.reduce((s, b) => s + monthlyCents(b.userCents ?? b.typicalCents, billView(b, today).cadence), 0);
      // A few days of card history is too little to judge everyday card spending by.
      const everyday = cardDataDays >= 28 ? (cardRows.filter((r) => r.cents < 0 && !billIds.has(r.id)).reduce((s, r) => s - r.cents, 0) * 30.44) / cardDataDays : 0;
      const paidMonthly = Math.round((Number(paid.c) * 30.44) / 90);
      card = { name: cardAcct.name, cents: now.balanceCents, asOf: now.asOf, highCents, cardDataDays, payoff: payoff(now.balanceCents, paidMonthly, Math.round(billMonthly + everyday), today) };
    }
  }
  return { checking: { name: checkingAcct.name, cents: bal.balanceCents, asOf: bal.asOf }, forecast: f, safe, dailySpendCents: daily, cardBills, card };
}
