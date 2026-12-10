import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, budgets, categories, categoryGroups, expected, proposals, transactions } from "@/db/schema";
import { billView, isTracked, localToday } from "../bills";
import { dataEnd, listBills } from "../bills-db";
import { budgetLabel, budgetNotes, listBudgets, TRANSFERS, TRANSFERS_LABEL } from "../budgets-db";
import { listCategories, listGroups } from "../categories-db";
import { isDate, nextDate, whenText } from "../expected";
import { listExpected } from "../expected-db";
import { loadCardPlan } from "../card-plan-db";
import { cadenceInfo } from "../recurrence";
import { inCategory, splitsFor } from "../splits-db";
import { cleanCategoryName } from "../categories";

type Db = Awaited<ReturnType<typeof getDb>>;
type Tool = Anthropic.Beta.BetaTool;

const dollars = (cents: number) => Math.round(cents) / 100;
const PATTERNS = ["daily", "weekly", "monthly", "every", "off"] as const;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const why = { type: "string", description: "One or two sentences for Jason on why, with the numbers behind it." };

/** What the AI can call. Read tools answer at once; propose_ tools only queue a change for Jason to confirm. */
export const TOOLS: Tool[] = [
  {
    name: "get_setup",
    description:
      "Everything about how the budget is set up: category groups and categories, each spending category's monthly budget (Jason's amount or BudgIT's suggestion), its pattern and day, its bills, and Jason's note for it; expected items on the Plan; accounts; the date range of imported data. Call this first in a conversation.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "search_transactions",
    description:
      "Find posted transactions, newest first. Amounts are dollars, negative = money out. Split transactions list their pieces. Transfers between Jason's own accounts are left out unless include_transfers is true.",
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Matches the vendor name or bank description, case ignored." },
        category: { type: "string", description: "Only this category. Use \"Uncategorized\" for none." },
        from: { type: "string", description: "First date, YYYY-MM-DD." },
        to: { type: "string", description: "Last date, YYYY-MM-DD." },
        direction: { type: "string", enum: ["out", "in", "any"], description: "Money out, in, or both. Default any." },
        include_transfers: { type: "boolean" },
        limit: { type: "integer", description: "Default 60, at most 300." },
      },
    },
  },
  {
    name: "spending_by_month",
    description:
      "Money out per category per calendar month (split pieces counted in their own categories, transfers left out), plus each category's transaction count. Good for spotting trends and new patterns.",
    input_schema: {
      type: "object",
      properties: {
        months: { type: "integer", description: "How many months back, counting this one. Default 6, at most 24." },
        category: { type: "string", description: "Only this category." },
      },
    },
  },
  {
    name: "list_bills",
    description: "Recurring bills BudgIT tracks (found from history): vendor, category, how often, amount, next due date, and Jason's note.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "propose_create_category",
    description: "Propose a new category at the end of a group. A category takes its group's kind (spending or income).",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, group: { type: "string", description: "An existing group's name." }, why },
      required: ["name", "group", "why"],
    },
  },
  {
    name: "propose_create_group",
    description: "Propose a new, empty category group.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, kind: { type: "string", enum: ["spending", "income"] }, why },
      required: ["name", "kind", "why"],
    },
  },
  {
    name: "propose_rename_category",
    description: "Propose renaming a category. Its transactions, rules, budget and notes follow the new name.",
    input_schema: {
      type: "object",
      properties: { category: { type: "string" }, new_name: { type: "string" }, why },
      required: ["category", "new_name", "why"],
    },
  },
  {
    name: "propose_move_category",
    description: "Propose moving a category into another group.",
    input_schema: {
      type: "object",
      properties: { category: { type: "string" }, group: { type: "string" }, why },
      required: ["category", "group", "why"],
    },
  },
  {
    name: "propose_set_budget",
    description:
      "Propose a spending category's everyday budget: the monthly amount (not counting its tracked bills, which are forecast on their own) and when it comes out of checking. pattern daily = spread over each day; weekly = once a week on day 0-6 (0 = Sunday); monthly = once a month on day 1-31; every = one charge every `day` days (2-90), counted from the last charge, for things like fill-ups every 11 days; off = not forecast. monthly_amount null goes back to BudgIT's suggestion (the last 90 days' average). For money moved out of checking to cash or savings use category \"Cash and transfers out\".",
    input_schema: {
      type: "object",
      properties: {
        category: { type: "string" },
        monthly_amount: { type: ["number", "null"], description: "Dollars a month, or null for BudgIT's suggestion." },
        pattern: { type: "string", enum: [...PATTERNS] },
        day: { type: ["integer", "null"], description: "Weekday 0-6 for weekly, day of month 1-31 for monthly, days apart 2-90 for every, else null." },
        why,
      },
      required: ["category", "monthly_amount", "pattern", "day", "why"],
    },
  },
  {
    name: "propose_set_note",
    description: "Propose saving (or replacing) Jason's note on a category, which says how it should be forecast. An empty note clears it.",
    input_schema: {
      type: "object",
      properties: { category: { type: "string" }, note: { type: "string" }, why },
      required: ["category", "note", "why"],
    },
  },
  {
    name: "propose_add_expected",
    description:
      "Propose an expected item for the Plan: a known cost that is not in the history yet, like a car's DMV registration. yearly repeats every year on the month and day of date; once happens on date only. The checking forecast counts it. Make one item per thing (one per car), each on its own date.",
    input_schema: {
      type: "object",
      properties: {
        label: { type: "string", description: "Like \"DMV registration: Tacoma\"." },
        amount: { type: "number", description: "Dollars, more than 0." },
        date: { type: "string", description: "YYYY-MM-DD: the next (or only) date." },
        repeat: { type: "string", enum: ["yearly", "once"] },
        category: { type: ["string", "null"], description: "Spending category it belongs to, or null." },
        note: { type: ["string", "null"] },
        why,
      },
      required: ["label", "amount", "date", "repeat", "category", "note", "why"],
    },
  },
  {
    name: "propose_remove_expected",
    description: "Propose removing an expected item from the Plan, by its id from get_setup.",
    input_schema: { type: "object", properties: { id: { type: "integer" }, why }, required: ["id", "why"] },
  },
  {
    name: "propose_recategorize",
    description:
      "Propose moving a transaction to another category. With every_from_vendor true it becomes the vendor's rule, so every past and future charge from that vendor moves too.",
    input_schema: {
      type: "object",
      properties: { transaction_id: { type: "integer" }, category: { type: "string" }, every_from_vendor: { type: "boolean" }, why },
      required: ["transaction_id", "category", "every_from_vendor", "why"],
    },
  },
  {
    name: "propose_link_card_payment",
    description:
      "Propose marking a checking transaction as the card payment Jason planned on Home (card_plan in get_setup), when BudgIT didn't match it by itself. Once applied, the forecast stops counting the plan because the payment is already in the checking balance.",
    input_schema: { type: "object", properties: { transaction_id: { type: "integer" }, why }, required: ["transaction_id", "why"] },
  },
  {
    name: "propose_leave_out",
    description:
      "Propose leaving a one-off charge out of its category's suggested budget (it stays in history; it just doesn't raise the average). Never for Zelle or payments to people: those are real spending.",
    input_schema: {
      type: "object",
      properties: { transaction_id: { type: "integer" }, category: { type: "string" }, why },
      required: ["transaction_id", "category", "why"],
    },
  },
];

