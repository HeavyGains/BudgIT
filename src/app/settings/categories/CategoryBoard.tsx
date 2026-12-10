"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import { categoryHref } from "@/lib/activity-filter";
import { moveCategory, moveGroup, sameLayout, type CategoryKind, type CategoryLayout } from "@/lib/categories";
import { formatCents } from "@/lib/money";
import { remove, removeGroupAction, rename, renameGroupAction, saveLayoutAction } from "./actions";

export type BoardCategory = { id: number; name: string; count: number; cents: number; bucket: "need" | "want" | "save" | null };

/** Short tag on each spending category: what it counts as on the Budget page's Needs / Wants / Savings view. */
const BUCKET_SHORT = { need: "Need", want: "Want", save: "Save" } as const;
export type BoardGroup = { id: number; name: string; kind: CategoryKind; cats: BoardCategory[] };

type Drag = { type: "cat" | "group"; id: number; start: CategoryLayout };
type Editing = { type: "cat" | "group"; id: number } | null;

const OPEN_KEY = "budgit.categoryGroupsOpen";
const OPEN_EVENT = "budgit:category-groups-open";
function readOpen(): string {
  try {
    return localStorage.getItem(OPEN_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}
function parseOpen(raw: string): Set<number> {
  try {
    const ids: unknown = JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.filter((n): n is number => typeof n === "number") : []);
  } catch {
    return new Set();
  }
}
function subscribeOpen(onChange: () => void) {
  window.addEventListener(OPEN_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(OPEN_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const layoutOf = (groups: BoardGroup[]): CategoryLayout => groups.map((g) => ({ id: g.id, categoryIds: g.cats.map((c) => c.id) }));

/**
 * Settings > Categories as an accordion of major groups. Tap a group to
 * open it; drag the grip to reorder categories, move them between groups,
 * or reorder the groups themselves. Each drop is saved right away.
 */
export function CategoryBoard({ groups }: { groups: BoardGroup[] }) {
  const [source, setSource] = useState(groups);
  const [layout, setLayout] = useState(() => layoutOf(groups));
  const layoutRef = useRef(layout);
  if (source !== groups) {
    // Fresh data from the server (after a save, rename or remove).
    setSource(groups);
    setLayout(layoutOf(groups));
  }
  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  const [editing, setEditing] = useState<Editing>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  // Which groups are open is kept on this device, so a rename doesn't fold everything up.
  const openRaw = useSyncExternalStore(subscribeOpen, readOpen, () => "[]");
  const open = useMemo(() => parseOpen(openRaw), [openRaw]);
  const changeOpen = (fn: (s: Set<number>) => void) => {
    const next = parseOpen(readOpen());
    fn(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
    } catch {}
    window.dispatchEvent(new Event(OPEN_EVENT));
  };

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const catById = new Map(groups.flatMap((g) => g.cats).map((c) => [c.id, c]));
  const allCats = layout.flatMap((g) => g.categoryIds.map((id) => catById.get(id)!)).filter(Boolean);

  const update = (next: CategoryLayout) => {
    layoutRef.current = next;
    setLayout(next);
  };

  const save = (next: CategoryLayout, revertTo: CategoryLayout) => {
    if (sameLayout(next, revertTo)) return;
    setProblem(null);
    startSaving(async () => {
      const p = await saveLayoutAction(next);
      if (p) {
        setProblem(p);
        update(revertTo);
      }
    });
  };

  // --- Dragging, with pointer events so it works with a finger on a tablet too.
  const startDrag = (type: Drag["type"], id: number) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setEditing(null);
    setDrag({ type, id, start: layoutRef.current });
  };

  const onDragMove = (e: PointerEvent) => {
    if (!drag) return;
    const edge = 70;
    if (e.clientY < edge) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 14);
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return;
    const current = layoutRef.current;
    const groupEl = el.closest<HTMLElement>("[data-group]");
    if (!groupEl) return;
    const overGroup = Number(groupEl.dataset.group);

    if (drag.type === "group") {
      if (overGroup === drag.id) return;
      const rect = groupEl.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      const rest = current.filter((g) => g.id !== drag.id).map((g) => g.id);
      const next = moveGroup(current, drag.id, rest.indexOf(overGroup) + (after ? 1 : 0));
      if (!sameLayout(next, current)) update(next);
      return;
    }

    const rowEl = el.closest<HTMLElement>("[data-cat]");
    const overCat = rowEl ? Number(rowEl.dataset.cat) : 0;
    if (overCat === drag.id) return;
    const target = current.find((g) => g.id === overGroup);
    if (!target) return;
    const rest = target.categoryIds.filter((id) => id !== drag.id);
    let index: number;
    if (overCat) {
      const rect = rowEl!.getBoundingClientRect();
      index = rest.indexOf(overCat) + (e.clientY > rect.top + rect.height / 2 ? 1 : 0);
    } else {
      // Over a group's header or empty space: drop at the end of that group.
      if (target.categoryIds.includes(drag.id)) return;
      index = rest.length;
      if (!open.has(overGroup)) changeOpen((s) => s.add(overGroup));
    }
    const next = moveCategory(current, drag.id, overGroup, index);
    if (!sameLayout(next, current)) update(next);
  };

  const endDrag = () => {
    if (!drag) return;
    const start = drag.start;
    setDrag(null);
    save(layoutRef.current, start);
  };

  // Listen on the window: a dragged row is re-mounted when it moves to another group.
  const moveRef = useRef(onDragMove);
  const endRef = useRef(endDrag);
  useEffect(() => {
    moveRef.current = onDragMove;
    endRef.current = endDrag;
  });
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => moveRef.current(e);
    const end = () => endRef.current();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragging]);

  const moveGroupBy = (id: number, delta: number) => {
    const current = layoutRef.current;
    const at = current.findIndex((g) => g.id === id);
    const next = moveGroup(current, id, at + delta);
    update(next);
    save(next, current);
  };

  const allOpen = layout.length > 0 && layout.every((g) => open.has(g.id));

  return (
    <div className={`cg-board${drag ? " cg-board--dragging" : ""}`}>
      <div className="cg-tools">
        <p className="muted cat-hint">
          Tap a group to open it. Drag <Grip /> to reorder or move between groups.
        </p>
        <button type="button" className="button button--quiet" onClick={() => changeOpen((s) => (allOpen ? s.clear() : layout.forEach((g) => s.add(g.id))))}>
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>
      {problem && <p className="card notice" role="alert">{problem}</p>}
      {saving && <p className="visually-hidden" role="status">Saving…</p>}

      {layout.map((g, gi) => {
        const group = groupById.get(g.id);
        if (!group) return null;
        const cats = g.categoryIds.map((id) => catById.get(id)).filter((c): c is BoardCategory => !!c);
        const cents = cats.reduce((n, c) => n + c.cents, 0);
        const isOpen = open.has(g.id) && drag?.type !== "group";
        const editingGroup = editing?.type === "group" && editing.id === g.id;
        const sameKind = layout.map((x) => groupById.get(x.id)).filter((x): x is BoardGroup => !!x && x.id !== g.id && x.kind === group.kind);
        return (
          <section key={g.id} data-group={g.id} className={`card cg-group${drag?.type === "group" && drag.id === g.id ? " cg-dragged" : ""}`}>
            <div className="cg-head">
              <span className="cg-grip" role="button" aria-label={`Drag ${group.name}`} tabIndex={-1} onPointerDown={startDrag("group", g.id)}>
                <Grip />
              </span>
              <button
                type="button"
                className="cg-toggle"
                aria-expanded={isOpen}
                onClick={() => changeOpen((s) => (s.has(g.id) ? s.delete(g.id) : s.add(g.id)))}
              >
                <span className="cg-name">
                  {group.name}
                  {group.kind === "income" && !/income/i.test(group.name) && <span className="cg-kind"> income</span>}
                </span>
                <span className="cg-meta">
                  {cats.length} {cats.length === 1 ? "category" : "categories"}
                  {cents !== 0 && <> · <Amount cents={cents} /></>}
                </span>
                <svg className="cg-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
              <button
                type="button"
                className="cg-edit"
                aria-expanded={editingGroup}
                aria-label={`Edit the ${group.name} group`}
                onClick={() => setEditing(editingGroup ? null : { type: "group", id: g.id })}
              >
                Edit
              </button>
            </div>

            {editingGroup && (
              <div className="cg-panel">
                <form action={renameGroupAction} className="cat-form">
                  <input type="hidden" name="id" value={g.id} />
                  <input name="name" defaultValue={group.name} maxLength={40} required aria-label="Group name" />
                  <button className="button">Rename</button>
                </form>
                <div className="cat-form">
                  <button type="button" className="button" disabled={gi === 0 || saving} onClick={() => moveGroupBy(g.id, -1)}>
                    Move up
                  </button>
                  <button type="button" className="button" disabled={gi === layout.length - 1 || saving} onClick={() => moveGroupBy(g.id, 1)}>
                    Move down
                  </button>
                </div>
                <details>
                  <summary className="chip">Remove group</summary>
                  <form action={removeGroupAction} className="cat-form cat-remove">
                    <input type="hidden" name="id" value={g.id} />
                    <input type="hidden" name="old" value={group.name} />
                    {cats.length > 0 &&
                      (sameKind.length ? (
                        <label>
                          Move its {cats.length} {cats.length === 1 ? "category" : "categories"} to
                          <select name="moveTo" defaultValue={sameKind[0].id}>
                            {sameKind.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <p className="muted">This is your only {group.kind} group. Add another {group.kind} group to move its categories to first.</p>
                      ))}
                    <button className="button button--danger" disabled={cats.length > 0 && !sameKind.length}>
                      Remove {group.name}
                    </button>
                  </form>
                </details>
              </div>
            )}

            {isOpen && (
              <ul className="cg-cats">
                {cats.map((c) => {
                  const editingCat = editing?.type === "cat" && editing.id === c.id;
                  return (
                    <li key={c.id} data-cat={c.id} className={`cg-cat${drag?.type === "cat" && drag.id === c.id ? " cg-dragged" : ""}`}>
                      <div className="cg-row">
                        <span className="cg-grip" role="button" aria-label={`Drag ${c.name}`} tabIndex={-1} onPointerDown={startDrag("cat", c.id)}>
                          <Grip />
                        </span>
                        <span className="cg-cat-name">
                          {c.name}
                          {group.kind === "spending" && <span className={`cg-bucket cg-bucket--${c.bucket ?? "none"}`}>{c.bucket ? BUCKET_SHORT[c.bucket] : "?"}</span>}
                        </span>
                        <CategoryLink name={c.name} count={c.count} cents={c.cents} />
                        <button
                          type="button"
                          className="cg-edit"
                          aria-expanded={editingCat}
                          aria-label={`Edit ${c.name}`}
                          onClick={() => setEditing(editingCat ? null : { type: "cat", id: c.id })}
                        >
                          Edit
                        </button>
                      </div>
                      {editingCat && (
                        <div className="cg-panel">
                          <form action={rename} className="cat-form">
                            <input type="hidden" name="id" value={c.id} />
                            <input name="name" defaultValue={c.name} maxLength={40} required aria-label={`Name for ${c.name}`} />
                            <select name="group" defaultValue={g.id} aria-label="Group">
                              {layout.map((o) => {
                                const og = groupById.get(o.id);
                                return og ? (
                                  <option key={o.id} value={o.id}>
                                    {og.name}
                                  </option>
                                ) : null;
                              })}
                            </select>
                            {group.kind === "spending" && (
                              <select name="bucket" defaultValue={c.bucket ?? ""} aria-label="Need, want or savings">
                                <option value="need">Need</option>
                                <option value="want">Want</option>
                                <option value="save">Savings &amp; debt</option>
                                <option value="">Not sorted</option>
                              </select>
                            )}
                            <button className="button">Save</button>
                          </form>
                          <details>
                            <summary className="chip">Remove</summary>
                            <form action={remove} className="cat-form cat-remove">
                              <input type="hidden" name="id" value={c.id} />
                              <input type="hidden" name="old" value={c.name} />
                              <label>
                                Move its transactions to
                                <select name="moveTo" defaultValue="">
                                  <option value="">Nothing (leave them Uncategorized)</option>
                                  {allCats
                                    .filter((o) => o.id !== c.id)
                                    .map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.name}
                                      </option>
                                    ))}
                                </select>
                              </label>
                              <button className="button button--danger">Remove {c.name}</button>
                            </form>
                          </details>
                        </div>
                      )}
                    </li>
                  );
                })}
                {cats.length === 0 && <li className="cg-empty muted">No categories yet. Drag one here, or add one above.</li>}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Grip() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      {[6, 12, 18].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />))}
    </svg>
  );
}

function Amount({ cents }: { cents: number }) {
  return <span className={`amount ${cents < 0 ? "amount--out" : cents > 0 ? "amount--in" : ""}`}>{formatCents(cents)}</span>;
}

/** "12 transactions · -$340.10 ›", opening Activity filtered to the category. */
export function CategoryLink({ name, count, cents }: { name: string | null; count: number; cents: number }) {
  return (
    <Link className="cat-open" href={categoryHref(name)}>
      {count} {count === 1 ? "transaction" : "transactions"}
      {count > 0 && (
        <>
          {" "}
          · <Amount cents={cents} />
        </>
      )}{" "}
      ›
    </Link>
  );
}
