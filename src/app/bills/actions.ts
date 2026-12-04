"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { editBill, setBillStatus } from "@/lib/bills-db";
import { parseCents } from "@/lib/money";

function id(form: FormData): number | null {
  const n = Number(form.get("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Confirm, "Not a bill", or "Track again" on one bill. */
export async function setStatus(form: FormData) {
  const bill = id(form);
  const status = String(form.get("status"));
  if (!bill || !["confirmed", "ignored", "suggested"].includes(status)) return;
  await setBillStatus(await getDb(), [bill], status as "confirmed" | "ignored" | "suggested");
  revalidatePath("/bills");
}

/** "Confirm all": every bill BudgIT is sure about. */
export async function confirmMany(form: FormData) {
  const ids = form
    .getAll("id")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 500);
  await setBillStatus(await getDb(), ids, "confirmed");
  revalidatePath("/bills");
}

export type EditState = { error: string | null; saved?: number };

/** Your amount and next due date. Blank goes back to BudgIT's own. */
export async function saveBill(_prev: EditState, form: FormData): Promise<EditState> {
  const bill = id(form);
  if (!bill) return { error: "That bill is gone. Reload and try again." };
  if (form.get("reset")) {
    await editBill(await getDb(), bill, null, null);
    revalidatePath("/bills");
    return { error: null, saved: Date.now() };
  }
  const amountText = String(form.get("amount") ?? "").trim();
  const cents = amountText ? parseCents(amountText) : null;
  if (amountText && (cents === null || cents === 0)) return { error: "Type the amount like 18.99." };
  const dateText = String(form.get("next") ?? "").trim();
  if (dateText && !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return { error: "Pick the next due date." };
  // The date box starts on BudgIT's date; leaving it there is not a choice of yours.
  const next = dateText && dateText !== String(form.get("auto") ?? "") ? dateText : null;
  await editBill(await getDb(), bill, cents === null ? null : Math.abs(cents), next);
  revalidatePath("/bills");
  return { error: null, saved: Date.now() };
}
