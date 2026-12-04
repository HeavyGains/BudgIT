"use client";

import { useActionState, useState } from "react";
import type { CategoryLists } from "@/lib/categories";
import { formatCents } from "@/lib/money";
import { lineCents, readSplits, splitLeft } from "@/lib/splits";
import { removeSplit, saveSplit, stopSplitRule, type SplitState } from "./actions";

type Line = { key: number; category: string; amount: string };

let nextKey = 1;
const line = (category = "", amount = ""): Line => ({ key: nextKey++, category, amount });
const dollars = (cents: number) => (Math.abs(cents) / 100).toFixed(2);

/**
 * Splitting one transaction across categories, in the details sheet.
 * The lines must add up to the transaction before Save turns on.
 */
export function SplitEditor({
  id,
  totalCents,
  cats,
  ownCategory,
  pieces,
  vendor,
  vendorKey,
  hasRule,
  byRule,
}: {
  id: number;
  totalCents: number;
  cats: CategoryLists;
  ownCategory: string | null;
  /** The saved split, empty when there is none. */
  pieces: { category: string | null; amountCents: number }[];
  /** The vendor's shown name, and its key for the split rule (null when unknown). */
  vendor: string;
  vendorKey: string | null;
  /** True when this vendor has a split rule. */
  hasRule: boolean;
  /** True when this row's split came from that rule. */
  byRule: boolean;
}) {
  const split = pieces.length > 0;
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>(() =>
    split ? pieces.map((p) => line(p.category ?? "", dollars(p.amountCents))) : [line(ownCategory ?? ""), line()],
  );
  const [state, action, pending] = useActionState<SplitState, FormData>(saveSplit, { error: null, saved: 0 });

  const left = splitLeft(lines.map((l) => lineCents(l.amount) ?? 0), totalCents);
  const check = readSplits(lines, totalCents, cats.all);
  const set = (key: number, change: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  if (!open) {
    return (
      <>
        {byRule && <p className="muted">Split by your rule for every {vendor} transaction. The parts scale with each amount.</p>}
        <div className="tx-split-actions">
          <button type="button" className="button" onClick={() => setOpen(true)}>
            {split ? "Edit split" : "Split across categories"}
          </button>
          {split && !byRule && (
            <form action={removeSplit}>
              <input type="hidden" name="id" value={id} />
              <button className="button">Remove split</button>
            </form>
          )}
          {hasRule && vendorKey && (
            <form action={stopSplitRule}>
              <input type="hidden" name="vendorKey" value={vendorKey} />
              <button className="button">Stop splitting every {vendor}</button>
            </form>
          )}
        </div>
      </>
    );
  }

  return (
    <form action={action} className="tx-split-form">
      <input type="hidden" name="id" value={id} />
      <h3>Split {formatCents(Math.abs(totalCents))}</h3>
      <p className="muted">Give each part a category and an amount. The parts must add up to the whole.</p>
      <ul className="split-lines">
        {lines.map((l, i) => (
          <li key={l.key}>
            <select name="cat" value={l.category} onChange={(e) => set(l.key, { category: e.target.value })} aria-label={`Category for part ${i + 1}`}>
              <option value="">Pick a category</option>
              <optgroup label="Spending">
                {cats.spending.map((c) => <option key={c} value={c}>{c}</option>)}
              </optgroup>
              <optgroup label="Income">
                {cats.income.map((c) => <option key={c} value={c}>{c}</option>)}
              </optgroup>
            </select>
            <input
              name="amt"
              inputMode="decimal"
              placeholder="0.00"
              value={l.amount}
              onChange={(e) => set(l.key, { amount: e.target.value })}
              aria-label={`Amount for part ${i + 1}`}
            />
            {left > 0 && (
              <button type="button" className="chip" title="Put what is left on this part" onClick={() => set(l.key, { amount: dollars((lineCents(l.amount) ?? 0) + left) })}>
                + rest
              </button>
            )}
            {lines.length > 2 && (
              <button type="button" className="icon-button" aria-label={`Remove part ${i + 1}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className={`split-left ${left === 0 ? "ok" : "warn"}`} aria-live="polite">
        {left === 0 ? "All of it is assigned." : left > 0 ? `${formatCents(left)} left to assign` : `${formatCents(-left)} too much`}
      </p>
      {vendorKey && (
        <label className="tx-every">
          <input type="checkbox" name="every" value="1" defaultChecked={hasRule} />
          <span>
            Split every {vendor} transaction this way, past and future
            <small className="muted"> The parts keep the same proportions when the amount changes.</small>
          </span>
        </label>
      )}
      <div className="tx-split-actions">
        <button type="button" className="button" onClick={() => setLines((ls) => [...ls, line()])} disabled={lines.length >= 20}>
          Add a part
        </button>
        <button className="button button--primary" disabled={!check.ok || pending}>
          {pending ? "Saving…" : "Save split"}
        </button>
        <button type="button" className="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {!check.ok && left === 0 && <small className="muted">{check.error}</small>}
      {state.error && <p className="notice" role="alert">{state.error}</p>}
    </form>
  );
}
