import type { Metadata } from "next";
import { asc, desc, eq } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { accounts, balances, type Account, type Balance } from "@/db/schema";
import {
  ACCOUNT_KINDS,
  isBalanceOnly,
  netWorthCents,
  todayISO,
} from "@/lib/accounts";
import { formatCents } from "@/lib/money";
import { addAccount, archiveAccount, recordBalance, updateAccount } from "./actions";

export const metadata: Metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

const KIND_ORDER = Object.keys(ACCOUNT_KINDS);

function Money({ cents, owed = false }: { cents: number; owed?: boolean }) {
  return <span className="amount">{formatCents(owed ? -cents : cents)}</span>;
}

function shortDate(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const db = await getDb();
  const list = await db
    .select()
    .from(accounts)
    .where(eq(accounts.archived, false))
    .orderBy(asc(accounts.id));
  const history = await db
    .select()
    .from(balances)
    .orderBy(desc(balances.asOf), desc(balances.id));

  const byAccount = new Map<number, Balance[]>();
  for (const row of history) {
    byAccount.set(row.accountId, [...(byAccount.get(row.accountId) ?? []), row]);
  }
  list.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  const total = (rows: Account[]) =>
    rows.reduce((sum, a) => {
      const latest = byAccount.get(a.id)?.[0];
      return sum + (latest ? netWorthCents(a.kind, latest.balanceCents) : 0);
    }, 0);
  const flow = list.filter((a) => !isBalanceOnly(a.kind));
  const held = list.filter((a) => isBalanceOnly(a.kind));

  return (
    <Screen
      title="Accounts"
      intro="Checking, savings and the card get their balances from imports starting in PR 3. Holdings are balances you type in."
    >
      {error && (
        <p className="card notice" role="alert">
          {error}
        </p>
      )}

      {list.length > 0 && (
        <section className="card totals">
          <div>
            <p className="muted">Net worth</p>
            <p className="total-amount">
              <Money cents={total(list)} />
            </p>
          </div>
          <dl>
            <dt>Cash flow</dt>
            <dd><Money cents={total(flow)} /></dd>
            <dt>Holdings</dt>
            <dd><Money cents={total(held)} /></dd>
          </dl>
        </section>
      )}

      <AccountGroup title="Cash flow accounts" rows={flow} byAccount={byAccount} />
      <AccountGroup title="Holdings" rows={held} byAccount={byAccount} />

      <details className="card add-account" open={list.length === 0}>
        <summary>Add an account</summary>
        <form action={addAccount} className="form">
          <label>
            Kind
            <select name="kind" required defaultValue="checking">
              {Object.entries(ACCOUNT_KINDS).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Name
            <input name="name" required placeholder="SoFi Checking" />
          </label>
          <label>
            Bank or place <small>(optional)</small>
            <input name="institution" placeholder="SoFi" />
          </label>
          <label className="only-checking">
            Safety buffer <small>(checking never drops below this)</small>
            <input name="buffer" inputMode="decimal" placeholder="500" />
          </label>
          <label className="only-card">
            Payment due day <small>(1 to 31)</small>
            <input name="dueDay" inputMode="numeric" placeholder="15" />
          </label>
          <label>
            Balance today <small className="only-card">(amount owed)</small>
            <input name="balance" inputMode="decimal" placeholder="0.00" />
          </label>
          <button className="button button--primary">Add account</button>
        </form>
      </details>
    </Screen>
  );
}

function AccountGroup({
  title,
  rows,
  byAccount,
}: {
  title: string;
  rows: Account[];
  byAccount: Map<number, Balance[]>;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="account-group">
      <h2>{title}</h2>
      {rows.map((account) => (
        <AccountCard key={account.id} account={account} history={byAccount.get(account.id) ?? []} />
      ))}
    </section>
  );
}

function AccountCard({ account, history }: { account: Account; history: Balance[] }) {
  const latest = history[0];
  const card = account.kind === "credit_card";
  return (
    <article className="card account">
      <header className="account-head">
        <div>
          <h3>{account.name}</h3>
          <p className="muted">
            {ACCOUNT_KINDS[account.kind].label}
            {account.institution && ` · ${account.institution}`}
            {account.bufferCents !== null && (
              <> · buffer <Money cents={account.bufferCents} /></>
            )}
            {account.dueDay !== null && ` · due on day ${account.dueDay}`}
          </p>
        </div>
        <div className="account-balance">
          {latest ? <Money cents={latest.balanceCents} owed={card} /> : <span className="muted">No balance</span>}
          {latest && <small className="muted">{shortDate(latest.asOf)}</small>}
        </div>
      </header>

      <div className="account-actions">
      <details>
        <summary className="chip">Update</summary>
        <form action={recordBalance} className="form form--inline">
          <input type="hidden" name="id" value={account.id} />
          <label>
            {card ? "Amount owed" : "Balance"}
            <input name="balance" inputMode="decimal" required />
          </label>
          <label>
            As of
            <input name="asOf" type="date" defaultValue={todayISO()} required />
          </label>
          <button className="button button--primary">Save</button>
        </form>
        {history.length > 1 && (
          <ol className="history">
            {history.slice(0, 12).map((row) => (
              <li key={row.id}>
                <span>{shortDate(row.asOf)}</span>
                <Money cents={row.balanceCents} owed={card} />
              </li>
            ))}
          </ol>
        )}
      </details>

      <details>
        <summary className="chip">Edit</summary>
        <form action={updateAccount} className="form">
          <input type="hidden" name="id" value={account.id} />
          <label>
            Name
            <input name="name" required defaultValue={account.name} />
          </label>
          <label>
            Bank or place
            <input name="institution" defaultValue={account.institution ?? ""} />
          </label>
          {account.kind === "checking" && (
            <label>
              Safety buffer
              <input
                name="buffer"
                inputMode="decimal"
                defaultValue={account.bufferCents === null ? "" : (account.bufferCents / 100).toFixed(2)}
              />
            </label>
          )}
          {card && (
            <label>
              Payment due day
              <input name="dueDay" inputMode="numeric" defaultValue={account.dueDay ?? ""} />
            </label>
          )}
          <button className="button button--primary">Save changes</button>
        </form>
        <details className="remove">
          <summary>Remove account</summary>
          <form action={archiveAccount} className="form">
            <input type="hidden" name="id" value={account.id} />
            <p className="muted">
              {account.name} and its balance history will be hidden from
              BudgIT. Are you sure?
            </p>
            <button className="button button--danger">Yes, remove {account.name}</button>
          </form>
        </details>
      </details>
      </div>
    </article>
  );
}
