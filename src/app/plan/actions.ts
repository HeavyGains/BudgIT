"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { addExpected, removeExpected } from "@/lib/expected-db";
import { parseCents } from "@/lib/money";

export type PlanState = { error: string | null; saved?: number };

/** Adds an expected item from the Plan form. */
export async function addItem(_prev: PlanState, form: FormData): Promise<PlanState> {
  const cents = parseCents(String(form.get("amount") ?? ""));
  if (cents === null || cents <= 0) return { error: "Type the amount like 85.00." };
  const problem = await addExpected(await getDb(), {
    label: String(form.get("label") ?? ""),
    category: String(form.get("category") ?? "") || null,
    amountCents: cents,
    repeat: form.get("repeat") === "once" ? "once" : "yearly",
    on: String(form.get("on") ?? ""),
    note: null,
  });
  if (problem) return { error: problem };
  revalidatePath("/plan");
  revalidatePath("/");
  return { error: null, saved: Date.now() };
}

export async function removeItem(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await removeExpected(await getDb(), id);
  revalidatePath("/plan");
  revalidatePath("/");
}
