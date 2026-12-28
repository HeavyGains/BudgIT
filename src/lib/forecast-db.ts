import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, balances, transactions } from "@/db/schema";
import { balanceSeries, monthlyPace, type BalancePoint, type BalanceRow } from "./balance-history";
import { billView, isTracked } from "./bills";
import { budgetLabel, listBudgets } from "./budgets-db";
import { dataEnd, listBills } from "./bills-db";
import { forecast, lowFrom, safeToPay, type Drip, type Forecast, type ForecastEvent, type Repeat, type SafeToPay } from "./forecast";
import { forecastInputs } from "./expected";
import { listExpected } from "./expected-db";
import { loadCardPlan, type CardPlan } from "./card-plan-db";
import { addDays, cadenceInfo, findSeries, looksStopped, type Charge } from "./recurrence";

type Db = Awaited<ReturnType<typeof getDb>>;

export type CardBill = { label: string; date: string; cents: number };

/** A day already gone: checking's balance at the end of it and what posted (on checking and the card). */
export type PastDay = { date: string; cents: number; items: { label: string; cents: number; onCard: boolean }[] };

/** Days of history shown before today on the chart. */
const PAST_DAYS = 30;

export type Home = {
  checking: { name: string; cents: number; asOf: string };
  forecast: Forecast;
  safe: SafeToPay;
  /** Category budgets taken from checking, a month. */
  budgetMonthlyCents: number;
  past: PastDay[];
  /** Bills charged to the card in the forecast window: they don't move checking. */
  cardBills: CardBill[];
  card: {
    id: number;
    name: string;
    cents: number;
    asOf: string;
    highCents: number;
    dueDay: number | null;
    /** For the payoff timeline: APR in basis points and the usual monthly payment, when set. */
    aprBps: number | null;
    payoffMonthlyCents: number | null;
    points: BalancePoint[];
    /** The payment you plan to make, and whether the real one has posted. */
    plan: CardPlan | null;
    roomAfterPlanCents: number | null;
    lowAfterPlanOn: string | null;
    afterPlanUntil: string | null;
  } | null;
  /** Savings balance over time, with where it heads at the recent pace. */
  savings: { name: string; cents: number; monthlyCents: number | null; points: BalancePoint[] } | null;
};

/** Every row of one account with its running balance, sign flipped for a card so owed is positive. */
async function accountRows(db: Db, accountId: number, owed: boolean): Promise<BalanceRow[]> {
  const rows = await db
    .select({ date: transactions.postedOn, balance: transactions.balanceCents, cents: transactions.amountCents, vendor: transactions.vendor, description: transactions.description })
    .from(transactions)
    .where(eq(transactions.accountId, accountId))
    .orderBy(transactions.postedOn, transactions.id);
  const s = owed ? -1 : 1;
  return rows.map((r) => ({ date: r.date, balanceCents: s * r.balance, amountCents: s * r.cents, label: r.vendor ?? r.description }));
}

async function snapshots(db: Db, accountId: number) {
  return (await db.select({ date: balances.asOf, cents: balances.balanceCents }).from(balances).where(eq(balances.accountId, accountId)).orderBy(balances.asOf, balances.id));
}

