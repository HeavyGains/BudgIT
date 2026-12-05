"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { saveBudget, toggleExclude, type Pattern } from "@/lib/budgets-db";
import { parseCents } from "@/lib/money";

function done() {
  revalidatePath("/budget");
  revalidatePath("/");
}

/** Your monthly amount and how it is forecast. Blank amount, or "Use BudgIT's", goes back to the suggestion. */
export async function setBudget(form: FormData) {
  const category = String(form.get("category") ?? "");
  const text = String(form.get("amount") ?? "").trim();
  const cents = form.get("reset") || !text ? null : parseCents(text);
  if (cents !== null && cents < 0) return;
  const [kind, weekday] = String(form.get("pattern") ?? "daily").split(":");
  if (!["daily", "weekly", "monthly", "off"].includes(kind)) return;
  let day: number | null = null;
  if (kind === "weekly") day = Math.min(6, Math.max(0, Number(weekday) || 0));
  if (kind === "monthly") day = Math.min(31, Math.max(1, Math.round(Number(form.get("day")) || 1)));
  await saveBudget(await getDb(), category, cents, kind as Pattern, day);
  done();
}

/** Leave one charge out of a category's suggestion, or put it back. */
export async function flipExclude(form: FormData) {
  const tx = Number(form.get("tx"));
  if (!Number.isInteger(tx) || tx <= 0) return;
  await toggleExclude(await getDb(), String(form.get("category") ?? ""), tx);
  done();
}
