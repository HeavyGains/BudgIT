"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { localToday } from "@/lib/bills";
import { dismissInsight } from "@/lib/insights-db";
import { parseCents } from "@/lib/money";

/** The card payment you plan to make, and when. Home forecasts it. Clear removes it. */
export async function setCardPlan(form: FormData) {
  const id = Number(form.get("account"));
  if (!Number.isInteger(id)) return;
  const db = await getDb();
  const clear = form.get("clear") === "1";
  const cents = parseCents(String(form.get("amount") ?? ""));
  const on = String(form.get("on") ?? "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(on) && on >= localToday() ? on : localToday();
  const plan = clear || cents === null || cents <= 0 ? { planCents: null, planOn: null } : { planCents: cents, planOn: date };
  await db.update(accounts).set(plan).where(and(eq(accounts.id, id), eq(accounts.kind, "credit_card")));
  revalidatePath("/");
}

/** Hides one insight on Home for good. */
export async function dismissInsightAction(form: FormData) {
  const key = String(form.get("key") ?? "");
  if (!key) return;
  await dismissInsight(await getDb(), key);
  revalidatePath("/");
}
