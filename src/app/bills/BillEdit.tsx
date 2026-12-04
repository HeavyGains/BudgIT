"use client";

import { useActionState } from "react";
import { saveBill, type EditState } from "./actions";

/** Your amount and next due date for one bill. Blank keeps BudgIT's. */
export function BillEdit({
  id,
  amount,
  next,
  typical,
  edited,
}: {
  id: number;
  /** Your amount as typed, or "" for BudgIT's. */
  amount: string;
  /** Your next date, or "" for BudgIT's. */
  next: string;
  /** BudgIT's amount and date, shown as placeholders. */
  typical: { amount: string; next: string };
  edited: boolean;
}) {
  const [state, action, pending] = useActionState<EditState, FormData>(saveBill, { error: null });
  return (
    <form action={action} className="bill-edit">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="auto" value={typical.next} />
      <label>
        Amount
        <input name="amount" inputMode="decimal" defaultValue={amount} placeholder={typical.amount} aria-describedby={`bill-${id}-hint`} />
      </label>
      <label>
        Next due
        <input name="next" type="date" defaultValue={next || typical.next} />
      </label>
      <div className="bill-edit-buttons">
        <button className="button button--primary" disabled={pending}>
          Save
        </button>
        {edited && (
          <button className="button button--quiet" name="reset" value="1" disabled={pending}>
            Use BudgIT&apos;s
          </button>
        )}
      </div>
      <small id={`bill-${id}-hint`} className="muted">
        Leave the amount blank to use BudgIT&apos;s. Saving confirms the bill.
      </small>
      {state.error && <p className="notice-text" role="alert">{state.error}</p>}
      {!state.error && state.saved && <p className="ok" role="status">Saved.</p>}
    </form>
  );
}
