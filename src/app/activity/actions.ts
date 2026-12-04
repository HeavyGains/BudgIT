"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { resetTransfer, setTransfer } from "@/lib/transfers-db";
import { isCategory } from "@/lib/categories-db";
import { removeSplitRule } from "@/lib/split-rules-db";
import { clearSplits, saveSplits } from "@/lib/splits-db";
import { saveVendorChoice } from "@/lib/vendors-db";

/** The buttons on an Activity row: transfer, spending, or undo back to automatic. */
export async function toggleTransfer(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const db = await getDb();
  const choice = form.get("transfer");
  if (choice === "auto") await resetTransfer(db, id);
  else await setTransfer(db, id, choice === "1");
  revalidatePath("/activity");
}

/** The vendor form in the details sheet: rename, recategorize, this row or every row. */
export async function saveVendor(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const category = String(form.get("category") ?? "");
  const db = await getDb();
  await saveVendorChoice(db, id, {
    vendor: String(form.get("vendor") ?? "").trim().slice(0, 60),
    category: category && (await isCategory(db, category)) ? category : null,
    everyFromVendor: form.get("every") === "1",
  });
  revalidatePath("/activity");
}

export type SplitState = { error: string | null; saved: number };

/** The split form in the details sheet. Returns a problem to show next to it. */
export async function saveSplit(prev: SplitState, form: FormData): Promise<SplitState> {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "That transaction is gone. Reload and try again.", saved: prev.saved };
  const cats = form.getAll("cat").map(String);
  const amounts = form.getAll("amt").map(String);
  const inputs = cats.slice(0, 20).map((category, i) => ({ category, amount: amounts[i] ?? "" }));
  const error = await saveSplits(await getDb(), id, inputs, form.get("every") === "1");
  if (error) return { error, saved: prev.saved };
  revalidatePath("/activity");
  revalidatePath("/settings/categories");
  return { error: null, saved: prev.saved + 1 };
}

/** "Remove split": the transaction goes back to one category. */
export async function removeSplit(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await clearSplits(await getDb(), id);
  revalidatePath("/activity");
  revalidatePath("/settings/categories");
}

/** "Stop splitting every …": the vendor's split rule goes, and the splits it made with it. */
export async function stopSplitRule(form: FormData) {
  const vendorKey = String(form.get("vendorKey") ?? "");
  if (!vendorKey) return;
  await removeSplitRule(await getDb(), vendorKey);
  revalidatePath("/activity");
  revalidatePath("/settings/categories");
}
