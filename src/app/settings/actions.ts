"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { setMonthlyCap } from "@/lib/ai";
import { parseCents } from "@/lib/money";

/** The AI monthly cap, typed in dollars. */
export async function saveCap(form: FormData) {
  const cents = parseCents(String(form.get("cap") ?? ""));
  if (cents === null || cents < 0 || cents > 100_00) return;
  await setMonthlyCap(await getDb(), cents * 10_000);
  revalidatePath("/settings");
  revalidatePath("/questions");
}
