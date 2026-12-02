/** Every kind of account BudgIT knows, in the order the screen shows them. */
export const ACCOUNT_KINDS = {
  checking: { label: "Checking", group: "flow" },
  savings: { label: "Savings", group: "flow" },
  credit_card: { label: "Credit card", group: "flow" },
  cash: { label: "Cash on hand", group: "held" },
  retirement: { label: "401(k) or retirement", group: "held" },
  crypto: { label: "Crypto", group: "held" },
  stocks: { label: "Stocks", group: "held" },
  elsewhere: { label: "Money elsewhere", group: "held" },
  other: { label: "Other holding", group: "held" },
} as const;

export type AccountKind = keyof typeof ACCOUNT_KINDS;

export function isAccountKind(value: unknown): value is AccountKind {
  return typeof value === "string" && Object.hasOwn(ACCOUNT_KINDS, value);
}

/** Cash-flow accounts are forecast from imports. The rest are balance-only. */
export function isBalanceOnly(kind: AccountKind): boolean {
  return ACCOUNT_KINDS[kind].group === "held";
}

/** Crypto and stock accounts hold quantities, valued at live prices. */
export function isPriced(kind: AccountKind): kind is "crypto" | "stocks" {
  return kind === "crypto" || kind === "stocks";
}

/**
 * What an account adds to net worth. A card balance is money owed,
 * so it counts against you.
 */
export function netWorthCents(kind: AccountKind, balanceCents: number): number {
  return kind === "credit_card" ? -balanceCents : balanceCents;
}

/** Today as YYYY-MM-DD in the PC's local time zone. */
export function todayISO(now = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}