// ---------------------------------------------------------------------------
// Read tools

type Input = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

async function getSetup(db: Db) {
  const [groups, cats, list, notes, items, accts, end] = await Promise.all([
    listGroups(db),
    listCategories(db),
    listBudgets(db),
    budgetNotes(db),
    listExpected(db),
    db.select().from(accounts).where(eq(accounts.archived, false)),
    dataEnd(db),
  ]);
  const [first] = await db.select({ d: sql<string>`min(${transactions.postedOn})` }).from(transactions);
  const budgetBy = new Map(list.map((b) => [b.category ?? "", b]));
  const today = localToday();
  const budgetOf = (key: string) => {
    const b = budgetBy.get(key);
    return {
      budget_a_month: b ? dollars(b.useCents) : 0,
      budgit_suggests: b ? dollars(b.monthlyCents) : 0,
      jasons_amount: b?.yours ?? false,
      pattern: b?.pattern ?? "daily",
      day: b?.day ?? null,
      paid_from_checking_share: b ? Math.round(b.checkingShare * 100) / 100 : 1,
      bills_a_month: b ? dollars(b.billMonthlyCents) : 0,
      bills: b?.bills.map((x) => `${x.vendor} (${x.cadence}, $${dollars(-x.amountCents)})`) ?? [],
      note: notes.get(key) ?? null,
    };
  };
  const card = accts.find((a) => a.kind === "credit_card");
  const checking = accts.find((a) => a.kind === "checking");
  const plan = card && checking ? await loadCardPlan(db, card, checking.id, today) : null;
  return {
    today,
    card_plan: plan && {
      amount: dollars(plan.cents),
      date: plan.on,
      status: plan.status.kind,
      status_means: {
        paid: "matched to a posted checking payment; the forecast no longer counts it",
        upcoming: "still ahead; the forecast takes it out on its date",
        waiting: "its date passed and no matching payment posted to checking yet; the forecast takes it out today",
        missed: "more than 5 days past with no matching payment; the forecast stopped counting it",
      }[plan.status.kind],
      paid_by: plan.status.kind === "paid" ? { transaction_id: plan.status.tx.id, date: plan.status.tx.date, amount: dollars(plan.status.tx.cents), description: plan.status.tx.description } : null,
      possible_payments: plan.choices.map((c) => ({ transaction_id: c.id, date: c.date, amount: dollars(c.cents), description: c.description })),
    },
    data_from: first?.d ?? null,
    data_to: end,
    accounts: accts.map((a) => ({ name: a.name, kind: a.kind })),
    groups: groups.map((g) => ({
      group: g.name,
      kind: g.kind,
      categories: cats
        .filter((c) => c.groupId === g.id)
        .map((c) => (c.kind === "spending" ? { category: c.name, ...budgetOf(c.name) } : { category: c.name })),
    })),
    other_budgets: [{ category: TRANSFERS_LABEL, ...budgetOf(TRANSFERS) }, { category: "Uncategorized", ...budgetOf("") }],
    plan_expected_items: items.map((e) => ({
      id: e.id,
      label: e.label,
      amount: dollars(e.amountCents),
      when: whenText(e),
      date: e.on,
      repeat: e.repeat,
      next: nextDate(e, today),
      category: e.category,
      note: e.note,
    })),
  };
}

