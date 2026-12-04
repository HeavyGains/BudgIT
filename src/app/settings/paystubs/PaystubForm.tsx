"use client";

import { useActionState, useState } from "react";
import { formatCents, parseCents } from "@/lib/money";
import { DEFAULT_LINES, readPaystub, type Paystub } from "@/lib/paystubs";
import { saveStub, type StubState } from "./actions";

type Line = { key: number; label: string; category: string; amount: string; scales: boolean };

let nextKey = 1;
const dollars = (cents: number) => (cents / 100).toFixed(2);

function shortDay(iso: string) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Typing in a pay stub: gross pay and each deduction. The totals update
 * as you type, and Save turns on once gross minus deductions comes to
 * the paycheck you picked.
 */
export function PaystubForm({
  employer,
  paychecks,
  txId,
  income,
  spending,
  saved,
}: {
  employer: string;
  /** Recent deposits from the employer, newest first. */
  paychecks: { id: number; postedOn: string; amountCents: number }[];
  txId: number;
  income: string[];
  spending: string[];
  /** The stub already saved for this employer, if any. */
  saved: Paystub | null;
}) {
  const known = new Set(spending);
  const [tx, setTx] = useState(txId);
  const [gross, setGross] = useState(saved ? dollars(saved.grossCents) : "");
  const [incomeCategory, setIncome] = useState(saved?.incomeCategory ?? (income.includes("Paycheck") ? "Paycheck" : income[0] ?? ""));
  const [lines, setLines] = useState<Line[]>(() =>
    saved
      ? saved.lines.map((l) => ({ key: nextKey++, label: l.label, category: l.category ?? "", amount: dollars(l.cents), scales: l.scales }))
      : DEFAULT_LINES.map((l) => ({ key: nextKey++, label: l.label, category: known.has(l.category) ? l.category : "", amount: "", scales: l.scales })),
  );
  const [state, action, pending] = useActionState<StubState, FormData>(saveStub, { error: null });

  const deposit = paychecks.find((p) => p.id === tx)?.amountCents ?? null;
  const grossCents = parseCents(gross) ?? 0;
  const deductions = lines.reduce((a, l) => a + Math.max(0, parseCents(l.amount) ?? 0), 0);
  const net = grossCents - deductions;
  const gap = deposit === null ? 0 : net - deposit;
  const check = readPaystub(gross, incomeCategory, lines, deposit, [...income, ...spending]);
  const set = (key: number, change: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  return (
    <form action={action} className="card stub-form">
      <h2>{employer} pay stub</h2>
      <p className="muted">
        Type the numbers from one real pay stub. Leave a line blank if it isn&apos;t on yours. If part of your pay goes to another bank account, put it on &ldquo;Other direct deposit&rdquo;, so only the rest is expected here. Every {employer} paycheck, past and future, is then split into gross pay and these deductions.
      </p>
      <label>
        This stub is for the paycheck deposited
        <select name="tx" value={tx} onChange={(e) => setTx(Number(e.target.value))}>
          {paychecks.map((p) => (
            <option key={p.id} value={p.id}>
              {shortDay(p.postedOn)}: {formatCents(p.amountCents)}
            </option>
          ))}
        </select>
      </label>
      <div className="stub-gross">
        <label>
          Gross pay
          <input name="gross" inputMode="decimal" placeholder="0.00" value={gross} onChange={(e) => setGross(e.target.value)} required />
        </label>
        <label>
          Counts as
          <select name="income" value={incomeCategory} onChange={(e) => setIncome(e.target.value)}>
            {income.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <h3>Deductions</h3>
      <ul className="stub-lines">
        {lines.map((l, i) => (
          <li key={l.key}>
            <input name="label" value={l.label} onChange={(e) => set(l.key, { label: e.target.value })} maxLength={40} placeholder="Name on the stub" aria-label={`Name for line ${i + 1}`} />
            <select name="cat" value={l.category} onChange={(e) => set(l.key, { category: e.target.value })} aria-label={`Category for ${l.label || `line ${i + 1}`}`}>
              <option value="">Pick a category</option>
              {spending.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input name="amt" inputMode="decimal" placeholder="0.00" value={l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} aria-label={`Amount for ${l.label || `line ${i + 1}`}`} />
            <label className="stub-scales" title="On: grows and shrinks with each paycheck, like taxes and a 401(k) percent. Off: the same every paycheck, like insurance.">
              <input type="checkbox" name="scales" value={i} checked={l.scales} onChange={(e) => set(l.key, { scales: e.target.checked })} />
              Scales with pay
            </label>
            <button type="button" className="icon-button" aria-label={`Remove ${l.label || `line ${i + 1}`}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="button" onClick={() => setLines((ls) => [...ls, { key: nextKey++, label: "", category: "", amount: "", scales: false }])} disabled={lines.length >= 30}>
        Add a line
      </button>

      <dl className="stub-sum" aria-live="polite">
        <dt>Gross pay</dt>
        <dd className="amount">{formatCents(grossCents)}</dd>
        <dt>Deductions</dt>
        <dd className="amount">-{formatCents(deductions)}</dd>
        <dt>Take-home</dt>
        <dd className="amount">{formatCents(net)}</dd>
        {deposit !== null && (
          <>
            <dt>Deposit</dt>
            <dd className="amount">{formatCents(deposit)}</dd>
          </>
        )}
      </dl>
      {deposit !== null && grossCents > 0 && (
        <p className={`split-left ${gap === 0 ? "ok" : "warn"}`}>
          {gap === 0 ? "Matches the deposit." : gap > 0 ? `${formatCents(gap)} more than the deposit. A deduction is missing or too small.` : `${formatCents(-gap)} less than the deposit. A deduction is too big, or gross is too small.`}
        </p>
      )}
      <div className="tx-split-actions">
        <button className="button button--primary" disabled={!check.ok || pending}>
          {pending ? "Saving…" : "Save pay stub"}
        </button>
      </div>
      {!check.ok && gap === 0 && grossCents > 0 && <small className="muted">{check.error}</small>}
      {state.error && <p className="notice" role="alert">{state.error}</p>}
    </form>
  );
}
