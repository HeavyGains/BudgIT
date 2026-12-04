import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { accounts, imports, transactions, type Import, type Transaction, type TransactionSplit } from "@/db/schema";
import {
  activeFilterCount,
  amountMatch,
  filterQuery,
  likePattern,
  categoryHref,
  PAGE_SIZE,
  parseActivityFilter,
  type ActivityFilter,
} from "@/lib/activity-filter";
import { formatCents } from "@/lib/money";
import { refreshTransfers } from "@/lib/transfers-db";
import type { CategoryLists } from "@/lib/categories";
import { categoryLists } from "@/lib/categories-db";
import { getPaystub } from "@/lib/paystubs-db";
import { getSplitRule } from "@/lib/split-rules-db";
import { categoryShare, inCategory, splitSide, splitsFor } from "@/lib/splits-db";
import { refreshVendors } from "@/lib/vendors-db";
import { saveVendor, toggleTransfer } from "./actions";
import { SplitEditor } from "./SplitEditor";
import { TxSheet } from "./TxSheet";

export const metadata: Metadata = { title: "Activity" };
export const dynamic = "force-dynamic";

function day(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** "2026-11-22" -> "11/22/26", for the phone. */
function shortDay(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`;
}

/** "2026-11-22" -> "Sunday, November 22, 2026", for the details sheet. */
function fullDay(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

/** "2026-11-22 18:04:11" (UTC, from SQLite) -> "Nov 22, 2026". */
function stampDay(stamp: string) {
  const d = new Date(`${stamp.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? stamp : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function typeLabel(type: string) {
  return type.replaceAll("_", " ").toLowerCase();
}

function conditions(f: ActivityFilter): SQL[] {
  const size = sql`abs(${transactions.amountCents})`;
  const out: SQL[] = [eq(accounts.archived, false)];
  if (f.q) {
    const like = likePattern(f.q);
    const words = sql`(${transactions.description} like ${like} escape '\\' or ${transactions.vendor} like ${like} escape '\\')`;
    const amount = amountMatch(f.q);
    out.push(amount ? sql`(${words} or ${size} between ${amount.lo} and ${amount.hi})` : words);
  }
  if (f.accountId) out.push(eq(transactions.accountId, f.accountId));
  if (f.type) out.push(eq(transactions.type, f.type));
  // A split row shows under every category it has a piece in.
  if (f.category) out.push(inCategory(f.category === "none" ? null : f.category));
  if (f.dir === "in") out.push(sql`${transactions.amountCents} > 0`);
  if (f.dir === "out") out.push(sql`${transactions.amountCents} < 0`);
  if (f.show === "money") out.push(sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`);
  if (f.show === "transfers") out.push(eq(transactions.flow, "transfer"));
  if (f.from) out.push(gte(transactions.postedOn, f.from));
  if (f.to) out.push(lte(transactions.postedOn, f.to));
  if (f.minCents !== null) out.push(sql`${size} >= ${f.minCents}`);
  if (f.maxCents !== null) out.push(sql`${size} <= ${f.maxCents}`);
  return out;
}

type Params = Record<string, string | string[] | undefined>;

const notTransfer = sql`coalesce(${transactions.flow}, 'normal') <> 'transfer'`;

/** The pieces of a split as "Auto, Insurance". */
function pieceNames(pieces: TransactionSplit[]) {
  return [...new Set(pieces.map((p) => p.category ?? "Uncategorized"))].join(", ");
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const openId = Number(typeof params.tx === "string" ? params.tx : "");
  const added = typeof params.added === "string" ? params.added : undefined;
  const f = parseActivityFilter(params);
  const where = and(...conditions(f));
  const catName = f.category === "none" ? null : f.category;
  // In a category view a split row only counts its pieces in that category.
  const share = f.category ? categoryShare(catName) : null;
  // Otherwise money in and out count split pieces by their own sign, so a paycheck
  // split by a pay stub adds gross pay to money in and its deductions to money out.
  const inShare = share ?? splitSide("in");
  const outShare = share ?? splitSide("out");
  const db = await getDb();
  await refreshTransfers(db);
  await refreshVendors(db);
  const cats = await categoryLists(db);

  const [rows, [summary], accountList, typeList, files, [open]] = await Promise.all([
    db
      .select({ tx: transactions, account: accounts.name })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .where(where)
      .orderBy(desc(transactions.postedOn), desc(transactions.id))
      .limit(f.limit),
    db
      .select({
        count: sql<number>`count(*)`,
        // Transfers move money between your own accounts, so they are not totalled.
        inCents: sql<number>`coalesce(sum(case when ${inShare} > 0 and ${notTransfer} then ${inShare} end), 0)`,
        outCents: sql<number>`coalesce(sum(case when ${outShare} < 0 and ${notTransfer} then ${outShare} end), 0)`,
        transfers: sql<number>`coalesce(sum(case when ${transactions.flow} = 'transfer' then 1 end), 0)`,
      })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.accountId))
      .where(where),
    db
      .selectDistinct({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .innerJoin(transactions, eq(transactions.accountId, accounts.id))
      .where(eq(accounts.archived, false))
      .orderBy(asc(accounts.name)),
    db.selectDistinct({ type: transactions.type }).from(transactions).orderBy(asc(transactions.type)),
    db
      .select({ file: imports, account: accounts.name })
      .from(imports)
      .innerJoin(accounts, eq(accounts.id, imports.accountId))
      .orderBy(desc(imports.id))
      .limit(5),
    Number.isInteger(openId) && openId > 0
      ? db
          .select({ tx: transactions, account: accounts.name, file: imports })
          .from(transactions)
          .innerJoin(accounts, eq(accounts.id, transactions.accountId))
          .leftJoin(imports, eq(imports.id, transactions.importId))
          .where(eq(transactions.id, openId))
      : Promise.resolve([]),
  ]);
  const [pair] = open?.tx.pairId
    ? await db
        .select({ tx: transactions, account: accounts.name })
        .from(transactions)
        .innerJoin(accounts, eq(accounts.id, transactions.accountId))
        .where(eq(transactions.id, open.tx.pairId))
    : [];
  const splits = await splitsFor(db, [...rows.map((r) => r.tx.id), ...(open ? [open.tx.id] : [])]);
  const hasRule = open?.tx.vendorKey ? (await getSplitRule(db, open.tx.vendorKey)) !== null : false;
  const hasStub = open?.tx.vendorKey && open.tx.amountCents > 0 ? (await getPaystub(db, open.tx.vendorKey)) !== null : false;
  const listQuery = filterQuery(f);
  const txHref = (id: number) => `/activity${listQuery ? `${listQuery}&` : "?"}tx=${id}`;

  const total = Number(summary.count);
  const transferCount = Number(summary.transfers);
  const filtering = f.q !== "" || activeFilterCount(f) > 0;
  const nothingImported = accountList.length === 0;
  const extra = activeFilterCount(f);
  const money = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

  return (
    <Screen title="Activity" intro="Every transaction across your accounts, newest first.">
      {added !== undefined && (
        <p className="card ok">Imported {added} new transaction{added === "1" ? "" : "s"}.</p>
      )}
      {nothingImported ? (
        <section className="card empty">
          <h2>No transactions yet</h2>
          <p>Import your SoFi checking CSV from the + button and your transactions show up here.</p>
          <Link href="/import">Import a file</Link>
        </section>
      ) : (
        <>
          <form className="card activity-search" action="/activity" role="search">
            <div className="search-row">
              <label className="visually-hidden" htmlFor="q">Search</label>
              <input id="q" name="q" type="search" defaultValue={f.q} placeholder="Vendor or amount, like Shell or 64.13" enterKeyHint="search" />
              <button className="button button--primary" type="submit">Search</button>
            </div>
            <details className="filters">
              <summary>Filters{extra > 0 ? ` (${extra})` : ""}</summary>
              <div className="filter-grid">
                <label>
                  Account
                  <select name="account" defaultValue={f.accountId ?? ""}>
                    <option value="">All accounts</option>
                    {accountList.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Type
                  <select name="type" defaultValue={f.type ?? ""}>
                    <option value="">All types</option>
                    {typeList.map(({ type }) => (
                      <option key={type} value={type}>{typeLabel(type)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Category
                  <select name="cat" defaultValue={f.category ?? ""}>
                    <option value="">All categories</option>
                    <CategoryOptions cats={cats} />
                    <option value="none">Uncategorized</option>
                  </select>
                </label>
                <label>
                  In or out
                  <select name="dir" defaultValue={f.dir}>
                    <option value="all">Both</option>
                    <option value="out">Money out</option>
                    <option value="in">Money in</option>
                  </select>
                </label>
                <label>
                  Show
                  <select name="show" defaultValue={f.show}>
                    <option value="all">Everything</option>
                    <option value="money">Spending and income only</option>
                    <option value="transfers">Transfers only</option>
                  </select>
                </label>
                <label>
                  From
                  <input name="from" type="date" defaultValue={f.from ?? ""} />
                </label>
                <label>
                  To
                  <input name="to" type="date" defaultValue={f.to ?? ""} />
                </label>
                <label>
                  Amount at least
                  <input name="min" inputMode="decimal" defaultValue={money(f.minCents)} placeholder="0.00" />
                </label>
                <label>
                  Amount at most
                  <input name="max" inputMode="decimal" defaultValue={money(f.maxCents)} placeholder="0.00" />
                </label>
              </div>
              <div className="filter-actions">
                <button className="button" type="submit">Apply</button>
                {filtering && <Link href="/activity">Clear all</Link>}
              </div>
            </details>
          </form>

          <section className="card">
            {f.category && (
              <div className="cat-head">
                <h2>{f.category === "none" ? "Uncategorized" : f.category}</h2>
                <Link href="/settings/categories">All categories</Link>
                <p className="muted">Tap a transaction to move it to another category. Turn off &ldquo;every transaction&rdquo; to change just that one.</p>
              </div>
            )}
            <p className="tx-summary">
              <span>
                {total.toLocaleString("en-US")} transaction{total === 1 ? "" : "s"}
                {filtering && <> match{total === 1 ? "es" : ""}</>}
              </span>
              {Number(summary.inCents) > 0 && <span className="amount amount--in">+{formatCents(Number(summary.inCents))}</span>}
              {Number(summary.outCents) < 0 && <span className="amount amount--out">{formatCents(Number(summary.outCents))}</span>}
            </p>
            {transferCount > 0 && f.show !== "transfers" && (
              <p className="tx-note muted">
                Totals leave out {transferCount.toLocaleString("en-US")} transfer{transferCount === 1 ? "" : "s"} between your accounts.{" "}
                <Link href={`/activity${filterQuery(f, { show: "transfers", limit: PAGE_SIZE })}`}>See them</Link>
              </p>
            )}
            {rows.length === 0 ? (
              <p className="muted">Nothing matches. Try fewer words or <Link href="/activity">clear the filters</Link>.</p>
            ) : (
              <ul className="tx-list">
                {rows.map(({ tx, account }) => {
                  const pieces = splits.get(tx.id) ?? [];
                  const part = f.category && pieces.length ? pieces.filter((p) => p.category === catName).reduce((a, p) => a + p.amountCents, 0) : null;
                  return (
                  <li key={tx.id}>
                    <span className="muted"><span className="d-long">{day(tx.postedOn)}</span><span className="d-short">{shortDay(tx.postedOn)}</span></span>
                    <span className="tx-desc">
                      <form action={toggleTransfer} className="tx-flow">
                        <input type="hidden" name="id" value={tx.id} />
                        {tx.flow === "transfer" ? (
                          <button className="chip chip--transfer" name="transfer" value="0" title="Tap to count this as spending or income">
                            ⇄<span className="chip-text"> {tx.flowNote ?? "Transfer"}</span>
                          </button>
                        ) : (
                          <button className="chip chip--ghost" name="transfer" value="1" title="Mark as a transfer between your accounts" aria-label="Mark as transfer">
                            ⇄
                          </button>
                        )}
                        {tx.flowByUser && (
                          <button className="chip chip--undo" name="transfer" value="auto" title="Undo your change and let BudgIT decide again">
                            ↺<span className="chip-text"> Undo</span>
                          </button>
                        )}
                      </form>
                      <Link className="tx-open" href={txHref(tx.id)} scroll={false}>{tx.vendor ?? tx.description}</Link>
                      <small className="muted">
                        {tx.flow !== "transfer" && (
                          <>
                            {" · "}
                            {pieces.length ? (
                              <Link className="tx-cat" href={txHref(tx.id)} scroll={false} title="Split across categories">
                                Split: {pieceNames(pieces)}
                              </Link>
                            ) : (
                              <Link
                                className={`tx-cat${tx.category ? "" : " tx-uncat"}`}
                                href={categoryHref(tx.category)}
                              >
                                {tx.category ?? "Uncategorized"}
                              </Link>
                            )}
                          </>
                        )}{" "}
                        · {account}
                      </small>
                    </span>
                    <span className={`amount ${tx.flow === "transfer" ? "muted" : (part ?? tx.amountCents) < 0 ? "amount--out" : "amount--in"}`}>
                      {formatCents(part ?? tx.amountCents)}
                      {part !== null && <small className="muted tx-split-of">of {formatCents(tx.amountCents)}</small>}
                    </span>
                    <span className="amount muted tx-bal">{formatCents(tx.balanceCents)}</span>
                  </li>
                  );
                })}
              </ul>
            )}
            {rows.length < total && (
              <p className="tx-more">
                <span className="muted">Showing {rows.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")}.</span>
                <Link href={`/activity${filterQuery(f, { limit: f.limit + PAGE_SIZE })}`} scroll={false}>
                  Show {Math.min(PAGE_SIZE, total - rows.length)} more
                </Link>
              </p>
            )}
          </section>
        </>
      )}
      {open && (
        <TxSheet closeHref={`/activity${listQuery}`} title={`Details for ${open.tx.vendor ?? open.tx.description}`}>
          <TxDetails cats={cats} hasRule={hasRule} hasStub={hasStub} pieces={splits.get(open.tx.id) ?? []} tx={open.tx} account={open.account} file={open.file} pair={pair} pairHref={pair ? txHref(pair.tx.id) : ""} />
        </TxSheet>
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

/** What the sheet shows for one transaction. */
function TxDetails({
  cats,
  hasRule,
  hasStub,
  pieces,
  tx,
  account,
  file,
  pair,
  pairHref,
}: {
  cats: CategoryLists;
  hasRule: boolean;
  /** True when the vendor is an employer with a pay stub. */
  hasStub: boolean;
  pieces: TransactionSplit[];
  tx: Transaction;
  account: string;
  file: Import | null;
  pair?: { tx: Transaction; account: string };
  pairHref: string;
}) {
  const transfer = tx.flow === "transfer";
  const countsAs = transfer ? "Transfer between your accounts" : tx.amountCents < 0 ? "Spending" : "Income";
  return (
    <>
      <p className={`tx-sheet-amount amount ${transfer ? "muted" : tx.amountCents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(tx.amountCents)}</p>
      <h2 className="tx-sheet-title">{tx.vendor ?? tx.description}</h2>
      <p className="muted">{fullDay(tx.postedOn)}</p>
      <dl className="tx-facts">
        <dt>Bank text</dt>
        <dd>{tx.description}</dd>
        <dt>Account</dt>
        <dd>{account}</dd>
        <dt>Type</dt>
        <dd>{typeLabel(tx.type)}</dd>
        <dt>Balance after</dt>
        <dd className="amount">{formatCents(tx.balanceCents)}</dd>
        <dt>Counts as</dt>
        <dd>
          {countsAs}
          {transfer && tx.flowNote && <span className="muted"> · {tx.flowNote}</span>}
          <small className="muted">{tx.flowByUser ? "You set this" : "Decided by BudgIT"}</small>
        </dd>
        {pair && (
          <>
            <dt>Other half</dt>
            <dd>
              <Link href={pairHref} scroll={false}>{pair.tx.description}</Link>
              <small className="muted">
                {day(pair.tx.postedOn)} · {pair.account} · <span className="amount">{formatCents(pair.tx.amountCents)}</span>
              </small>
            </dd>
          </>
        )}
        {pieces.length > 0 && !transfer && (
          <>
            <dt>Split</dt>
            <dd>
              <ul className="split-pieces">
                {pieces.map((p) => (
                  <li key={p.id}>
                    <Link className={p.category ? "" : "tx-uncat"} href={categoryHref(p.category)}>{p.category ?? "Uncategorized"}</Link>
                    <span className="amount">{formatCents(p.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt>Imported from</dt>
        <dd>
          {file ? file.fileName : "Unknown file"}
          <small className="muted">Added {stampDay(tx.createdAt)}</small>
        </dd>
      </dl>
      <form action={toggleTransfer} className="tx-sheet-actions">
        <input type="hidden" name="id" value={tx.id} />
        {transfer ? (
          <button className="button" name="transfer" value="0">Count as {tx.amountCents < 0 ? "spending" : "income"}</button>
        ) : (
          <button className="button" name="transfer" value="1">Mark as transfer</button>
        )}
        {tx.flowByUser && (
          <button className="button" name="transfer" value="auto">↺ Undo my change</button>
        )}
      </form>
      {!transfer && hasStub && pieces.some((p) => p.byRule) ? (
        <section className="tx-split">
          <p className="muted">Split by your {tx.vendor ?? "employer"} pay stub into gross pay and what came out of it.</p>
          <Link className="button" href={stubHref(tx)}>Edit pay stub</Link>
        </section>
      ) : !transfer && (
        <section className="tx-split">
          {tx.amountCents > 0 && tx.vendorKey && (tx.type === "DIRECT_DEPOSIT" || tx.category === "Paycheck") && (
            <p className="tx-stub-link">
              <Link href={stubHref(tx)}>{hasStub ? "Edit pay stub" : "Add pay stub"}</Link>
              <small className="muted"> Count taxes, 401(k) and insurance from your gross pay.</small>
            </p>
          )}
          <SplitEditor
            key={pieces.map((p) => `${p.id}:${p.category}:${p.amountCents}`).join("|") || "none"}
            id={tx.id}
            totalCents={tx.amountCents}
            cats={cats}
            ownCategory={tx.category}
            pieces={pieces.map((p) => ({ category: p.category, amountCents: p.amountCents }))}
            vendor={tx.vendor ?? tx.vendorKey ?? "vendor"}
            vendorKey={tx.vendorKey}
            hasRule={hasRule}
            byRule={pieces.some((p) => p.byRule)}
          />
        </section>
      )}
      <form action={saveVendor} className="tx-vendor-form">
        <input type="hidden" name="id" value={tx.id} />
        <label>
          Vendor name
          <input name="vendor" defaultValue={tx.vendor ?? ""} placeholder={tx.vendorKey ?? ""} maxLength={60} />
        </label>
        <label>
          Category
          <select name="category" defaultValue={tx.category ?? ""}>
            <option value="">Let BudgIT decide</option>
            <CategoryOptions cats={cats} />
          </select>
        </label>
        <label className="tx-every">
          <input type="checkbox" name="every" value="1" defaultChecked={!tx.categoryByUser} />
          Use this category for every {tx.vendor ?? "vendor"} transaction, past and future
        </label>
        {pieces.length > 0 && <small className="muted">This one is split, so it counts in its split categories. The category here is for {tx.vendor ?? "this vendor"}&apos;s other transactions.</small>}
        <small className="muted">{tx.categoryByUser ? "You picked this category for just this one." : "Clear the name to go back to BudgIT's."}</small>
        <button className="button button--primary" type="submit">Save</button>
      </form>
    </>
  );
}

/** The pay stub form for this paycheck's employer, with this paycheck picked. */
function stubHref(tx: Transaction) {
  return `/settings/paystubs?employer=${encodeURIComponent((tx.vendorKey ?? "").toLowerCase())}&tx=${tx.id}`;
}

/** Every category as select options, spending first. */
function CategoryOptions({ cats }: { cats: CategoryLists }) {
  return (
    <>
      <optgroup label="Spending">
        {cats.spending.map((c) => <option key={c} value={c}>{c}</option>)}
      </optgroup>
      <optgroup label="Income">
        {cats.income.map((c) => <option key={c} value={c}>{c}</option>)}
      </optgroup>
    </>
  );
}
