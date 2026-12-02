import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { EmptyState, Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { accounts, imports, transactions } from "@/db/schema";
import { formatCents } from "@/lib/money";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

const SHOWN = 300;

function day(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ added?: string }> }) {
  const { added } = await searchParams;
  const db = await getDb();
  const rows = await db
    .select({ tx: transactions, account: accounts.name })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(eq(accounts.archived, false))
    .orderBy(desc(transactions.postedOn), desc(transactions.id))
    .limit(SHOWN);
  const files = await db
    .select({ file: imports, account: accounts.name })
    .from(imports)
    .innerJoin(accounts, eq(accounts.id, imports.accountId))
    .orderBy(desc(imports.id))
    .limit(5);

  return (
    <Screen title="Activity" intro="Every transaction across your accounts, newest first.">
      {added !== undefined && (
        <p className="card ok">Imported {added} new transaction{added === "1" ? "" : "s"}.</p>
      )}
      {rows.length === 0 ? (
        <EmptyState
          title="No transactions yet"
          body="Import your SoFi checking CSV from the + button and your transactions show up here. Search and filters follow."
          pr="PR 4"
        />
      ) : (
        <section className="card">
          <ul className="tx-list">
            {rows.map(({ tx, account }) => (
              <li key={tx.id}>
                <span className="muted">{day(tx.postedOn)}</span>
                <span className="tx-desc">
                  {tx.description}
                  <small className="muted"> · {tx.type.replaceAll("_", " ").toLowerCase()} · {account}</small>
                </span>
                <span className={`amount ${tx.amountCents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(tx.amountCents)}</span>
                <span className="amount muted tx-bal">{formatCents(tx.balanceCents)}</span>
              </li>
            ))}
          </ul>
          {rows.length === SHOWN && <p className="muted">Showing the newest {SHOWN}. Search and filters arrive in PR 4.</p>}
        </section>
      )}
      {files.length > 0 && (
        <section className="card">
          <h2 className="muted">Recent imports</h2>
          <ul className="history">
            {files.map(({ file, account }) => (
              <li key={file.id}>
                <span>{file.fileName} → {account}</span>
                <span className="muted">{file.addedCount} added of {file.rowCount}</span>
              </li>
            ))}
          </ul>
          <Link href="/import">Import another file</Link>
        </section>
      )}
    </Screen>
  );
}
