"use client";

import { useActionState } from "react";
import { saveItem, type PlanState } from "./actions";

export type ItemValues = { id: number; label: string; amountCents: number; on: string; repeat: "yearly" | "once"; category: string | null; note: string | null };

/** The add form, or the edit form for one item when given its values. */
export function ItemForm({ categories, item }: { categories: { group: string; names: string[] }[]; item?: ItemValues }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(saveItem, { error: null });
  return (
    <form action={action} className="form plan-form" key={item ? undefined : state.saved}>
      {item && <input type="hidden" name="id" value={item.id} />}
      <label>
        What
        <input name="label" required maxLength={80} defaultValue={item?.label} placeholder="DMV registration: Tacoma" />
      </label>
      <label>
        Amount
        <input name="amount" required inputMode="decimal" defaultValue={item ? (item.amountCents / 100).toFixed(2) : undefined} placeholder="185.00" />
      </label>
      <label>
        Date
        <input name="on" type="date" required defaultValue={item?.on} />
      </label>
      <label>
        Repeats
        <select name="repeat" defaultValue={item?.repeat ?? "yearly"}>
          <option value="yearly">Every year</option>
          <option value="once">Just once</option>
        </select>
      </label>
      <label>
        Category
        <select name="category" defaultValue={item?.category ?? ""}>
          <option value="">None</option>
          {categories.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.names.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label>
        Note
        <input name="note" maxLength={500} defaultValue={item?.note ?? ""} />
      </label>
      <button className="button button--primary" disabled={pending}>
        {pending ? "Saving…" : item ? "Save" : "Add"}
      </button>
      {state.error && (
        <p className="notice-text" role="alert">
          {state.error}
        </p>
      )}
      {item && state.saved && !state.error && (
        <p className="muted" role="status">
          Saved.
        </p>
      )}
    </form>
  );
}
