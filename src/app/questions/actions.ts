"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { AiError } from "@/lib/ai";
import { acceptConfident, answerQuestion, askAboutVendors, skipQuestion } from "@/lib/questions-db";
import { refreshVendors } from "@/lib/vendors-db";

function done(note?: string): never {
  revalidatePath("/questions");
  revalidatePath("/activity");
  redirect(note ? `/questions?note=${encodeURIComponent(note)}` : "/questions");
}

/** "Ask BudgIT": sends the unknown vendors to the AI and files its questions. */
export async function askVendors() {
  const db = await getDb();
  let note: string;
  try {
    const added = await askAboutVendors(db);
    note = added ? `${added} new ${added === 1 ? "question" : "questions"} below.` : "Nothing new to ask about.";
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    note = error.message;
  }
  done(note);
}

/** A tap on a choice, or Skip. */
export async function answer(form: FormData) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id) || id <= 0) return;
  const db = await getDb();
  const pick = String(form.get("pick") ?? "");
  if (pick === "skip") {
    await skipQuestion(db, id);
  } else {
    const category = pick === "other" ? String(form.get("other") ?? "") : pick;
    const name = String(form.get("name") ?? "").trim().slice(0, 60);
    await answerQuestion(db, id, { category, name: name || null });
    await refreshVendors(db);
  }
  done();
}

export async function acceptAll() {
  const db = await getDb();
  const n = await acceptConfident(db);
  done(`${n} ${n === 1 ? "vendor" : "vendors"} sorted.`);
}
