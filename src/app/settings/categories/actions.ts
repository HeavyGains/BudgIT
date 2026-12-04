"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { addCategory, removeCategory, renameCategory } from "@/lib/categories-db";

function done(problem: string | null, note: string): never {
  for (const path of ["/settings/categories", "/activity", "/questions"]) revalidatePath(path);
  const q = problem ? `error=${encodeURIComponent(problem)}` : `note=${encodeURIComponent(note)}`;
  redirect(`/settings/categories?${q}`);
}

function idOf(form: FormData, key = "id"): number {
  const id = Number(form.get(key));
  return Number.isInteger(id) && id > 0 ? id : 0;
}

export async function add(form: FormData) {
  const name = String(form.get("name") ?? "");
  const kind = form.get("kind") === "income" ? "income" : "spending";
  done(await addCategory(await getDb(), name, kind), `Added ${name.trim()}.`);
}

export async function rename(form: FormData) {
  const name = String(form.get("name") ?? "");
  done(await renameCategory(await getDb(), idOf(form), name), `Renamed to ${name.trim()}.`);
}

export async function remove(form: FormData) {
  const name = String(form.get("old") ?? "");
  done(await removeCategory(await getDb(), idOf(form), idOf(form, "moveTo") || null), `Removed ${name}.`);
}
