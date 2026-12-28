import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { AccountKind } from "@/lib/accounts";

export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  kind: text("kind").$type<AccountKind>().notNull(),
  institution: text("institution"),
  /** Checking: the balance it should never drop below. */
  bufferCents: integer("buffer_cents"),
  /** Credit card: day of the month the payment is due. */
  dueDay: integer("due_day"),
  /** Credit card: the payment you plan to make next, and when. Home forecasts it. */
  planCents: integer("plan_cents"),
  planOn: text("plan_on"),
  /** The day the plan was saved: only payments from then on can match it. */
  planSetOn: text("plan_set_on"),
  /** The checking payment Jason linked to the plan by hand; 0 = he said the automatic match was wrong. */
  planPaidId: integer("plan_paid_id"),
  /** Credit card: interest rate in basis points (2499 = 24.99% APR), for the payoff timeline. */
  aprBps: integer("apr_bps"),
  /** Credit card: what you usually pay toward it each month, for the payoff timeline. */
  payoffMonthlyCents: integer("payoff_monthly_cents"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

/**
 * A balance on a date. Balance-only accounts keep a history of these;
 * imported accounts get theirs from the CSV running balance later (PR 3).
 * A credit card balance is the amount owed, as a positive number.
 */
export const balances = sqliteTable(
  "balances",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    asOf: text("as_of").notNull(),
    balanceCents: integer("balance_cents").notNull(),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [index("balances_account_date").on(t.accountId, t.asOf)],
);

/**
 * How many coins or shares a crypto or stock account holds of one symbol.
 * Its value is worked out from the current price each time the app opens.
 */
export const positions = sqliteTable(
  "positions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    /** Exactly as typed, for example "0.04213", so nothing is rounded away. */
    quantity: text("quantity").notNull(),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [uniqueIndex("positions_account_symbol").on(t.accountId, t.symbol)],
);

export type Account = typeof accounts.$inferSelect;
export type Balance = typeof balances.$inferSelect;
export type Position = typeof positions.$inferSelect;

/** One CSV file brought in. The hash stops the same file going in twice. */
export const imports = sqliteTable(
  "imports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    fileHash: text("file_hash").notNull(),
    rowCount: integer("row_count").notNull(),
    addedCount: integer("added_count").notNull(),
    firstDate: text("first_date"),
    lastDate: text("last_date"),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [uniqueIndex("imports_account_hash").on(t.accountId, t.fileHash)],
);

/**
 * A posted bank transaction. Rows are inserted oldest first, so a higher
 * id is later on the same day. The dedupe key keeps overlapping exports
 * from adding a row twice.
 */
export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    importId: integer("import_id").references(() => imports.id, { onDelete: "set null" }),
    postedOn: text("posted_on").notNull(),
    description: text("description").notNull(),
    type: text("type").notNull(),
    amountCents: integer("amount_cents").notNull(),
    balanceCents: integer("balance_cents").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    /** "transfer" is kept out of spending and income. Null until checked. */
    flow: text("flow").$type<"normal" | "transfer">(),
    /** Why it is a transfer, like "Card payment" or "Pass-through out". */
    flowNote: text("flow_note"),
    /** True once you changed it yourself, so detection leaves it alone. */
    flowByUser: integer("flow_by_user", { mode: "boolean" }).notNull().default(false),
    /** The other half of a pass-through pair. */
    pairId: integer("pair_id"),
    /** The cleaned-up name BudgIT worked out, like "Nautical Bean". Rules match on it. */
    vendorKey: text("vendor_key"),
    /** The name shown: vendorKey, or the name you gave that vendor. */
    vendor: text("vendor"),
    /** Budget category, like "Groceries". Null when BudgIT can't tell. */
    category: text("category"),
    /** True when you picked a category for just this row, so rules leave it alone. */
    categoryByUser: integer("category_by_user", { mode: "boolean" }).notNull().default(false),
    /** False for a newly synced row until you check it in Review. Rows from before Review existed start checked. */
    reviewed: integer("reviewed", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [
    uniqueIndex("transactions_account_key").on(t.accountId, t.dedupeKey),
    index("transactions_account_date").on(t.accountId, t.postedOn),
  ],
);

export type Import = typeof imports.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;

/**
 * Your choices for one vendor, made from Activity. They apply to every
 * row from that vendor, past and future: a new name, a category, or both.
 */
export const vendorRules = sqliteTable("vendor_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** vendorKey, lowercased. */
  match: text("match").notNull().unique(),
  vendor: text("vendor"),
  category: text("category"),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type VendorRuleRow = typeof vendorRules.$inferSelect;

/**
 * Something BudgIT asked you, like which category a vendor belongs in.
 * Answering turns it into a rule, so the same question never comes back.
 */
export const questions = sqliteTable(
  "questions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** "vendor", or "bill" for a charge that doesn't fit its bill (subject "billId:txId"). */
    kind: text("kind").notNull(),
    /** What it is about, like the vendorKey. One question per kind and subject. */
    subject: text("subject").notNull(),
    /** The name BudgIT suggests, like "Lunada Garden Bistro". */
    suggestedName: text("suggested_name"),
    /** The best guess, or null when the AI could not tell. */
    suggestion: text("suggestion"),
    /** Other likely answers, as a JSON array of strings. */
    choices: text("choices").notNull().default("[]"),
    /** 0 to 1, how sure the AI was. */
    confidence: real("confidence"),
    /** A short reason, like "Looks like a cafe in Avila Beach". */
    note: text("note"),
    status: text("status").$type<"open" | "answered" | "skipped">().notNull().default("open"),
    answer: text("answer"),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
    answeredAt: text("answered_at"),
  },
  (t) => [uniqueIndex("questions_kind_subject").on(t.kind, t.subject), index("questions_status").on(t.status)],
);

export type Question = typeof questions.$inferSelect;

/** One AI call: tokens and cost, for the cost meter and the monthly cap. */
export const aiUsage = sqliteTable("ai_usage", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  job: text("job").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull(),
  outputTokens: integer("output_tokens").notNull(),
  /** Millionths of a dollar, so tiny calls still add up exactly. */
  costMicros: integer("cost_micros").notNull(),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

/** App-wide settings kept in the database, like the AI monthly cap. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * Major groups the categories sit in, like Food or Home & Bills, editable
 * and reorderable in Settings > Categories. A group's kind is the kind of
 * every category in it.
 */
export const categoryGroups = sqliteTable("category_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  kind: text("kind").$type<"spending" | "income">().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export type CategoryGroup = typeof categoryGroups.$inferSelect;

/**
 * Your budget categories, editable in Settings. Seeded with BudgIT's
 * starting list. builtin is the starting name a category came from, so
 * BudgIT's keyword guesses follow it through a rename.
 */
export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  kind: text("kind").$type<"spending" | "income">().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  builtin: text("builtin").unique(),
  /** The major group it is listed under. */
  groupId: integer("group_id").references(() => categoryGroups.id),
  /** Spending only: need, want or save (savings and debt), for the Budget page's Needs / Wants / Savings split. Null = not sorted yet. */
  bucket: text("bucket").$type<"need" | "want" | "save">(),
});

export type Category = typeof categories.$inferSelect;

/**
 * One piece of a split transaction, like the auto half of an insurance
 * bill. A transaction with splits counts in their categories instead of
 * its own; the pieces always add up to its amount and share its sign.
 * A null category is a piece left Uncategorized (its category was removed).
 */
export const transactionSplits = sqliteTable(
  "transaction_splits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    transactionId: integer("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    category: text("category"),
    amountCents: integer("amount_cents").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    /** True when it came from the vendor's split rule, so the rule can redo it. */
    byRule: integer("by_rule", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("transaction_splits_tx").on(t.transactionId), index("transaction_splits_category").on(t.category)],
);

export type TransactionSplit = typeof transactionSplits.$inferSelect;

/**
 * "Split every USAA payment like this": a vendor's split, kept as the
 * amounts you typed once. Each payment from that vendor, past and future,
 * is split in the same proportions, so a bill that creeps up still adds up.
 */
export const splitRules = sqliteTable("split_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** vendorKey, lowercased, like vendor_rules.match. */
  match: text("match").notNull().unique(),
  /** JSON array of { category, cents }: the example split, sizes only. */
  parts: text("parts").notNull(),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type SplitRuleRow = typeof splitRules.$inferSelect;

/**
 * A pay stub for one employer: gross pay and what comes out of it, typed
 * once from a real stub. Every paycheck deposit from that employer is
 * split into gross pay (income) and the deductions (spending), so taxes,
 * benefits and savings count where they belong. Lines marked scales grow
 * and shrink with the paycheck, like taxes on overtime; the rest stay fixed.
 */
export const paystubs = sqliteTable("paystubs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** vendorKey, lowercased, like vendor_rules.match. */
  match: text("match").notNull().unique(),
  /** The employer's name as shown, like "Lockheed Martin". */
  employer: text("employer").notNull(),
  /** Gross pay on the example stub. */
  grossCents: integer("gross_cents").notNull(),
  /** The income category gross pay counts in, like "Paycheck". */
  incomeCategory: text("income_category"),
  /** JSON array of { label, category, cents, scales }: the deductions on the example stub. */
  lines: text("lines").notNull(),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type PaystubRow = typeof paystubs.$inferSelect;

/**
 * A repeating bill BudgIT found in your history, like rent or Spotify.
 * Detection refreshes the found fields after each import; your choices
 * (status, amount, next date) are kept. One vendor can have more than one
 * bill, like two Adobe plans; they are told apart by cadence and amount.
 */
export const bills = sqliteTable(
  "bills",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** vendorKey, lowercased, like vendor_rules.match. */
    match: text("match").notNull(),
    /** The vendor's name as shown. */
    vendor: text("vendor").notNull(),
    /** Category of the latest charge, or the split's categories joined with " + ". */
    category: text("category"),
    cadence: text("cadence").notNull(),
    /** Same amount each time. */
    fixed: integer("fixed", { mode: "boolean" }).notNull(),
    /** Positive cents: what the next one will likely be, and the recent range. */
    typicalCents: integer("typical_cents").notNull(),
    lowCents: integer("low_cents").notNull(),
    highCents: integer("high_cents").notNull(),
    anchorDay: integer("anchor_day").notNull(),
    firstDate: text("first_date").notNull(),
    lastDate: text("last_date").notNull(),
    nextDate: text("next_date").notNull(),
    count: integer("count").notNull(),
    confidence: text("confidence").$type<"high" | "medium" | "low">().notNull(),
    /** JSON array of the transaction ids it was found from, oldest first. */
    txIds: text("tx_ids").notNull().default("[]"),
    /** False once the charges seem to have stopped coming. */
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    /** suggested until you confirm it; ignored when you said it is not a bill. */
    status: text("status").$type<"suggested" | "confirmed" | "ignored">().notNull().default("suggested"),
    /** Your amount, used instead of the typical one. */
    userCents: integer("user_cents"),
    /** Your next due date, used until a charge on or after it shows up. */
    userNextDate: text("user_next_date"),
    /** What you told BudgIT about this bill, in your words. */
    note: text("note"),
    /** JSON rules the AI read from the note (see bill-rules.ts); null without a note. */
    rules: text("rules"),
    /** The latest charge already checked against the pattern, so each is asked about once. */
    checkedTxId: integer("checked_tx_id"),
    /** JSON array of charges you said were "just this once": left out of the usual amount. */
    skipTxIds: text("skip_tx_ids").notNull().default("[]"),
    updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [index("bills_match").on(t.match)],
);

export type BillRow = typeof bills.$inferSelect;

/**
 * Your budget for one spending category: what it should forecast, and
 * how. Bills are forecast on their own, so a budget covers the rest of
 * the category, like groceries and gas. Without a row, BudgIT uses its
 * suggestion from recent history, spread evenly over each day.
 */
export const budgets = sqliteTable("budgets", {
  /** The category's name; follows a rename. */
  category: text("category").primaryKey(),
  /** Your monthly amount (positive cents), or null for BudgIT's suggestion. */
  monthlyCents: integer("monthly_cents"),
  /** daily: spread evenly. weekly: on a weekday (day 0 = Sunday). monthly: on a day of the month. every: every `day` days. off: not forecast. */
  pattern: text("pattern").$type<"daily" | "weekly" | "monthly" | "every" | "off">().notNull().default("daily"),
  day: integer("day"),
  /** JSON array of transaction ids you left out of the suggestion, like a one-off splurge. */
  excludeTxIds: text("exclude_tx_ids").notNull().default("[]"),
  /** Your note on how to forecast this category, like "estimate amount and frequency from past transactions". Ask BudgIT reads it. */
  note: text("note"),
});

export type BudgetRow = typeof budgets.$inferSelect;

/**
 * Something you expect that is not in your history yet, like each car's
 * DMV registration. Yearly items come back on the same month and day each
 * year; once items happen on their date. The checking forecast counts them.
 */
export const expected = sqliteTable("expected", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  label: text("label").notNull(),
  /** Spending category it counts in, or null. */
  category: text("category"),
  /** Positive cents. */
  amountCents: integer("amount_cents").notNull(),
  /** yearly: every year on this month and day. once: on this date only. */
  repeat: text("repeat").$type<"yearly" | "once">().notNull(),
  /** YYYY-MM-DD: the first (or only) date. */
  on: text("on").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type ExpectedRow = typeof expected.$inferSelect;

/** One Ask BudgIT conversation, kept as the exact messages sent to the AI. */
export const chats = sqliteTable("chats", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** JSON array of the API messages, tool calls and results included. */
  messages: text("messages").notNull().default("[]"),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  updatedAt: text("updated_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

export type ChatRow = typeof chats.$inferSelect;

/**
 * A change Ask BudgIT proposed. Nothing is saved until you apply it;
 * the stored payload is what gets applied, not anything the page sends.
 */
export const proposals = sqliteTable(
  "proposals",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: integer("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** JSON of the change. */
    payload: text("payload").notNull(),
    /** One line saying what it does, like "Fuel: $180 a month, every Friday". */
    summary: text("summary").notNull(),
    why: text("why"),
    status: text("status").$type<"pending" | "applied" | "dismissed" | "failed">().notNull().default("pending"),
    error: text("error"),
    /** True once the AI has been told how it went. */
    told: integer("told", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
  },
  (t) => [index("proposals_chat").on(t.chatId)],
);

export type ProposalRow = typeof proposals.$inferSelect;

/** A month whose checking forecast was saved in its first days, so later budget changes don't rewrite what was predicted. */
export const forecastMonths = sqliteTable("forecast_months", {
  /** "2027-01". */
  month: text("month").primaryKey(),
  /** The day it was saved. */
  takenOn: text("taken_on").notNull(),
  createdAt: text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`),
});

/** One thing a saved forecast expected to move checking: a bill or paycheck on a date, or a category's everyday budget. Only a category rename changes it later. */
export const forecastLines = sqliteTable(
  "forecast_lines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    month: text("month")
      .notNull()
      .references(() => forecastMonths.month, { onDelete: "cascade" }),
    kind: text("kind").$type<"bill" | "pay" | "card" | "everyday">().notNull(),
    label: text("label").notNull(),
    /** Bills and pay: the vendorKey, lowercased, that the real transaction will have. */
    match: text("match"),
    /** Everyday: the budget's category, or null for Uncategorized. */
    category: text("category"),
    /** The day it was expected; null when it is spread evenly over the month. */
    on: text("on"),
    /** Signed: money out of checking is negative. */
    cents: integer("cents").notNull(),
  },
  (t) => [index("forecast_lines_month").on(t.month)],
);

export type ForecastLineRow = typeof forecastLines.$inferSelect;

/** A forecast miss you tagged "unforeseen", like a car repair: a one-off, so tuning the forecast should skip it. */
export const unforeseen = sqliteTable(
  "unforeseen",
  {
    month: text("month").notNull(),
    /** The category's name; follows a rename. "" = Uncategorized, and "__card" and the like are rows that aren't a category. */
    category: text("category").notNull(),
  },
  (t) => [primaryKey({ columns: [t.month, t.category] })],
);
