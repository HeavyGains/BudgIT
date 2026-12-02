"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { resetTransfer, setTransfer } from "@/lib/transfers-db";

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
