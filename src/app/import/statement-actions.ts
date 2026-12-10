"use server";

import { createHash } from "node:crypto";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { extractText, getDocumentProxy } from "unpdf";
import { getDb } from "@/db";
import { accounts, balances, imports, transactions } from "@/db/schema";
import { csvDescription, isSofiStatement, newRows, parseStatement, type Statement } from "@/lib/card-statement";
import { addDays } from "@/lib/recurrence";

type Db = Awaited<ReturnType<typeof getDb>>;

export type StatementPreview = {
  name: string;
  closingDate: string | null;
  newBalanceCents: number;
  dueDate: string | null;
  minimumCents: number | null;
  total: number;
  fresh: number;
  sameFile: boolean;
  errors: string[];
};

/** The text of each page. SoFi's files carry a line before the PDF header, so it starts at "%PDF-". */
async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const start = Buffer.from(bytes).indexOf("%PDF-");
  if (start < 0) throw new Error("not a PDF");
  const pdf = await getDocumentProxy(bytes.slice(start));
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}

type Read = { name: string; hash: string; statement: Statement | null; errors: string[] };

async function readFiles(form: FormData): Promise<Read[]> {
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 24);
  const out: Read[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = createHash("sha256").update(bytes).digest("hex");
    try {
      const pages = await pdfPages(bytes);
      if (!isSofiStatement(pages)) {
        out.push({ name: file.name, hash, statement: null, errors: ["This isn't a SoFi card statement BudgIT can read."] });
        continue;
      }
      const statement = parseStatement(pages);
      out.push({ name: file.name, hash, statement, errors: statement.errors });
    } catch {
      out.push({ name: file.name, hash, statement: null, errors: ["This file couldn't be opened as a PDF."] });
    }
  }
  // Oldest statement first, so balances and dedupe follow in order.
  return out.sort((a, b) => (a.statement?.closingDate ?? "").localeCompare(b.statement?.closingDate ?? ""));
}

async function cardAccount(db: Db, accountId: number) {
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
  return account && !account.archived && account.kind === "credit_card" ? account : null;
}

/** Rows of a statement not saved yet: by reference number, then by date and amount against CSV rows. */
async function freshRows(db: Db, accountId: number, s: Statement) {
  if (!s.rows.length) return [];
  const from = addDays(s.rows[0].date < s.rows[0].postDate ? s.rows[0].date : s.rows[0].postDate, -3);
  const to = addDays(s.closingDate, 3);
  const saved = await db
    .select({ key: transactions.dedupeKey, date: transactions.postedOn, amountCents: transactions.amountCents })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), gte(transactions.postedOn, from), lte(transactions.postedOn, to)));
  const keys = new Set(saved.map((r) => r.key));
  const unkeyed = s.rows.filter((r) => !keys.has(`s|${r.ref}`));
  return newRows(unkeyed, saved.filter((r) => !r.key.startsWith("s|"))).map((i) => unkeyed[i]);
}

export async function previewStatements(accountId: number, form: FormData): Promise<StatementPreview[] | { error: string }> {
  const db = await getDb();
  if (!(await cardAccount(db, accountId))) return { error: "Pick your credit card account to import statements into." };
  const read = await readFiles(form);
  if (!read.length) return { error: "Pick one or more statement PDFs." };
  const out: StatementPreview[] = [];
  for (const r of read) {
    const s = r.statement;
    const [same] = await db.select({ id: imports.id }).from(imports).where(and(eq(imports.accountId, accountId), eq(imports.fileHash, r.hash)));
    const fresh = s && !r.errors.length ? await freshRows(db, accountId, s) : [];
    out.push({
      name: r.name,
      closingDate: s?.closingDate || null,
      newBalanceCents: s?.newBalanceCents ?? 0,
      dueDate: s?.dueDate ?? null,
      minimumCents: s?.minimumCents ?? null,
      total: s?.rows.length ?? 0,
      fresh: fresh.length,
      sameFile: Boolean(same),
      errors: r.errors,
    });
  }
  return out;
}

/**
 * Adds every statement's new rows, records each closing balance, and sets
 * the card's due day from the newest statement. Statements with problems
 * are skipped. Returns how many rows were added.
 */
export async function commitStatements(accountId: number, form: FormData): Promise<{ added: number; skipped: number } | { error: string }> {
  const db = await getDb();
  if (!(await cardAccount(db, accountId))) return { error: "Pick your credit card account to import statements into." };
  let added = 0;
  let skipped = 0;
  let newestDue: string | null = null;
  // The purchase APR from the newest statement, for Home's payoff timeline.
  let newestAprBps: number | null = null;
  // The CSV's names for this card's vendors, so statement rows match them.
  const known = (await db.selectDistinct({ d: transactions.description }).from(transactions).where(eq(transactions.accountId, accountId))).map((r) => r.d);
  for (const r of await readFiles(form)) {
    const s = r.statement;
    if (!s || r.errors.length) {
      skipped++;
      continue;
    }
    const fresh = await freshRows(db, accountId, s);
    await db.transaction(async (tx) => {
      const [batch] = await tx
        .insert(imports)
        .values({ accountId, fileName: r.name.slice(0, 200), fileHash: r.hash, rowCount: s.rows.length, addedCount: fresh.length, firstDate: s.rows[0]?.postDate ?? s.closingDate, lastDate: s.closingDate })
        .onConflictDoNothing()
        .returning({ id: imports.id });
      if (fresh.length) {
        await tx.insert(transactions).values(
          fresh.map((row) => ({
            accountId,
            importId: batch?.id ?? null,
            postedOn: row.postDate,
            description: csvDescription(row.description, known),
            // The CSV calls interest and fees "Other".
            type: row.type === "Interest" || row.type === "Fee" ? "Other" : row.type,
            amountCents: row.amountCents,
            balanceCents: row.balanceCents,
            dedupeKey: `s|${row.ref}`,
          })),
        );
      }
      // The closing balance, unless a newer balance is already saved.
      const [newest] = await tx.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf)).limit(1);
      if (!newest || newest.asOf < s.closingDate) await tx.insert(balances).values({ accountId, asOf: s.closingDate, balanceCents: s.newBalanceCents });
    });
    added += fresh.length;
    if (s.dueDate) newestDue = s.dueDate;
    if (s.aprPct !== null) newestAprBps = Math.round(s.aprPct * 100);
  }
  if (newestDue || newestAprBps !== null)
    await db
      .update(accounts)
      .set({ ...(newestDue ? { dueDay: Number(newestDue.slice(8, 10)) } : {}), ...(newestAprBps !== null ? { aprBps: newestAprBps } : {}) })
      .where(eq(accounts.id, accountId));
  revalidatePath("/activity");
  revalidatePath("/accounts");
  revalidatePath("/");
  return { added, skipped };
}