async function searchTransactions(db: Db, input: Input) {
  const where: SQL[] = [];
  const text = str(input.text);
  if (text) where.push(sql`(lower(coalesce(${transactions.vendor}, '')) like ${`%${text.toLowerCase()}%`} or lower(${transactions.description}) like ${`%${text.toLowerCase()}%`})`);
  const category = str(input.category);
  if (category) where.push(inCategory(category.toLowerCase() === "uncategorized" ? null : category));
  if (isDate(str(input.from))) where.push(gte(transactions.postedOn, str(input.from)));
  if (isDate(str(input.to))) where.push(lte(transactions.postedOn, str(input.to)));
  if (input.direction === "out") where.push(sql`${transactions.amountCents} < 0`);
  if (input.direction === "in") where.push(sql`${transactions.amountCents} > 0`);
  if (input.include_transfers !== true) where.push(sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`);
  const limit = Math.min(300, Math.max(1, int(input.limit) ?? 60));
  const rows = await db
    .select({
      id: transactions.id,
      date: transactions.postedOn,
      vendor: transactions.vendor,
      description: transactions.description,
      cents: transactions.amountCents,
      category: transactions.category,
      flow: transactions.flow,
      flowNote: transactions.flowNote,
      account: accounts.name,
    })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(transactions.postedOn), desc(transactions.id))
    .limit(limit + 1);
  const pieces = await splitsFor(db, rows.map((r) => r.id));
  return {
    more_than_shown: rows.length > limit,
    transactions: rows.slice(0, limit).map((r) => ({
      id: r.id,
      date: r.date,
      vendor: r.vendor ?? r.description,
      bank_text: r.description.slice(0, 60),
      amount: dollars(r.cents),
      account: r.account,
      ...(pieces.has(r.id)
        ? { split: pieces.get(r.id)!.map((p) => ({ category: p.category ?? "Uncategorized", amount: dollars(p.amountCents) })) }
        : { category: r.category ?? "Uncategorized" }),
      ...(r.flow === "transfer" ? { transfer: r.flowNote ?? true } : {}),
    })),
  };
}

async function spendingByMonth(db: Db, input: Input) {
  const end = (await dataEnd(db)) ?? localToday();
  const months = Math.min(24, Math.max(1, int(input.months) ?? 6));
  const [y, m] = end.split("-").map(Number);
  const startIndex = y * 12 + (m - 1) - (months - 1);
  const from = `${Math.floor(startIndex / 12)}-${String((startIndex % 12) + 1).padStart(2, "0")}-01`;
  const rows = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, category: transactions.category })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(and(gte(transactions.postedOn, from), eq(accounts.archived, false), sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`));
  const pieces = await splitsFor(db, rows.map((r) => r.id));
  const want = str(input.category);
  const table = new Map<string, { months: Map<string, number>; count: number }>();
  for (const r of rows) {
    const parts = pieces.get(r.id)?.map((p) => ({ category: p.category, cents: p.amountCents })) ?? [{ category: r.category, cents: r.cents }];
    for (const p of parts) {
      if (p.cents >= 0) continue;
      const name = p.category ?? "Uncategorized";
      if (want && name.toLowerCase() !== want.toLowerCase()) continue;
      const entry = table.get(name) ?? { months: new Map(), count: 0 };
      const month = r.date.slice(0, 7);
      entry.months.set(month, (entry.months.get(month) ?? 0) - p.cents);
      entry.count += 1;
      table.set(name, entry);
    }
  }
  return {
    note: `Data runs to ${end}, so the last month may be partial.`,
    categories: [...table]
      .map(([category, e]) => ({ category, transactions: e.count, by_month: Object.fromEntries([...e.months].sort().map(([k, v]) => [k, dollars(v)])) }))
      .sort((a, b) => b.transactions - a.transactions),
  };
}

