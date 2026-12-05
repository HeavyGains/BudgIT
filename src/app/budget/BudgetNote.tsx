"use client";

import Link from "next/link";
import { useActionState } from "react";
import { setNote, type NoteState } from "./actions";

/** Your note on how to forecast a category. Saving it offers to let Ask BudgIT act on it. */
export function BudgetNote({ category, label, note }: { category: string; label: string; note: string }) {
  const [state, action, pending] = useActionState<NoteState, FormData>(setNote, {});
  const current = state.saved ? (state.note ?? "") : note;
  return (
    <form action={action} className="form budget-note">
      <input type="hidden" name="category" value={category} />
      <label>
        Note for Ask BudgIT
        <textarea name="note" rows={2} maxLength={1000} defaultValue={note} placeholder="Like: estimate forecasted amount and frequency from past transactions" />
      </label>
      <div className="budget-buttons">
        <button className="button" disabled={pending}>
          {pending ? "Saving…" : "Save note"}
        </button>
        {current && (
          <Link className="button button--primary" href={`/ask?apply=${encodeURIComponent(category || "Uncategorized")}`}>
            Have Ask BudgIT apply it
          </Link>
        )}
      </div>
      {state.saved && (
        <p className="muted" role="status">
          {current ? `Note saved. Ask BudgIT reads it, but nothing changes in ${label} until you have it apply the note and you confirm.` : "Note cleared."}
        </p>
      )}
    </form>
  );
}
