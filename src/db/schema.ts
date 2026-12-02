import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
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

export type Account = typeof accounts.$inferSelect;
export type Balance = typeof balances.$inferSelect;
