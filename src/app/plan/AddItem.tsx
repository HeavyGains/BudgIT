"use client";

import { useActionState } from "react";
import { addItem, type PlanState } from "./actions";

export function AddItem({ categories }: { categories: { group: string; names: string[] }[] }) {
  const [state, action, pending] = useActionState<PlanState, FormData>(addItem, { error: null });
  return (
    <form action={action} className="form" key={state.saved}>
      <label>
        What
        <input name="label" required maxLength={80} placeholder="DMV registration: Tacoma" />
      </label>
      <label>
        Amount
        <input name="amount" required inputMode="decimal" placeholder="185.00" />
      </label>
      <label>
        Date
        <input name="on" type="date" required />
      </label>
      <label>
        Repeats
        <select name="repeat" defaultValue="yearly">
          <option value="yearly">Every year</option>
          <option value="once">Just once</option>
        </select>
      </label>
      <label>
        Category
        <select name="category" defaultValue="">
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
      <button className="button button--primary" disabled={pending}>
        Add
      </button>
      {state.error && (
        <p className="notice-text" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
