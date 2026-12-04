"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { resetTransfer, setTransfer } from "@/lib/transfers-db";
import { isCategory } from "@/lib/categories-db";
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