async function listBillsTool(db: Db) {
  const today = localToday();
  return (await listBills(db)).filter(isTracked).map((b) => {
    const v = billView(b, today);
    return { id: b.id, vendor: b.vendor, category: b.category, how_often: cadenceInfo(v.cadence).label, amount: dollars(v.amountCents), next_due: v.due, note: b.note, status: b.status };
  });
}

// ---------------------------------------------------------------------------
// Proposals: checked now, saved for Jason, applied only when he says so.

export type ProposalInput = { kind: string; payload: Record<string, unknown>; summary: string };

async function category(db: Db, name: string) {
  const [row] = await db.select().from(categories).where(sql`lower(${categories.name}) = lower(${name})`);
  return row ?? null;
}

async function group(db: Db, name: string) {
  const [row] = await db.select().from(categoryGroups).where(sql`lower(${categoryGroups.name}) = lower(${name})`);
  return row ?? null;
}

/** The budget key for a category name the AI gave: a spending category, transfers, or "" for Uncategorized. */
async function budgetKey(db: Db, name: string): Promise<string | null> {
  if (name.toLowerCase() === TRANSFERS_LABEL.toLowerCase() || name === TRANSFERS) return TRANSFERS;
  if (name.toLowerCase() === "uncategorized") return "";
  const c = await category(db, name);
  return c?.kind === "spending" ? c.name : null;
}

function patternText(pattern: string, day: number | null): string {
  if (pattern === "off") return "not forecast";
  if (pattern === "weekly") return `every ${WEEKDAYS[day ?? 0]}`;
  if (pattern === "monthly") return `on day ${day ?? 1} each month`;
  if (pattern === "every") return `every ${day ?? 7} days`;
  return "spread over each day";
}

