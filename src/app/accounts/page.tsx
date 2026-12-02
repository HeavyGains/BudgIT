import type { Metadata } from "next";
import { asc, desc, eq } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import {
  accounts,
  balances,
  positions,
  type Account,
  type Balance,
  type Position,
} from "@/db/schema";
import {
  ACCOUNT_KINDS,
  isBalanceOnly,
  isPriced,
  netWorthCents,
  todayISO,
} from "@/lib/accounts";
import { formatCents } from "@/lib/money";
import { getPrices, sortByValue, valueCents, type Prices } from "@/lib/prices";
import { addAccount, archiveAccount, recordBalance, setPosition, updateAccount } from "./actions";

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

  // Crypto and stocks: quantities times today's prices, fetched as the screen opens.
  const held = new Map<number, Position[]>();
  for (const row of await db.select().from(positions).orderBy(asc(positions.symbol))) {
    held.set(row.accountId, [...(held.get(row.accountId) ?? []), row]);
  }
  const symbolsOf = (kind: "crypto" | "stocks") =>
    list.filter((a) => a.kind === kind).flatMap((a) => (held.get(a.id) ?? []).map((p) => p.symbol));
  const [cryptoPrices, stockPrices] = await Promise.all([
    getPrices("crypto", symbolsOf("crypto")),
    getPrices("stocks", symbolsOf("stocks")),
  ]);
  const pricesFor = (a: Account) => (a.kind === "crypto" ? cryptoPrices : stockPrices);
  const valueOf = (a: Account) =>
    (held.get(a.id) ?? []).reduce((sum, p) => {
      const price = pricesFor(a).get(p.symbol);
      return sum + (price === undefined ? 0 : valueCents(p.quantity, price));
    }, 0);

  const total = (rows: Account[]) =>
    rows.reduce((sum, a) => {
      if (isPriced(a.kind)) return sum + valueOf(a);
      const latest = byAccount.get(a.id)?.[0];
      return sum + (latest ? netWorthCents(a.kind, latest.balanceCents) : 0);
    }, 0);
  const flow = list.filter((a) => !isBalanceOnly(a.kind));
  const holdings = list.filter((a) => isBalanceOnly(a.kind));

  return (
    <Screen
      title="Accounts"
      intro="Checking and savings get their balances from imports (+ then Import). The card follows in PR 8. Holdings are balances you type in, and crypto and stocks are valued at current prices."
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
            <dd><Money cents={total(holdings)} /></dd>
          </dl>
        </section>
      )}

      {[
        { title: "Cash flow accounts", rows: flow },
        { title: "Holdings", rows: holdings },
      ].map(
        (group) =>
          group.rows.length > 0 && (
            <section className="account-group" key={group.title}>
              <h2>{group.title}</h2>
              {group.rows.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  history={byAccount.get(account.id) ?? []}
                  positions={held.get(account.id) ?? []}
                  prices={pricesFor(account)}
                  value={valueOf(account)}
                />
              ))}
            </section>
          ),
      )}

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
          <label className="not-priced">
            Name
            <input name="name" placeholder="SoFi Checking" />
          </label>
          <label className="not-priced">
            Bank or place <small>(optional)</small>
            <input name="institution" placeholder="SoFi" />
          </label>
          <label className="only-priced">
            Exchange, wallet or brokerage
            <input name="place" placeholder="Coinbase, Kraken, Tangem, Fidelity" />
          </label>
          <fieldset className="only-priced coin-rows">
            <legend>Coins or tickers, and how many you hold</legend>
            {[0, 1, 2, 3].map((i) => (
              <div key={i}>
                <input name={`symbol${i}`} aria-label={`Symbol ${i + 1}`} autoCapitalize="characters" placeholder={["BTC", "ETH", "SOL", ""][i]} />
                <input name={`quantity${i}`} aria-label={`How many ${i + 1}`} inputMode="decimal" placeholder={["0.05", "1.2", "10", ""][i]} />
              </div>
            ))}
            <small>Add more later with Update.</small>
          </fieldset>
          <label className="only-checking">
            Safety buffer <small>(checking never drops below this)</small>
            <input name="buffer" inputMode="decimal" placeholder="500" />
          </label>
          <label className="only-card">
            Payment due day <small>(1 to 31)</small>
            <input name="dueDay" inputMode="numeric" placeholder="15" />
          </label>
          <label className="not-priced">
            Balance today <small className="only-card">(amount owed)</small>
            <input name="balance" inputMode="decimal" placeholder="0.00" />
          </label>
          <button className="button button--primary">Add account</button>
        </form>
      </details>
    </Screen>
  );
}

function AccountCard({
  account,
  history,
  positions,
  prices,
  value,
}: {
  account: Account;
  history: Balance[];
  positions: Position[];
  prices: Prices;
  value: number;
}) {
  const latest = history[0];
  const card = account.kind === "credit_card";
  const priced = isPriced(account.kind);
  const unpriced = positions.filter((p) => !prices.has(p.symbol)).length;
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
          {priced ? (
            <>
              <Money cents={value} />
              <small className={unpriced ? "warn" : "muted"}>
                {unpriced ? `${unpriced} price${unpriced > 1 ? "s" : ""} unavailable` : positions.length ? "Live prices" : "No holdings yet"}
              </small>
            </>
          ) : (
            <>
              {latest ? <Money cents={latest.balanceCents} owed={card} /> : <span className="muted">No balance</span>}
              {latest && <small className="muted">{shortDate(latest.asOf)}</small>}
            </>
          )}
        </div>
      </header>

      <div className="account-actions">
      {priced ? (
        <details>
          <summary className="chip">Update</summary>
          <form action={setPosition} className="form form--inline">
            <input type="hidden" name="id" value={account.id} />
            <label>
              {account.kind === "crypto" ? "Coin" : "Ticker"}
              <input name="symbol" required autoCapitalize="characters" placeholder={account.kind === "crypto" ? "BTC" : "VTI"} />
            </label>
            <label>
              How many <small>(0 removes it)</small>
              <input name="quantity" inputMode="decimal" required placeholder="0.5" />
            </label>
            <button className="button button--primary">Save</button>
          </form>
        </details>
      ) : (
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
      )}

      <details>
        <summary className="chip">Edit</summary>
        <form action={updateAccount} className="form">
          <input type="hidden" name="id" value={account.id} />
          <label>
            {priced ? "Exchange, wallet or brokerage" : "Name"}
            <input name="name" required defaultValue={account.name} />
          </label>
          {!priced && (
            <label>
              Bank or place
              <input name="institution" defaultValue={account.institution ?? ""} />
            </label>
          )}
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
      {priced && positions.length > 0 && (
        <ul className="coins">
          {sortByValue(positions, prices).map((p) => {
            const price = prices.get(p.symbol);
            return (
              <li key={p.id}>
                <span>
                  <b>{p.symbol}</b> {p.quantity}
                  {price !== undefined && <small> @ <Money cents={Math.round(price * 100)} /></small>}
                </span>
                {price === undefined ? <span className="warn">No price</span> : <Money cents={valueCents(p.quantity, price)} />}
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
