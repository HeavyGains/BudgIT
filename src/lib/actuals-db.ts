import "server-only";
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, bills, budgets, forecastLines, forecastMonths, transactions, unforeseen } from "@/db/schema";
import { MATCH_DAYS, OTHER_ROWS, type MonthData, type PlanLine, type RealTx } from "./actuals";
import { billCharges, dataEnd, findBills, pickRow, type BillCharge } from "./bills-db";
import { budgetLabel, spends, TRANSFERS } from "./budgets-db";
import { BUDGET_DAYS, suggest, type Spend } from "./budgets";
import { categoryLists, isCategory } from "./categories-db";
import { forecastInputs } from "./expected";
import { listExpected } from "./expected-db";
import { forecast, type Drip, type ForecastEvent, type Repeat } from "./forecast";
import { deposits, findPaychecks, type Deposit } from "./forecast-db";
import { addDays, amountsOf, isCadence } from "./recurrence";
import { splitsFor } from "./splits-db";
import { daysInMonth, monthOf, monthStart } from "./usual";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Whole months shown besides the current one. */
const MONTHS_BACK = 5;
/** A forecast is saved this early in its month; after that it is redone from what was known on the 1st. */
const SAVE_BY_DAY = 7;

function idList(text: string): number[] {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

/** Everything a month's forecast is worked out from, loaded once for all the months shown. */
async function loadHistory(db: Db, checkingId: number, asOf: string) {
  const [charges, checkingIds, paid, spent, billRows, budgetRows, items, { spending }, open] = await Promise.all([
    billCharges(db),
    db.select({ id: transactions.id }).from(transactions).where(eq(transactions.accountId, checkingId)),
    deposits(db, checkingId),
    spends(db, asOf, (MONTHS_BACK + 1) * 31 + BUDGET_DAYS),
    db.select().from(bills),
    db.select().from(budgets),
    listExpected(db),
    categoryLists(db),
    db.select().from(accounts).where(eq(accounts.archived, false)).orderBy(accounts.id),
  ]);
  return { charges, checkingIds: new Set(checkingIds.map((t) => t.id)), paid, spent, billRows, budgetRows, items, spending, card: open.find((a) => a.kind === "credit_card") };
}

type History = Awaited<ReturnType<typeof loadHistory>>;

/**
 * The checking forecast for a month, made only from transactions before its
 * 1st, the same way Home makes one. Your budgets, bill amounts and
 * categories are the ones you have now: older choices aren't kept.
 */
function planMonth(h: History, month: string): PlanLine[] {
  const start = `${month}-01`;
  const eve = addDays(start, -1);
  const days = daysInMonth(start);
  const lines: PlanLine[] = [];
  // Home's forecast does the dating. Something already late lands on the 1st.
  const events = (repeats: Repeat[], drips: Drip[], once: ForecastEvent[] = []) =>
    forecast(0, eve, repeats, drips, days, once).events.map((e) => ({ on: e.date < start ? start : e.date, cents: e.cents, label: e.label }));

  const found = findBills(h.charges.filter((c: BillCharge) => c.date < start), eve).filter((f) => f.active);
  const billTx = new Set<number>();
  for (const f of found) {
    const row = pickRow(f, h.billRows.filter((r) => r.match === f.match));
    if (row?.status === "ignored" || (f.confidence === "low" && row?.status !== "confirmed")) continue;
    for (const c of f.charges) billTx.add(c.id);
    if (!h.checkingIds.has(f.charges[f.charges.length - 1].id) || !isCadence(f.cadence)) continue;
    const skips = new Set(idList(row?.skipTxIds ?? "[]"));
    const usual = f.charges.filter((c) => !skips.has(c.id));
    const cents = -(row?.userCents ?? (usual.length ? amountsOf(usual).typicalCents : f.typicalCents));
    const next = row?.userNextDate && row.userNextDate >= start ? row.userNextDate : f.nextDate;
    const r: Repeat = { label: f.vendor, cadence: f.cadence, anchorDay: f.anchorDay, next, cents, lowCents: cents, highCents: cents, kind: "bill" };
    for (const e of events([r], [])) lines.push({ kind: "bill", label: e.label, match: f.match, category: null, on: e.on, cents: e.cents });
  }

  for (const p of findPaychecks(h.paid.filter((d: Deposit) => d.date < start), eve)) {
    for (const e of events([p], [])) lines.push({ kind: "pay", label: e.label, match: p.match, category: null, on: e.on, cents: e.cents });
  }

  // Everyday budgets: your amount, or the average of the 90 days before the 1st.
  const saved = new Map(h.budgetRows.map((b) => [b.category, b]));
  const exclude = new Map<string | null, Set<number>>(h.budgetRows.map((b) => [b.category || null, new Set(idList(b.excludeTxIds))]));
  const before: Spend[] = h.spent.filter((s) => s.date < start).map((s) => ({ ...s, bill: billTx.has(s.txId) }));
  const suggested = new Map(suggest(before, eve, exclude).map((s) => [s.category, s]));
  const yours = h.budgetRows.filter((b) => b.monthlyCents !== null && (b.category === "" || b.category === TRANSFERS || h.spending.includes(b.category))).map((b) => b.category || null);
  for (const category of new Set([...suggested.keys(), ...yours])) {
    const row = saved.get(category ?? "");
    const s = suggested.get(category);
    const monthlyCents = Math.round((row?.monthlyCents ?? s?.monthlyCents ?? 0) * (s?.checkingShare ?? 1));
    const pattern = row?.pattern ?? "daily";
    if (monthlyCents <= 0 || pattern === "off") continue;
    const line = { kind: "everyday" as const, label: budgetLabel(category), match: null, category };
    if (pattern === "daily") lines.push({ ...line, on: null, cents: -Math.round((monthlyCents * days) / 30.44) });
    else {
      const last = s?.spends.find((x) => !x.bill)?.date ?? null;
      for (const e of events([], [{ label: line.label, monthlyCents, pattern, day: row?.day, last }])) lines.push({ ...line, on: e.on, cents: e.cents });
    }
  }

  // Plan items you had already added, in their category; and a card payment you had already planned.
  for (const item of h.items.filter((i) => i.createdAt < start)) {
    const { repeats, once } = forecastInputs([item], start);
    for (const e of events(repeats, [], once)) lines.push({ kind: "everyday", label: item.category ?? "Uncategorized", match: null, category: item.category, on: e.on, cents: e.cents });
  }
  const c = h.card;
  if (c?.planCents && c.planOn && c.planSetOn && c.planSetOn < start && monthOf(c.planOn) === month) {
    lines.push({ kind: "card", label: "Card payment", match: OTHER_ROWS.card, category: null, on: c.planOn, cents: -c.planCents });
  }
  return lines;
}

async function checkingAccount(db: Db) {
  const [row] = await db.select().from(accounts).where(and(eq(accounts.kind, "checking"), eq(accounts.archived, false))).orderBy(accounts.id).limit(1);
  return row ?? null;
}

/**
 * Keeps this month's forecast as it stood at the start, once, so budget
 * changes later in the month don't rewrite what was predicted. Waits for
 * the month's first transaction, so the last of the month before is in.
 * Safe to call on every visit; a page never breaks over it.
 */
export async function saveMonthForecast(db: Db, today: string): Promise<boolean> {
  if (Number(today.slice(8)) > SAVE_BY_DAY) return false;
  const month = monthOf(today);
  const isSaved = async () => (await db.select().from(forecastMonths).where(eq(forecastMonths.month, month))).length > 0;
  try {
    if (await isSaved()) return false;
    const [end, checking] = await Promise.all([dataEnd(db), checkingAccount(db)]);
    if (!checking || !end || end < `${month}-01`) return false;
    const lines = planMonth(await loadHistory(db, checking.id, end), month);
    if (!lines.length) return false;
    // One batch, so when two visits save at once the second fails whole.
    await db.batch([db.insert(forecastMonths).values({ month, takenOn: today }), db.insert(forecastLines).values(lines.map((l) => ({ month, ...l })))]);
    return true;
  } catch (error) {
    if (!(await isSaved().catch(() => false))) console.error("Could not save this month's forecast; trying again on the next visit.", error);
    return false;
  }
}

/** Checking's real transactions from a day on, sorted into what the comparison needs. */
async function realTxs(db: Db, accountId: number, from: string): Promise<RealTx[]> {
  const rows = await db.select().from(transactions).where(and(eq(transactions.accountId, accountId), gte(transactions.postedOn, from))).orderBy(asc(transactions.postedOn), asc(transactions.id));
  const pieces = await splitsFor(db, rows.filter((r) => r.amountCents < 0).map((r) => r.id));
  return rows.map((r) => {
    const label = r.vendor ?? r.description;
    const tx = { id: r.id, date: r.postedOn, label, cents: r.amountCents, match: r.vendorKey?.toLowerCase() ?? null, other: null, parts: [] };
    if (r.flow === "transfer") {
      if (r.flowNote === "Card payment") return { ...tx, match: OTHER_ROWS.card, other: { key: OTHER_ROWS.card, label: "Card payments" } };
      if (r.flowNote?.startsWith("Pass-through")) return { ...tx, match: null, other: { key: OTHER_ROWS.through, label: "Money passing through" } };
      if (r.amountCents > 0) return { ...tx, match: null, other: { key: OTHER_ROWS.movedIn, label: "Money moved in" } };
      return { ...tx, match: null, parts: [{ category: TRANSFERS, label: budgetLabel(TRANSFERS), cents: r.amountCents }] };
    }
    if (r.amountCents > 0) return { ...tx, other: { key: OTHER_ROWS.in, label: "Other money in" } };
    const split = pieces.get(r.id);
    const parts = split?.length ? split.map((p) => ({ category: p.category, cents: p.amountCents })) : [{ category: r.category, cents: r.amountCents }];
    return { ...tx, parts: parts.map((p) => ({ ...p, label: budgetLabel(p.category) })) };
  });
}

/** This month so far and the last few whole months, newest first, each with its forecast and what really happened. */
export async function loadActuals(db: Db): Promise<MonthData[]> {
  const checking = await checkingAccount(db);
  if (!checking) return [];
  const mine = eq(transactions.accountId, checking.id);
  const [[first], [latest]] = await Promise.all([
    db.select({ date: transactions.postedOn }).from(transactions).where(mine).orderBy(asc(transactions.postedOn)).limit(1),
    db.select({ date: transactions.postedOn }).from(transactions).where(mine).orderBy(desc(transactions.postedOn)).limit(1),
  ]);
  if (!first || !latest) return [];
  const asOf = latest.date;
  // A forecast needs the 90 days before it that everyday budgets average.
  const months = Array.from({ length: MONTHS_BACK + 1 }, (_, back) => monthOf(monthStart(asOf, back))).filter((m) => addDays(`${m}-01`, -BUDGET_DAYS) >= first.date);
  if (!months.length) return [];
  const [h, txs, saved, savedLines, tags] = await Promise.all([
    loadHistory(db, checking.id, asOf),
    realTxs(db, checking.id, `${months[months.length - 1]}-01`),
    db.select().from(forecastMonths),
    db.select().from(forecastLines),
    db.select().from(unforeseen),
  ]);
  return Promise.all(
    months.map(async (month): Promise<MonthData> => {
      const start = `${month}-01`;
      const last = addDays(start, daysInMonth(start) - 1 + MATCH_DAYS);
      const row = saved.find((s) => s.month === month);
      const [before] = await db.select({ cents: transactions.balanceCents }).from(transactions).where(and(mine, lt(transactions.postedOn, start))).orderBy(desc(transactions.postedOn), desc(transactions.id)).limit(1);
      return {
        month,
        savedOn: row?.takenOn ?? null,
        startCents: before?.cents ?? 0,
        through: asOf,
        lines: row ? savedLines.filter((l) => l.month === month).map(({ kind, label, match, category, on, cents }) => ({ kind, label, match, category, on, cents })) : planMonth(h, month),
        txs: txs.filter((t) => t.date >= start && t.date <= last),
        unforeseen: tags.filter((t) => t.month === month).map((t) => t.category),
      };
    }),
  );
}

/** Tags a row in a month's comparison as unforeseen, or takes the tag off. False when there is no such row. */
export async function setUnforeseen(db: Db, month: string, tag: string, on: boolean): Promise<boolean> {
  const known = tag === "" || tag === TRANSFERS || (Object.values(OTHER_ROWS) as string[]).includes(tag) || (await isCategory(db, tag));
  if (!known) return false;
  if (on) await db.insert(unforeseen).values({ month, category: tag }).onConflictDoNothing();
  else await db.delete(unforeseen).where(and(eq(unforeseen.month, month), eq(unforeseen.category, tag)));
  return true;
}