/** Checks one propose_ call. Returns the proposal to save, or a problem for the AI to fix. */
async function check(db: Db, name: string, input: Input): Promise<ProposalInput | string> {
  switch (name) {
    case "propose_create_category": {
      const n = cleanCategoryName(str(input.name));
      const g = await group(db, str(input.group));
      if (!n) return "Give the category a name.";
      if (await category(db, n)) return `There is already a category named ${n}.`;
      if (!g) return `There is no group named ${str(input.group)}.`;
      return { kind: "create_category", payload: { name: n, groupId: g.id }, summary: `New category ${n} in ${g.name}` };
    }
    case "propose_create_group": {
      const n = cleanCategoryName(str(input.name));
      const kind = input.kind === "income" ? "income" : "spending";
      if (!n) return "Give the group a name.";
      if (await group(db, n)) return `There is already a group named ${n}.`;
      return { kind: "create_group", payload: { name: n, kind }, summary: `New ${kind} group ${n}` };
    }
    case "propose_rename_category": {
      const c = await category(db, str(input.category));
      const n = cleanCategoryName(str(input.new_name));
      if (!c) return `There is no category named ${str(input.category)}.`;
      if (!n) return "Give the new name.";
      return { kind: "rename_category", payload: { id: c.id, name: n }, summary: `Rename ${c.name} to ${n}` };
    }
    case "propose_move_category": {
      const c = await category(db, str(input.category));
      const g = await group(db, str(input.group));
      if (!c) return `There is no category named ${str(input.category)}.`;
      if (!g) return `There is no group named ${str(input.group)}.`;
      return { kind: "move_category", payload: { id: c.id, groupId: g.id }, summary: `Move ${c.name} to ${g.name}` };
    }
    case "propose_set_budget": {
      const key = await budgetKey(db, str(input.category));
      if (key === null) return `${str(input.category)} is not a spending category.`;
      const pattern = PATTERNS.find((p) => p === input.pattern);
      if (!pattern) return "pattern must be daily, weekly, monthly or off.";
      const amount = input.monthly_amount;
      if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)) return "monthly_amount must be dollars (0 or more) or null.";
      const cents = amount === null ? null : Math.round(amount * 100);
      let day: number | null = null;
      if (pattern === "weekly") {
        day = int(input.day);
        if (day === null || day < 0 || day > 6) return "For weekly, day must be 0 (Sunday) to 6 (Saturday).";
      }
      if (pattern === "monthly") {
        day = int(input.day);
        if (day === null || day < 1 || day > 31) return "For monthly, day must be 1 to 31.";
      }
      if (pattern === "every") {
        day = int(input.day);
        if (day === null || day < 2 || day > 90) return "For every, day must be the days between charges, 2 to 90.";
      }
      const amountText = cents === null ? "BudgIT's suggestion" : `$${(cents / 100).toFixed(2)} a month`;
      return { kind: "set_budget", payload: { category: key, cents, pattern, day }, summary: `${budgetLabel(key || null)}: ${amountText}, ${patternText(pattern, day)}` };
    }
    case "propose_set_note": {
      const key = await budgetKey(db, str(input.category));
      if (key === null) return `${str(input.category)} is not a spending category.`;
      const note = str(input.note).slice(0, 1000);
      return { kind: "set_note", payload: { category: key, note }, summary: note ? `Note on ${budgetLabel(key || null)}: “${note}”` : `Clear the note on ${budgetLabel(key || null)}` };
    }
    case "propose_add_expected": {
      const label = str(input.label).slice(0, 80);
      const amount = input.amount;
      const date = str(input.date);
      const repeat: "once" | "yearly" | null = input.repeat === "once" ? "once" : input.repeat === "yearly" ? "yearly" : null;
      if (!label) return "Give the item a label.";
      if (typeof amount !== "number" || !(amount > 0)) return "amount must be more than 0.";
      if (!isDate(date)) return "date must be a real date, YYYY-MM-DD.";
      if (!repeat) return "repeat must be yearly or once.";
      let cat: string | null = null;
      if (str(input.category)) {
        const c = await category(db, str(input.category));
        if (!c) return `There is no category named ${str(input.category)}.`;
        cat = c.name;
      }
      const item = { label, category: cat, amountCents: Math.round(amount * 100), repeat, on: date, note: str(input.note) || null };
      return { kind: "add_expected", payload: item, summary: `Plan: ${label}, $${(item.amountCents / 100).toFixed(2)}, ${whenText(item).replace(/^E/, "e").replace(/^O/, "o")}${cat ? ` (${cat})` : ""}` };
    }
    case "propose_remove_expected": {
      const id = int(input.id);
      const [row] = id === null ? [] : await db.select().from(expected).where(eq(expected.id, id));
      if (!row) return "There is no expected item with that id.";
      return { kind: "remove_expected", payload: { id: row.id }, summary: `Remove ${row.label} from the Plan` };
    }
    case "propose_recategorize": {
      const id = int(input.transaction_id);
      const c = await category(db, str(input.category));
      if (!c) return `There is no category named ${str(input.category)}.`;
      const [tx] = id === null ? [] : await db.select().from(transactions).where(eq(transactions.id, id));
      if (!tx) return "There is no transaction with that id.";
      if (!tx.vendorKey) return "That transaction has no vendor BudgIT can match on.";
      const every = input.every_from_vendor === true;
      const who = tx.vendor ?? tx.vendorKey;
      return {
        kind: "recategorize",
        payload: { txId: tx.id, category: c.name, every },
        summary: every ? `Every charge from ${who} goes to ${c.name}` : `${who} on ${tx.postedOn} ($${dollars(-tx.amountCents)}) goes to ${c.name}`,
      };
    }
    case "propose_link_card_payment": {
      const id = int(input.transaction_id);
      const [card] = await db.select().from(accounts).where(and(eq(accounts.kind, "credit_card"), eq(accounts.archived, false)));
      if (!card?.planCents || !card.planOn) return "There is no planned card payment on Home to link.";
      const [tx] = id === null ? [] : await db.select().from(transactions).innerJoin(accounts, eq(accounts.id, transactions.accountId)).where(eq(transactions.id, id));
      if (!tx) return "There is no transaction with that id.";
      if (tx.accounts.kind !== "checking" || tx.transactions.amountCents >= 0) return "Link the money going out of checking, not the card's side.";
      const t = tx.transactions;
      return {
        kind: "link_card_payment",
        payload: { cardId: card.id, txId: t.id },
        summary: `${t.vendor ?? t.description} on ${t.postedOn} ($${dollars(-t.amountCents)}) is your planned $${dollars(card.planCents)} card payment`,
      };
    }
    case "propose_leave_out": {
      const id = int(input.transaction_id);
      const key = await budgetKey(db, str(input.category));
      if (key === null) return `${str(input.category)} is not a spending category.`;
      const [tx] = id === null ? [] : await db.select().from(transactions).where(eq(transactions.id, id));
      if (!tx) return "There is no transaction with that id.";
      const [row] = await db.select().from(budgets).where(eq(budgets.category, key));
      if (row && (JSON.parse(row.excludeTxIds) as number[]).includes(tx.id)) return "That charge is already left out.";
      return { kind: "leave_out", payload: { category: key, txId: tx.id }, summary: `Leave ${tx.vendor ?? tx.description} on ${tx.postedOn} ($${dollars(-tx.amountCents)}) out of ${budgetLabel(key || null)}'s suggestion` };
    }
  }
  return `There is no tool named ${name}.`;
}

