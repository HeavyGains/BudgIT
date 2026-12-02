"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { setTransfer } from "@/lib/transfers-db";

/** The button on an Activity row: count it as a transfer, or as spending again. */
export async function toggleTransfer(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  await setTransfer(await getDb(), id, form.get("transfer") === "1");
  revalidatePath("/activity");
}
