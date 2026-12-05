import "server-only";
import { asc, eq } from "drizzle-orm";
import type { getDb } from "@/db";
import { expected, type ExpectedRow } from "@/db/schema";
import { isCategory } from "./categories-db";
import { isDate } from "./expected";

type Db = Awaited<ReturnType<typeof getDb>>;

export type ExpectedInput = { label: string; category: string | null; amountCents: number; repeat: "yearly" | "once"; on: string; note: string | null };

export async function listExpected(db: Db): Promise<ExpectedRow[]> {
  return db.select().from(expected).orderBy(asc(expected.on), asc(expected.id));
}

/** Checks an item before it is saved. Returns a problem to show, or null. */
export async function expectedProblem(db: Db, item: ExpectedInput): Promise<string | null> {
  if (!item.label.trim()) return "Give it a name.";
  if (!Number.isInteger(item.amountCents) || item.amountCents <= 0) return "The amount must be more than $0.";
  if (item.repeat !== "yearly" && item.repeat !== "once") return "Pick yearly or once.";
  if (!isDate(item.on)) return "The date must be a real date, like 2027-03-14.";
  if (item.category && !(await isCategory(db, item.category))) return `There is no category named ${item.category}.`;
  return null;
}

export async function addExpected(db: Db, item: ExpectedInput): Promise<string | null> {
  const problem = await expectedProblem(db, item);
  if (problem) return problem;
  await db.insert(expected).values({ ...item, label: item.label.trim().slice(0, 80), note: item.note?.trim().slice(0, 500) || null });
  return null;
}

export async function removeExpected(db: Db, id: number): Promise<string | null> {
  const [row] = await db.select({ id: expected.id }).from(expected).where(eq(expected.id, id));
  if (!row) return "That item is already gone.";
  await db.delete(expected).where(eq(expected.id, id));
  return null;
}

/** Saves your changes to an expected item. Returns a problem to show, or null. */
export async function updateExpected(db: Db, id: number, item: ExpectedInput): Promise<string | null> {
  const [row] = await db.select({ id: expected.id }).from(expected).where(eq(expected.id, id));
  if (!row) return "That item is gone. Reload and try again.";
  const problem = await expectedProblem(db, item);
  if (problem) return problem;
  await db.update(expected).set({ ...item, label: item.label.trim().slice(0, 80), note: item.note?.trim().slice(0, 500) || null }).where(eq(expected.id, id));
  return null;
}