export type ToolOutcome = { content: string; isError: boolean; proposalId?: number };

/** Runs one tool call. Read tools answer; propose_ tools save a pending proposal for Jason. */
export async function runTool(db: Db, chatId: number, name: string, input: unknown): Promise<ToolOutcome> {
  const args = input && typeof input === "object" ? (input as Input) : {};
  try {
    if (name === "get_setup") return { content: JSON.stringify(await getSetup(db)), isError: false };
    if (name === "search_transactions") return { content: JSON.stringify(await searchTransactions(db, args)), isError: false };
    if (name === "spending_by_month") return { content: JSON.stringify(await spendingByMonth(db, args)), isError: false };
    if (name === "list_bills") return { content: JSON.stringify(await listBillsTool(db)), isError: false };
    const checked = await check(db, name, args);
    if (typeof checked === "string") return { content: checked, isError: true };
    const [row] = await db
      .insert(proposals)
      .values({ chatId, kind: checked.kind, payload: JSON.stringify(checked.payload), summary: checked.summary, why: str(args.why).slice(0, 600) || null })
      .returning({ id: proposals.id });
    return { content: `Proposal #${row.id} is shown to Jason with Apply and Dismiss buttons. Nothing is saved until he applies it.`, isError: false, proposalId: row.id };
  } catch (error) {
    console.error("Ask BudgIT tool failed", name, error);
    return { content: "That tool failed. Try a different way, or tell Jason.", isError: true };
  }
}
