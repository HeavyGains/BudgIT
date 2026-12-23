"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { saveBudget, saveBudgetNote, toggleExclude, type Pattern } from "@/lib/budgets-db";
import { isCategory } from "@/lib/categories-db";
import { saveVendorChoice } from "@/lib/vendors-db";
import { vendorRules, transactions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { parseCents } from "@/lib/money";
import { setUnforeseen } from "@/lib/actuals-db";
import { saveTargets } from "@/lib/nws-db";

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
  if (!["daily", "weekly", "monthly", "every", "off"].includes(kind)) return;
  let day: number | null = null;
  if (kind === "weekly") day = Math.min(6, Math.max(0, Number(weekday) || 0));
  if (kind === "monthly") day = Math.min(31, Math.max(1, Math.round(Number(form.get("day")) || 1)));
  if (kind === "every") day = Math.min(90, Math.max(2, Math.round(Number(form.get("day")) || 7)));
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

/** Moves one charge (or every charge from its vendor) to another category, keeping any name you gave the vendor. */
export async function moveCharge(form: FormData) {
  const tx = Number(form.get("tx"));
  const category = String(form.get("category") ?? "");
  if (!Number.isInteger(tx) || tx <= 0) return;
  const db = await getDb();
  if (!(await isCategory(db, category))) return;
  const [row] = await db.select({ vendorKey: transactions.vendorKey }).from(transactions).where(eq(transactions.id, tx));
  if (!row?.vendorKey) return;
  const [rule] = await db.select({ vendor: vendorRules.vendor }).from(vendorRules).where(eq(vendorRules.match, row.vendorKey.toLowerCase()));
  await saveVendorChoice(db, tx, { vendor: rule?.vendor ?? "", category, everyFromVendor: form.get("every") === "1" });
  done();
  revalidatePath("/activity");
}

export type NoteState = { saved?: number; note?: string };

/** Your note on how to forecast a category. Ask BudgIT reads it. */
export async function setNote(_prev: NoteState, form: FormData): Promise<NoteState> {
  const note = String(form.get("note") ?? "").trim();
  await saveBudgetNote(await getDb(), String(form.get("category") ?? ""), note);
  revalidatePath("/budget");
  return { saved: Date.now(), note };
}

/** Needs / Wants / Savings targets as whole percents of take-home pay; they must add up to 100. */
export async function setNwsTargets(form: FormData) {
  const n = (k: string) => Number(String(form.get(k) ?? "").trim());
  const t = { need: n("need"), want: n("want"), save: n("save") };
  if (![t.need, t.want, t.save].every((v) => Number.isInteger(v) && v >= 0 && v <= 100) || t.need + t.want + t.save !== 100) return;
  await saveTargets(await getDb(), t);
  revalidatePath("/budget");
}

/** Tags a forecast miss "unforeseen" (a one-off nobody could plan for), or takes the tag off. */
export async function tagMiss(form: FormData) {
  const month = String(form.get("month") ?? "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
  const db = await getDb();
  const category = String(form.get("category") ?? "");
  if (category && !(await isCategory(db, category))) return;
  await setUnforeseen(db, month, category || null, form.get("on") === "1");
  revalidatePath("/budget");
}
