import "server-only";
import { and, eq, gt, gte, lt, lte, or } from "drizzle-orm";
import type { getDb } from "@/db";
import { accounts, transactions } from "@/db/schema";
import { candidates, looksLikeCardPayment, planStatus, windowEnd, windowStart, type PaymentRow, type PlanRow, type PlanStatus } from "./card-plan";

type Db = Awaited<ReturnType<typeof getDb>>;
type Account = typeof accounts.$inferSelect;

export type CardPlan = {
  cents: number;
  on: string;
  status: PlanStatus;
  /** Checking payments that could be this plan, best first, for linking by hand. */
  choices: PaymentRow[];
  /** The card's own feed already shows a payment this size, so its balance already has it. */
  cardHasIt: boolean;
};

export function planRow(card: Account): PlanRow | null {
  if (!card.planCents || !card.planOn) return null;
  return { cents: card.planCents, on: card.planOn, setOn: card.planSetOn, paidId: card.planPaidId };
}

/** The planned card payment and whether the real one has posted to checking yet. */
export async function loadCardPlan(db: Db, card: Account, checkingId: number, today: string): Promise<CardPlan | null> {
  const plan = planRow(card);
  if (!plan) return null;
  const from = windowStart(plan);
  const to = windowEnd(plan);
  const inWindow = and(gte(transactions.postedOn, from), lte(transactions.postedOn, to));
  const rows: PaymentRow[] = await db
    .select({ id: transactions.id, date: transactions.postedOn, cents: transactions.amountCents, description: transactions.description, vendor: transactions.vendor, flowNote: transactions.flowNote })
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, checkingId),
        lt(transactions.amountCents, 0),
        plan.paidId ? or(inWindow, eq(transactions.id, plan.paidId)) : inWindow,
      ),
    );
  const status = planStatus(plan, rows, today);
  let cardHasIt = status.kind === "paid";
  if (!cardHasIt) {
    const onCard = await db
      .select({ cents: transactions.amountCents })
      .from(transactions)
      .where(and(eq(transactions.accountId, card.id), gt(transactions.amountCents, 0), eq(transactions.flowNote, "Card payment"), inWindow, gte(transactions.postedOn, plan.setOn ?? from)));
    cardHasIt = onCard.some((r) => Math.abs(r.cents - plan.cents) <= 100);
  }
  // Before its day, only offer real card payments (paid early); after it, anything that could be it.
  const choices = status.kind === "paid" ? [] : candidates(plan, rows).filter((r) => status.kind !== "upcoming" || looksLikeCardPayment(r));
  return { cents: plan.cents, on: plan.on, status, choices, cardHasIt };
}

/** Links a checking payment to the card's plan (0 = "not this one", so auto matching stops). */
export async function linkCardPlan(db: Db, cardId: number, txId: number) {
  await db.update(accounts).set({ planPaidId: txId }).where(and(eq(accounts.id, cardId), eq(accounts.kind, "credit_card")));
}
