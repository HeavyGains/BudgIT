"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { removePaystub, savePaystub } from "@/lib/paystubs-db";

export type StubState = { error: string | null };

function refresh() {
  for (const path of ["/settings/paystubs", "/activity", "/settings/categories"]) revalidatePath(path);
}

/** The pay stub form. Returns a problem to show next to it, or goes back to the list once saved. */
export async function saveStub(_prev: StubState, form: FormData): Promise<StubState> {
  const tx = Number(form.get("tx"));
  if (!Number.isInteger(tx) || tx <= 0) return { error: "Pick the paycheck this stub is for." };
  const labels = form.getAll("label").map(String);
  const cats = form.getAll("cat").map(String);
  const amounts = form.getAll("amt").map(String);
  const scales = new Set(form.getAll("scales").map(String));
  const inputs = labels.slice(0, 30).map((label, i) => ({ label, category: cats[i] ?? "", amount: amounts[i] ?? "", scales: scales.has(String(i)) }));
  const error = await savePaystub(await getDb(), tx, String(form.get("gross") ?? ""), String(form.get("income") ?? ""), inputs);
  if (error) return { error };
  refresh();
  redirect("/settings/paystubs?note=Saved.%20Every%20paycheck%20from%20this%20employer%20is%20split%20by%20it.");
}

/** "Remove pay stub": that employer's paychecks count whole again. */
export async function removeStub(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await removePaystub(await getDb(), id);
  refresh();
  redirect("/settings/paystubs?note=Pay%20stub%20removed.");
}
