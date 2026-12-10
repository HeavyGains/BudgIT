"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { transactions } from "@/db/schema";
import { isCategory } from "@/lib/categories-db";
import { markReviewed } from "@/lib/review-db";
import { saveVendorChoice } from "@/lib/vendors-db";

function done() {
  revalidatePath("/review");
  revalidatePath("/");
}

/** One row: keep or change its category (this row, or every row from the vendor), then mark it checked. */
export async function reviewOne(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const db = await getDb();
  const category = String(form.get("category") ?? "");
  const before = String(form.get("was") ?? "");
  const every = form.get("every") === "1";
  if (category !== before || every) {
    // Keep any name you gave the vendor: a blank name would clear it.
    const [row] = await db.select({ vendor: transactions.vendor, key: transactions.vendorKey }).from(transactions).where(eq(transactions.id, id));
    const vendor = row?.vendor && row.vendor !== row.key ? row.vendor : "";
    await saveVendorChoice(db, id, { vendor, category: category && (await isCategory(db, category)) ? category : null, everyFromVendor: every });
  }
  await markReviewed(db, [id]);
  done();
}

/** "All look right": every waiting row is checked as it is. */
export async function reviewAll() {
  await markReviewed(await getDb());
  done();
}
