"use client";

import { useActionState } from "react";
import { saveNote, type NoteState } from "./actions";

/** Your note on a bill, in your own words. BudgIT's AI reads it into rules. */
export function BillNote({ id, note, summary }: { id: number; note: string; summary: string | null }) {
  const [state, action, pending] = useActionState<NoteState, FormData>(saveNote, { error: null });
  const shown = state.saved ? state.summary : summary;
  return (
    <form action={action} className="bill-note">
      <input type="hidden" name="id" value={id} />
      <label>
        Your note
        <textarea
          name="note"
          rows={3}
          maxLength={1000}
          defaultValue={note}
          placeholder="Like: same amount for 6 months, then the premium changes a little. Ask me if it changes in between."
        />
      </label>
      <div className="bill-edit-buttons">
        <button className="button" disabled={pending}>
          {pending ? "Reading…" : "Save note"}
        </button>
      </div>
      {shown && (
        <p className="muted" role="status">
          BudgIT reads this as: {shown}
        </p>
      )}
      {state.error && <p className="notice-text" role="alert">{state.error}</p>}
    </form>
  );
}
