"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { addExpected, removeExpected, updateExpected, type ExpectedInput } from "@/lib/expected-db";
import { parseCents } from "@/lib/money";

export type PlanState = { error: string | null; saved?: number };

function read(form: FormData): ExpectedInput | string {
  const cents = parseCents(String(form.get("amount") ?? ""));
  if (cents === null || cents <= 0) return "Type the amount like 85.00.";
  return {
    label: String(form.get("label") ?? ""),
    category: String(form.get("category") ?? "") || null,
    amountCents: cents,
    repeat: form.get("repeat") === "once" ? "once" : "yearly",
    on: String(form.get("on") ?? ""),
    note: String(form.get("note") ?? "") || null,
  };
}

function done() {
  revalidatePath("/plan");
  revalidatePath("/");
}

/** Adds an expected item, or saves changes to one when the form has an id. */
export async function saveItem(_prev: PlanState, form: FormData): Promise<PlanState> {
  const item = read(form);
  if (typeof item === "string") return { error: item };
  const id = Number(form.get("id"));
  const db = await getDb();
  const problem = Number.isInteger(id) && id > 0 ? await updateExpected(db, id, item) : await addExpected(db, item);
  if (problem) return { error: problem };
  done();
  return { error: null, saved: Date.now() };
}

export async function removeItem(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await removeExpected(await getDb(), id);
  done();
}
