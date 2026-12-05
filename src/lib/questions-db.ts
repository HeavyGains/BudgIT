import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { questions, transactions, type Question } from "@/db/schema";
import { answerSchema, CONFIDENT, readAnswer, SUGGEST_MODEL, SYSTEM_PROMPT, userPrompt, type UnknownVendor } from "./ai-suggest";
import { askJson } from "./ai";
import { categoryLists, isCategory } from "./categories-db";
import { isSplit } from "./splits-db";
import { refreshVendors, setVendorRule } from "./vendors-db";

type Db = Awaited<ReturnType<typeof getDb>>;

/** Vendors per AI call, and calls per tap, so one tap stays cheap. */
const BATCH = 60;
const MAX_CALLS = 3;

/**
 * Spending vendors with no category that have never been asked about.
 * Transfers, split rows and rows you sorted yourself are left out.
 */
export async function unknownVendors(db: Db): Promise<UnknownVendor[]> {
  const asked = db.select({ subject: questions.subject }).from(questions).where(eq(questions.kind, "vendor"));
  const rows = await db
    .select({
      vendorKey: sql<string>`${transactions.vendorKey}`,
      description: sql<string>`max(${transactions.description})`,
      type: sql<string>`max(${transactions.type})`,
      count: sql<number>`count(*)`,
      totalCents: sql<number>`sum(${transactions.amountCents})`,
      lastDate: sql<string>`max(${transactions.postedOn})`,
    })
    .from(transactions)
    .where(
      and(
        sql`${transactions.category} is null`,
        sql`${transactions.vendorKey} is not null`,
        sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`,
        sql`not ${isSplit}`,
        sql`${transactions.vendorKey} not in ${asked}`,
      ),
    )
    .groupBy(transactions.vendorKey)
    .orderBy(desc(sql`count(*)`));
  return rows.map((r) => ({ ...r, count: Number(r.count), totalCents: Number(r.totalCents) }));
}

/** Asks the AI about every unknown vendor and files a question for each. Returns how many were added. */
export async function askAboutVendors(db: Db): Promise<number> {
  const vendors = await unknownVendors(db);
  if (!vendors.length) return 0;
  const { all } = await categoryLists(db);
  let added = 0;
  for (let i = 0, calls = 0; i < vendors.length && calls < MAX_CALLS; i += BATCH, calls++) {
    const batch = vendors.slice(i, i + BATCH);
    const answer = await askJson(db, "vendor-suggest", {
      model: SUGGEST_MODEL,
      system: SYSTEM_PROMPT,
      prompt: userPrompt(batch, all),
      schema: answerSchema(all),
    });
    const suggestions = readAnswer(answer, batch, all);
    if (!suggestions.length) continue;
    await db
      .insert(questions)
      .values(
        suggestions.map((s) => ({
          kind: "vendor",
          subject: s.vendorKey,
          suggestedName: s.suggestedName,
          suggestion: s.suggestion,
          choices: JSON.stringify(s.choices),
          confidence: s.confidence,
          note: s.note,
        })),
      )
      .onConflictDoNothing();
    added += suggestions.length;
  }
  return added;
}

export type OpenQuestion = Question & { choiceList: string[]; count: number; totalCents: number; description: string };

/** Open questions, surest first, with what the bank shows for each vendor. */
export async function openQuestions(db: Db): Promise<OpenQuestion[]> {
  const open = await db.select().from(questions).where(and(eq(questions.status, "open"), eq(questions.kind, "vendor"))).orderBy(desc(questions.confidence), questions.id);
  if (!open.length) return [];
  const stats = await db
    .select({
      vendorKey: transactions.vendorKey,
      count: sql<number>`count(*)`,
      totalCents: sql<number>`sum(${transactions.amountCents})`,
      description: sql<string>`max(${transactions.description})`,
    })
    .from(transactions)
    .where(inArray(transactions.vendorKey, open.map((q) => q.subject)))
    .groupBy(transactions.vendorKey);
  const byKey = new Map(stats.map((s) => [s.vendorKey, s]));
  return open.map((q) => {
    const s = byKey.get(q.subject);
    let choiceList: string[] = [];
    try {
      choiceList = JSON.parse(q.choices);
    } catch {}
    return { ...q, choiceList, count: Number(s?.count ?? 0), totalCents: Number(s?.totalCents ?? 0), description: s?.description ?? q.subject };
  });
}

/** Your answer becomes the vendor's rule: its name and category for every row, past and future. */
export async function answerQuestion(db: Db, id: number, answer: { category: string; name: string | null }) {
  if (!(await isCategory(db, answer.category))) return;
  const [q] = await db.select().from(questions).where(eq(questions.id, id));
  if (!q || q.status !== "open" || q.kind !== "vendor") return;
  await setVendorRule(db, q.subject, { vendor: answer.name, category: answer.category }, true);
  await db
    .update(questions)
    .set({ status: "answered", answer: answer.category, answeredAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(questions.id, id));
}

/** Skipped questions stay skipped; the vendor can still be sorted from Activity. */
export async function skipQuestion(db: Db, id: number) {
  await db
    .update(questions)
    .set({ status: "skipped", answeredAt: sql`CURRENT_TIMESTAMP` })
    .where(and(eq(questions.id, id), eq(questions.status, "open")));
}

/** "Accept all": every open question the AI was sure about takes its suggestion and name. */
export async function acceptConfident(db: Db): Promise<number> {
  const sure = (await db.select().from(questions).where(and(eq(questions.status, "open"), eq(questions.kind, "vendor")))).filter(
    (q) => q.suggestion && (q.confidence ?? 0) >= CONFIDENT,
  );
  for (const q of sure) await answerQuestion(db, q.id, { category: q.suggestion!, name: q.suggestedName });
  if (sure.length) await refreshVendors(db);
  return sure.length;
}

/** Open questions about charges that don't fit their bill. */
export async function openBillQuestionCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(questions).where(and(eq(questions.status, "open"), eq(questions.kind, "bill")));
  return Number(row?.n ?? 0);
}

/** Questions answered or skipped so far. */
export async function settledCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(questions).where(sql`${questions.status} <> 'open'`);
  return Number(row?.n ?? 0);
}
