"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { localToday } from "@/lib/bills";
import { linkCardPlan } from "@/lib/card-plan-db";
import { dismissInsight } from "@/lib/insights-db";
import { parseCents } from "@/lib/money";
import { parseApr } from "@/lib/payoff";

/** The card payment you plan to make, and when. Home forecasts it. Clear removes it. */
export async function setCardPlan(form: FormData) {
  const id = Number(form.get("account"));
  if (!Number.isInteger(id)) return;
  const db = await getDb();
  const clear = form.get("clear") === "1";
  const cents = parseCents(String(form.get("amount") ?? ""));
  const on = String(form.get("on") ?? "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(on) && on >= localToday() ? on : localToday();
  // A new plan starts unmatched; only payments from today on can match it.
  const plan = clear || cents === null || cents <= 0 ? { planCents: null, planOn: null, planSetOn: null, planPaidId: null } : { planCents: cents, planOn: date, planSetOn: localToday(), planPaidId: null };
  await db.update(accounts).set(plan).where(and(eq(accounts.id, id), eq(accounts.kind, "credit_card")));
  revalidatePath("/");
}

/** The card's APR and what you usually pay each month, for the payoff timeline. Blank clears either one. */
export async function setCardPayoff(form: FormData) {
  const id = Number(form.get("account"));
  if (!Number.isInteger(id)) return;
  const aprIn = String(form.get("apr") ?? "").trim();
  const monthlyIn = String(form.get("monthly") ?? "").trim();
  const apr = aprIn ? parseApr(aprIn) : null;
  const monthly = monthlyIn ? parseCents(monthlyIn) : null;
  if ((aprIn && apr === null) || (monthlyIn && (monthly === null || monthly <= 0))) return;
  const db = await getDb();
  await db.update(accounts).set({ aprBps: apr, payoffMonthlyCents: monthly }).where(and(eq(accounts.id, id), eq(accounts.kind, "credit_card")));
  revalidatePath("/");
}

/** Links a checking payment to the planned card payment by hand ("That's it"), or 0 for "Not it". */
export async function linkCardPlanAction(form: FormData) {
  const card = Number(form.get("account"));
  const tx = Number(form.get("tx"));
  if (!Number.isInteger(card) || !Number.isInteger(tx) || tx < 0) return;
  await linkCardPlan(await getDb(), card, tx);
  revalidatePath("/");
}

/** Hides one insight on Home for good. */
export async function dismissInsightAction(form: FormData) {
  const key = String(form.get("key") ?? "");
  if (!key) return;
  await dismissInsight(await getDb(), key);
  revalidatePath("/");
}
