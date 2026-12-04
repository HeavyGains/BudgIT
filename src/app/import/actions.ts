"use server";

import { createHash } from "node:crypto";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { accounts, balances, imports, transactions } from "@/db/schema";
import { fillBalances, guessMapping, mappedKeys, parseMapped, type Mapping } from "@/lib/csv-mapper";
import { parseCents } from "@/lib/money";
import { chainBreaks, dedupeKeys, isSofiLayout, parseSofiCsv, splitCsv, type ChainBreak, type CsvRow } from "@/lib/sofi-csv";

/** Column picks for a file that is not in the SoFi checking layout, and its ending balance. */
export type ImportOptions = { mapping?: Mapping; endBalance?: string };

export type Preview = {
  ok: boolean;
  errors: string[];
  sameFile: boolean;
  total: number;
  pending: number;
  duplicates: number;
  fresh: number;
  firstDate: string | null;
  lastDate: string | null;
  closingCents: number | null;
  breaks: ChainBreak[];
  /** Set when rows seem to be missing between what is saved and this file. */
  gap: { from: string; to: string } | null;
  sample: CsvRow[];
  /** Set for files read by column picks: the header and the picks used. */
  headers: string[] | null;
  mapping: Mapping | null;
  /** The file has a running balance, so the balance checks ran. */
  hasBalance: boolean;
  card: boolean;
};

const IMPORTABLE = new Set(["checking", "savings", "credit_card"]);

async function analyze(accountId: number, text: string, opts: ImportOptions = {}) {
  const db = await getDb();
  const [account] = await db.select().from(accounts).where(eq(accounts.id, accountId));
  if (!account || account.archived || !IMPORTABLE.has(account.kind)) {
    return { kind: "error", error: "Pick a checking, savings or card account to import into." } as const;
  }
  const card = account.kind === "credit_card";
  const [header = [], ...body] = splitCsv(text);
  const sofi = !opts.mapping && isSofiLayout(header);
  const mapping = sofi ? null : (opts.mapping ?? guessMapping(header, body, card));
  const { rows, errors, hasBalance } = mapping ? parseMapped(text, mapping) : { ...parseSofiCsv(text), hasBalance: true };
  const posted = rows.filter((r) => r.posted);
  const keys = sofi ? dedupeKeys(posted) : mappedKeys(posted);
  // A card balance is typed as the amount owed; rows keep it as money against you.
  const typedEnd = opts.endBalance?.trim() ? parseCents(opts.endBalance) : null;
  if (opts.endBalance?.trim() && typedEnd === null) errors.push("The ending balance is not a number.");
  const endCents = typedEnd === null ? null : card ? -typedEnd : typedEnd;
  const hash = createHash("sha256").update(text).digest("hex");
  const where = eq(transactions.accountId, accountId);

  const known = new Set<string>();
  if (posted.length) {
    const saved = await db
      .select({ key: transactions.dedupeKey })
      .from(transactions)
      .where(and(where, gte(transactions.postedOn, posted[0].date), lte(transactions.postedOn, posted.at(-1)!.date)));
    for (const s of saved) known.add(s.key);
  }
  const fresh = posted.map((row, i) => ({ row, key: keys[i] })).filter((r) => !known.has(r.key));
  const [latest] = await db.select().from(transactions).where(where).orderBy(desc(transactions.postedOn), desc(transactions.id)).limit(1);

  // With no balance column, work the running balance out: back from the
  // ending balance you typed, or on from the newest saved row.
  if (!hasBalance) {
    if (endCents !== null) fillBalances(posted, endCents);
    else fillBalances(fresh.map((f) => f.row), (latest?.balanceCents ?? 0) + fresh.reduce((sum, f) => sum + f.row.amountCents, 0));
  }

  // Does the first new row pick up where the saved history ends?
  let gap: Preview["gap"] = null;
  const first = fresh[0]?.row;
  if (hasBalance && latest && first && first.date >= latest.postedOn && first.balanceCents - first.amountCents !== latest.balanceCents) {
    gap = { from: latest.postedOn, to: first.date };
  }
  const [sameFile] = await db
    .select({ id: imports.id })
    .from(imports)
    .where(and(eq(imports.accountId, accountId), eq(imports.fileHash, hash)));

  const preview: Preview = {
    ok: errors.length === 0 && posted.length > 0,
    errors: posted.length || errors.length ? errors : ["No transactions were found in the file."],
    sameFile: Boolean(sameFile),
    total: rows.length,
    pending: rows.length - posted.length,
    duplicates: posted.length - fresh.length,
    fresh: fresh.length,
    firstDate: posted[0]?.date ?? null,
    lastDate: posted.at(-1)?.date ?? null,
    closingCents: hasBalance || endCents !== null ? (posted.at(-1)?.balanceCents ?? null) : null,
    breaks: hasBalance ? chainBreaks(posted) : [],
    gap,
    sample: fresh.slice(-8).reverse().map((f) => f.row),
    headers: mapping ? header : null,
    mapping,
    hasBalance,
    card,
  };
  if (card && preview.closingCents !== null) preview.closingCents = -preview.closingCents;
  return { kind: "ok", db, preview, fresh, hash, card, setsBalance: hasBalance || endCents !== null } as const;
}

export async function previewImport(accountId: number, text: string, opts: ImportOptions = {}): Promise<Preview | { error: string }> {
  const result = await analyze(accountId, text, opts);
  return result.kind === "error" ? { error: result.error } : result.preview;
}

export async function commitImport(accountId: number, fileName: string, text: string, opts: ImportOptions = {}): Promise<{ error: string } | void> {
  const result = await analyze(accountId, text, opts);
  if (result.kind === "error") return { error: result.error };
  const { db, preview, fresh, hash, card, setsBalance } = result;
  if (!preview.ok) return { error: preview.errors[0] ?? "This file cannot be imported." };

  if (fresh.length > 0) {
    await db.transaction(async (tx) => {
      const [batch] = await tx
        .insert(imports)
        .values({
          accountId,
          fileName: fileName.slice(0, 200),
          fileHash: hash,
          rowCount: preview.total,
          addedCount: fresh.length,
          firstDate: preview.firstDate,
          lastDate: preview.lastDate,
        })
        .returning({ id: imports.id });
      for (let i = 0; i < fresh.length; i += 200) {
        await tx.insert(transactions).values(
          fresh.slice(i, i + 200).map(({ row, key }) => ({
            accountId,
            importId: batch.id,
            postedOn: row.date,
            description: row.description,
            type: row.type,
            amountCents: row.amountCents,
            balanceCents: row.balanceCents,
            dedupeKey: key,
          })),
        );
      }
      // The account's balance is the running balance of its newest row,
      // when the file gave one or you typed it.
      if (!setsBalance) return;
      const [newest] = await tx.select().from(balances).where(eq(balances.accountId, accountId)).orderBy(desc(balances.asOf)).limit(1);
      const [last] = await tx.select().from(transactions).where(eq(transactions.accountId, accountId)).orderBy(desc(transactions.postedOn), desc(transactions.id)).limit(1);
      if (last && (!newest || newest.asOf <= last.postedOn)) {
        await tx.insert(balances).values({ accountId, asOf: last.postedOn, balanceCents: card ? -last.balanceCents : last.balanceCents });
      }
    });
  }
  revalidatePath("/activity");
  revalidatePath("/accounts");
  redirect(`/activity?added=${fresh.length}`);
}
