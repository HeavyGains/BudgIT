import type { Metadata } from "next";
import Link from "next/link";
import { inArray } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { formatCents } from "@/lib/money";
import { fetchAccounts, getLinks, isConnected } from "@/lib/simplefin-db";
import { lastSync, type SyncResult } from "@/lib/sync-db";
import { connectBank, disconnectBank, saveLinks, syncNow } from "./actions";

export const metadata: Metadata = { title: "Bank sync" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

const NOTES: Record<string, string> = {
  connected: "Connected. Pick which BudgIT account each bank account feeds, then save.",
  saved: "Saved.",
  disconnected: "Disconnected. Transactions already brought in stay.",
  synced: "Synced.",
};

export default async function BankSyncPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error.slice(0, 300) : null;
  const note = typeof params.note === "string" ? NOTES[params.note] : undefined;
  const db = await getDb();
  const connected = await isConnected(db);

  return (
    <Screen title="Bank sync">
      <p>
        <Link href="/settings">← Settings</Link>
      </p>
      {error && <p className="card notice">{error}</p>}
      {note && <p className="card">{note}</p>}
      {connected ? <Connected db={db} /> : <Connect />}
    </Screen>
  );
}

function Connect() {
  return (
    <section className="card">
      <h2>Connect SimpleFIN</h2>
      <p className="muted">
        On the SimpleFIN Bridge site, connect your bank, then make a setup token for BudgIT and paste it here. The token
        works once. BudgIT trades it for a private key it keeps in its own database on this PC, never in git.
      </p>
      <form action={connectBank} className="form">
        <label htmlFor="token">Setup token</label>
        <textarea id="token" name="token" rows={3} required autoComplete="off" spellCheck={false} />
        <button className="button button--primary">Connect</button>
      </form>
    </section>
  );
}

async function Connected({ db }: { db: Awaited<ReturnType<typeof getDb>> }) {
  const [{ accounts: remote, errors }, links, mine, last] = await Promise.all([
    fetchAccounts(db, { balancesOnly: true }),
    getLinks(db),
    db.select().from(accounts).where(inArray(accounts.kind, ["checking", "savings", "credit_card"])),
    lastSync(db),
  ]);
  const choices = mine.filter((a) => !a.archived);
  return (
    <>
      {errors.length > 0 && (
        <section className="card notice">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </section>
      )}
      <section className="card setting">
        <div>
          <h2>Sync</h2>
          <p className="muted">{describeSync(last)}</p>
          <p className="muted">BudgIT also syncs by itself when you open Home, at most every 6 hours.</p>
        </div>
        <form action={syncNow}>
          <button className="button button--primary">Sync now</button>
        </form>
      </section>
      <section className="card">
        <h2>Your bank accounts</h2>
        <p className="muted">Balances as SimpleFIN reports them. Pick the BudgIT account each one feeds.</p>
        {remote.length === 0 ? (
          <p className="muted">No accounts came back yet.</p>
        ) : (
          <form action={saveLinks} className="form">
            {remote.map((r) => (
              <div key={r.id} className="bank-link">
                <div>
                  <strong>{r.name}</strong>
                  <p className="muted">
                    {r.bank ? `${r.bank} · ` : ""}
                    <span className="amount">{formatCents(r.balanceCents)}</span> on {r.balanceDate}
                  </p>
                </div>
                <select name={`link:${r.id}`} defaultValue={links[r.id] ?? ""} aria-label={`BudgIT account for ${r.name}`}>
                  <option value="">Don&apos;t sync</option>
                  {choices.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            <button className="button button--primary">Save</button>
          </form>
        )}
      </section>
      <section className="card setting">
        <div>
          <h2>Disconnect</h2>
          <p className="muted">Forgets the key. Transactions already brought in stay.</p>
        </div>
        <form action={disconnectBank}>
          <button className="button">Disconnect</button>
        </form>
      </section>
    </>
  );
}

function describeSync(last: SyncResult | null): string {
  if (!last) return "Not synced yet.";
  const when = new Date(last.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const parts = [`${last.added} new`, `${last.alreadyHad} already had`];
  if (last.pending) parts.push(`${last.pending} pending (they come in once they post)`);
  return `Last synced ${when}: ${parts.join(", ")}.${last.errors.length ? ` Problem: ${last.errors.join(" ")}` : ""}`;
}