const notTransfer = sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`;

async function latestBalance(db: Db, accountId: number) {
  const rows = await db.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf), desc(balances.id));
  return { now: rows[0] ?? null, highCents: Math.max(0, ...rows.map((r) => r.balanceCents)) };
}

/** A deposit as paycheck detection sees it. */
export type Deposit = { id: number; date: string; cents: number; vendorKey: string | null; vendor: string | null };

export async function deposits(db: Db, accountId: number): Promise<Deposit[]> {
  return db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, vendorKey: transactions.vendorKey, vendor: transactions.vendor })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), sql`${transactions.amountCents} > 0`, sql`${transactions.vendorKey} is not null`, notTransfer));
}

/** Paychecks and other steady deposits into checking, found the same way bills are. match is the vendorKey, lowercased. */
export function findPaychecks(rows: Deposit[], asOf: string): (Repeat & { match: string })[] {
  const byVendor = new Map<string, typeof rows>();
  for (const r of rows) byVendor.set(r.vendorKey!.toLowerCase(), [...(byVendor.get(r.vendorKey!.toLowerCase()) ?? []), r]);
  const out: (Repeat & { match: string })[] = [];
  for (const [match, list] of byVendor) {
    const charges: Charge[] = list.map((r) => ({ id: r.id, date: r.date, cents: r.cents }));
    for (const s of findSeries(charges)) {
      // Pay that moves week to week reads as "low" confidence for a bill; a long run is still a paycheck.
      if (s.charges.length < 4 || cadenceInfo(s.cadence).days > 32 || looksStopped(s.nextDate, s.cadence, asOf)) continue;
      const last = list.find((r) => r.id === s.charges[s.charges.length - 1].id)!;
      out.push({ match, label: last.vendor ?? last.vendorKey!, cadence: s.cadence, anchorDay: s.anchorDay, next: s.nextDate, cents: s.typicalCents, lowCents: s.lowCents, highCents: s.highCents, kind: "pay" });
    }
  }
  return out;
}

/** The last PAST_DAYS days of checking and today so far, for the chart. */
async function history(db: Db, checkingId: number, cardId: number | null, today: string): Promise<PastDay[]> {
  const from = addDays(today, -PAST_DAYS);
  const ids = cardId === null ? [checkingId] : [checkingId, cardId];
  const rows = await db
    .select({ id: transactions.id, accountId: transactions.accountId, date: transactions.postedOn, cents: transactions.amountCents, balance: transactions.balanceCents, vendor: transactions.vendor, description: transactions.description })
    .from(transactions)
    .where(and(inArray(transactions.accountId, ids), gte(transactions.postedOn, from)))
    .orderBy(transactions.postedOn, transactions.id);
  // The balance going in: the last checking row before the window.
  const [before] = await db
    .select({ balance: transactions.balanceCents })
    .from(transactions)
    .where(and(eq(transactions.accountId, checkingId), sql`${transactions.postedOn} < ${from}`))
    .orderBy(desc(transactions.postedOn), desc(transactions.id))
    .limit(1);
  let cents = before?.balance ?? rows.find((r) => r.accountId === checkingId)?.balance ?? 0;
  const out: PastDay[] = [];
  for (let date = from; date <= today; date = addDays(date, 1)) {
    const items = rows.filter((r) => r.date === date);
    for (const r of items) if (r.accountId === checkingId) cents = r.balance;
    out.push({ date, cents, items: items.map((r) => ({ label: r.vendor ?? r.description, cents: r.cents, onCard: r.accountId !== checkingId })) });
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
  const bills = (await listBills(db)).filter(isTracked);
  const lastTx = bills.map((b) => (JSON.parse(b.txIds) as number[]).at(-1)!).filter(Boolean);
  const txAccount = new Map(
    lastTx.length ? (await db.select({ id: transactions.id, a: transactions.accountId }).from(transactions).where(inArray(transactions.id, lastTx))).map((t) => [t.id, t.a]) : [],
  );
  const repeats: Repeat[] = findPaychecks(await deposits(db, checkingAcct.id), end);
  const onCard: typeof bills = [];
  const cardRepeats: Repeat[] = [];
  for (const b of bills) {
    const v = billView(b, today);
    const r: Repeat = { label: b.vendor, cadence: v.cadence, anchorDay: b.anchorDay, next: v.due, cents: -v.amountCents, lowCents: -Math.max(v.amountCents, b.highCents), highCents: -Math.min(v.amountCents, b.lowCents), kind: "bill" };
    if (b.userCents !== null || b.fixed) Object.assign(r, { lowCents: r.cents, highCents: r.cents });
    const from = txAccount.get((JSON.parse(b.txIds) as number[]).at(-1)!);
    if (from === checkingAcct.id) repeats.push(r);
    else if (open.find((a) => a.id === from)?.kind === "credit_card") {
      onCard.push(b);
      cardRepeats.push(r);
    }
  }

  // Expected items (Plan), like a yearly registration, come out of checking.
  const expectedIn = forecastInputs(await listExpected(db), today);
  repeats.push(...expectedIn.repeats);

  // Category budgets: the part paid from checking comes out of checking; the card part slows the payoff.
  const budgets = (await listBudgets(db)).filter((b) => b.pattern !== "off" && b.useCents > 0);
  const drips: Drip[] = budgets.map((b) => ({ label: budgetLabel(b.category), monthlyCents: Math.round(b.useCents * b.checkingShare), pattern: b.pattern as Drip["pattern"], day: b.day, last: b.spends.find((s) => !s.bill)?.date ?? null }));
  // The card is for occasional big purchases, so no steady card spending is
  // forecast: only bills charged to it and the payment you plan to make.
  const cardAcct = open.find((a) => a.kind === "credit_card");
  const plan = cardAcct ? await loadCardPlan(db, cardAcct, checkingAcct.id, today) : null;
  // Once the real payment posts to checking it's in the balance, so the plan stops counting.
  // Past its day but not posted yet, it still comes out (today).
  const planDate = plan?.status.kind === "upcoming" ? plan.on : plan?.status.kind === "waiting" ? today : null;
  const planEvent: ForecastEvent[] =
    plan && planDate ? [{ date: planDate, label: "Card payment (planned)", cents: -plan.cents, lowCents: -plan.cents, highCents: -plan.cents, kind: "bill" }] : [];

  const buffer = checkingAcct.bufferCents ?? 0;
  // Safe to pay leaves the planned payment out: it's what the plan should fit under.
  const safe = safeToPay(forecast(bal.balanceCents, today, repeats, drips, 90, expectedIn.once), buffer);
  const f = forecast(bal.balanceCents, today, repeats, drips, 90, [...planEvent, ...expectedIn.once]);
  const cardBills = forecast(0, today, cardRepeats, []).events.map((e) => ({ label: e.label, date: e.date, cents: e.cents }));

  const past = await history(db, checkingAcct.id, cardAcct?.id ?? null, today);
  let card: Home["card"] = null;
  if (cardAcct) {
    const { now, highCents } = await latestBalance(db, cardAcct.id);
    if (now) {
      const points = balanceSeries(await accountRows(db, cardAcct.id, true), today, {
        // Card files carry no running balance BudgIT can trust, so work it out from the latest saved one.
        anchor: { date: now.asOf, cents: now.balanceCents },
        steps: [
          ...cardBills.map((b) => ({ date: b.date, cents: -b.cents, label: b.label })),
          // The card's own balance may already have it before checking does.
          ...(plan?.cardHasIt ? [] : planEvent.map((e) => ({ date: e.date, cents: e.cents, label: e.label }))),
        ],
        horizon: 90,
      });
      const afterPlan = planDate ? lowFrom(f, planDate) : null;
      card = {
        id: cardAcct.id,
        name: cardAcct.name,
        cents: now.balanceCents,
        asOf: now.asOf,
        highCents,
        dueDay: cardAcct.dueDay,
        aprBps: cardAcct.aprBps,
        payoffMonthlyCents: cardAcct.payoffMonthlyCents,
        points,
        plan,
        // Checking's worst-case low before the second paycheck, minus the buffer, with the plan in. Negative = below the buffer.
        roomAfterPlanCents: afterPlan ? afterPlan.low.lowCents - buffer : null,
        lowAfterPlanOn: afterPlan?.low.date ?? null,
        afterPlanUntil: afterPlan?.until ?? null,
      };
    }
  }
  const savingsAcct = open.find((a) => a.kind === "savings");
  let savings: Home["savings"] = null;
  if (savingsAcct) {
    const rows = await accountRows(db, savingsAcct.id, false);
    const monthlyCents = monthlyPace(rows, today);
    const points = balanceSeries(rows, today, { snapshots: await snapshots(db, savingsAcct.id), monthlyChangeCents: monthlyCents, horizon: 180, floor: 0 });
    if (points.length) savings = { name: savingsAcct.name, cents: points.filter((p) => !p.future).at(-1)!.cents, monthlyCents, points };
  }
  return { checking: { name: checkingAcct.name, cents: bal.balanceCents, asOf: bal.asOf }, forecast: f, past, safe, budgetMonthlyCents: drips.reduce((t, d) => t + d.monthlyCents, 0), cardBills, card, savings };
}
