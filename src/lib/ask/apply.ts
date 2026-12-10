import "server-only";
import { and, eq } from "drizzle-orm";
import type { getDb } from "@/db";
import { budgets, proposals, transactions, vendorRules } from "@/db/schema";
import { saveBudget, saveBudgetNote, toggleExclude, type Pattern } from "../budgets-db";
import { addCategory, addGroup, isCategory, moveCategoryToGroup, renameCategory } from "../categories-db";
import { addExpected, removeExpected, type ExpectedInput } from "../expected-db";
import { saveVendorChoice } from "../vendors-db";
import { linkCardPlan } from "../card-plan-db";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Does one proposal's change. Returns a problem, or null when it worked. */
async function run(db: Db, kind: string, p: Record<string, unknown>): Promise<string | null> {
  switch (kind) {
    case "create_category":
      return addCategory(db, String(p.name), Number(p.groupId));
    case "create_group":
      return addGroup(db, String(p.name), p.kind === "income" ? "income" : "spending");
    case "rename_category":
      return renameCategory(db, Number(p.id), String(p.name));
    case "move_category":
      return moveCategoryToGroup(db, Number(p.id), Number(p.groupId));
    case "set_budget":
      await saveBudget(db, String(p.category), p.cents === null ? null : Number(p.cents), p.pattern as Pattern, p.day === null ? null : Number(p.day));
      return null;
    case "set_note":
      await saveBudgetNote(db, String(p.category), String(p.note));
      return null;
    case "add_expected":
      return addExpected(db, p as ExpectedInput);
    case "remove_expected":
      return removeExpected(db, Number(p.id));
    case "recategorize": {
      const txId = Number(p.txId);
      const category = String(p.category);
      if (!(await isCategory(db, category))) return `${category} is not a category any more.`;
      const [tx] = await db.select({ vendorKey: transactions.vendorKey }).from(transactions).where(eq(transactions.id, txId));
      if (!tx?.vendorKey) return "That transaction is gone.";
      // Keep any name Jason gave the vendor.
      const [rule] = await db.select({ vendor: vendorRules.vendor }).from(vendorRules).where(eq(vendorRules.match, tx.vendorKey.toLowerCase()));
      await saveVendorChoice(db, txId, { vendor: rule?.vendor ?? "", category, everyFromVendor: p.every === true });
      return null;
    }
    case "link_card_payment": {
      const [tx] = await db.select({ id: transactions.id }).from(transactions).where(eq(transactions.id, Number(p.txId)));
      if (!tx) return "That transaction is gone.";
      await linkCardPlan(db, Number(p.cardId), tx.id);
      return null;
    }
    case "leave_out": {
      const category = String(p.category);
      const txId = Number(p.txId);
      const [row] = await db.select().from(budgets).where(eq(budgets.category, category));
      // Toggle only when it is still in, so applying twice never puts it back.
      if (!row || !(JSON.parse(row.excludeTxIds) as number[]).includes(txId)) await toggleExclude(db, category, txId);
      return null;
    }
  }
  return "BudgIT doesn't know how to do that change.";
}

/** Applies a pending proposal from the chat. The stored payload is what runs. */
export async function applyProposal(db: Db, id: number): Promise<string | null> {
  const [row] = await db.select().from(proposals).where(and(eq(proposals.id, id), eq(proposals.status, "pending")));
  if (!row) return "That change was already applied or dismissed.";
  let problem: string | null;
  try {
    problem = await run(db, row.kind, JSON.parse(row.payload));
  } catch (error) {
    console.error("Applying proposal failed", id, error);
    problem = "Something went wrong saving it.";
  }
  await db
    .update(proposals)
    .set(problem ? { status: "failed", error: problem, told: false } : { status: "applied", told: false })
    .where(eq(proposals.id, id));
  return problem;
}

export async function dismissProposal(db: Db, id: number) {
  await db.update(proposals).set({ status: "dismissed", told: false }).where(and(eq(proposals.id, id), eq(proposals.status, "pending")));
}
