"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { categories } from "@/db/schema";
import {
  addCategory,
  addGroup,
  moveCategoryToGroup,
  removeCategory,
  removeGroup,
  renameCategory,
  renameGroup,
  saveLayout,
} from "@/lib/categories-db";
import type { CategoryLayout } from "@/lib/categories";

const PATHS = ["/settings/categories", "/activity", "/questions"];

function done(problem: string | null, note: string): never {
  for (const path of PATHS) revalidatePath(path);
  const q = problem ? `error=${encodeURIComponent(problem)}` : `note=${encodeURIComponent(note)}`;
  redirect(`/settings/categories?${q}`);
}

function idOf(form: FormData, key = "id"): number {
  const id = Number(form.get(key));
  return Number.isInteger(id) && id > 0 ? id : 0;
}

export async function add(form: FormData) {
  const name = String(form.get("name") ?? "");
  done(await addCategory(await getDb(), name, idOf(form, "group")), `Added ${name.trim()}.`);
}

/** Renames a category and, when the group changed, moves it there. */
export async function rename(form: FormData) {
  const name = String(form.get("name") ?? "");
  const db = await getDb();
  const id = idOf(form);
  const problem = (await renameCategory(db, id, name)) ?? (idOf(form, "group") ? await moveCategoryToGroup(db, id, idOf(form, "group")) : null);
  if (!problem && form.has("bucket")) {
    const b = String(form.get("bucket"));
    await db
      .update(categories)
      .set({ bucket: b === "need" || b === "want" || b === "save" ? b : null })
      .where(and(eq(categories.id, id), eq(categories.kind, "spending")));
    revalidatePath("/budget");
  }
  done(problem, `Saved ${name.trim()}.`);
}

export async function remove(form: FormData) {
  const name = String(form.get("old") ?? "");
  done(await removeCategory(await getDb(), idOf(form), idOf(form, "moveTo") || null), `Removed ${name}.`);
}

export async function addGroupAction(form: FormData) {
  const name = String(form.get("name") ?? "");
  const kind = form.get("kind") === "income" ? "income" : "spending";
  done(await addGroup(await getDb(), name, kind), `Added the ${name.trim()} group.`);
}

export async function renameGroupAction(form: FormData) {
  const name = String(form.get("name") ?? "");
  done(await renameGroup(await getDb(), idOf(form), name), `Renamed the group to ${name.trim()}.`);
}

export async function removeGroupAction(form: FormData) {
  const name = String(form.get("old") ?? "");
  done(await removeGroup(await getDb(), idOf(form), idOf(form, "moveTo") || null), `Removed the ${name} group.`);
}

/** Saves a dragged order. Returns a problem to show, or null. */
export async function saveLayoutAction(layout: CategoryLayout): Promise<string | null> {
  const clean: CategoryLayout = Array.isArray(layout)
    ? layout.map((g) => ({
        id: Number(g?.id),
        categoryIds: Array.isArray(g?.categoryIds) ? g.categoryIds.map(Number) : [],
      }))
    : [];
  const problem = await saveLayout(await getDb(), clean);
  if (!problem) for (const path of PATHS) revalidatePath(path);
  return problem;
}
