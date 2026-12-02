"use client";

import { useState, useTransition } from "react";
import { formatCents } from "@/lib/money";
import { commitImport, previewImport, type Preview } from "./actions";

type Picked = { name: string; text: string };

function day(iso: string | null) {
  return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}

export function ImportForm({ accounts }: { accounts: { id: number; name: string }[] }) {
  const [accountId, setAccountId] = useState(accounts[0].id);
  const [file, setFile] = useState<Picked | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();

  function check(id: number, next: Picked | null) {
    setPreview(null);
    setError("");
    if (!next) return;
    start(async () => {
      const result = await previewImport(id, next.text);
      if ("error" in result) setError(result.error);
      else setPreview(result);
    });
  }

  async function pick(input: HTMLInputElement) {
    const chosen = input.files?.[0];
    const next = chosen ? { name: chosen.name, text: await chosen.text() } : null;
    setFile(next);
    check(accountId, next);
  }

  function save() {
    if (!file) return;
    start(async () => {
      const result = await commitImport(accountId, file.name, file.text);
      if (result?.error) setError(result.error);
    });
  }

  const p = preview;
  return (
    <section className="card import">
      <div className="form form--inline">
        <label>
          Account
          <select
            value={accountId}
            onChange={(e) => {
              setAccountId(Number(e.target.value));
              check(Number(e.target.value), file);
            }}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          CSV file
          <input type="file" accept=".csv,text/csv" onChange={(e) => pick(e.currentTarget)} />
        </label>
      </div>

      {busy && <p className="muted">Reading the file…</p>}
      {error && <p className="notice-text" role="alert">{error}</p>}

      {p && (
        <div className="preview">
          {p.errors.map((e) => (
            <p key={e} className="notice-text">{e}</p>
          ))}
          <dl className="preview-stats">
            <dt>Rows in file</dt>
            <dd>{p.total}</dd>
            <dt>New</dt>
            <dd><b>{p.fresh}</b></dd>
            <dt>Already saved</dt>
            <dd>{p.duplicates}</dd>
            {p.pending > 0 && (
              <>
                <dt>Pending, skipped</dt>
                <dd>{p.pending}</dd>
              </>
            )}
            <dt>Dates</dt>
            <dd>{day(p.firstDate)} to {day(p.lastDate)}</dd>
            {p.closingCents !== null && (
              <>
                <dt>Ending balance</dt>
                <dd className="amount">{formatCents(p.closingCents)}</dd>
              </>
            )}
          </dl>

          {p.sameFile && <p className="warn">You imported this exact file before.</p>}
          {p.breaks.length === 0 && p.total > 1 && <p className="ok">Balance check passed: every row adds up to the next.</p>}
          {p.breaks.length > 0 && (
            <div className="warn">
              <p>
                Balance check: {p.breaks.length} place{p.breaks.length > 1 ? "s" : ""} where the running balance does not add up, so rows may be missing.
              </p>
              <ul>
                {p.breaks.slice(0, 5).map((b, i) => (
                  <li key={i}>
                    {day(b.date)}, {b.description}: expected {formatCents(b.expectedCents)}, file says {formatCents(b.actualCents)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {p.gap && (
            <p className="warn">
              Transactions seem to be missing between {day(p.gap.from)} and {day(p.gap.to)}. Export a date range that covers that gap too.
            </p>
          )}

          {p.sample.length > 0 && (
            <ul className="tx-list">
              {p.sample.map((r) => (
                <li key={r.line}>
                  <span className="muted">{day(r.date)}</span>
                  <span className="tx-desc">{r.description}</span>
                  <span className={`amount ${r.amountCents < 0 ? "amount--out" : "amount--in"}`}>{formatCents(r.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}

          <button className="button button--primary" disabled={busy || !p.ok || p.fresh === 0} onClick={save}>
            {p.fresh === 0 ? "Nothing new to import" : `Import ${p.fresh} transaction${p.fresh > 1 ? "s" : ""}`}
          </button>
        </div>
      )}
    </section>
  );
}
