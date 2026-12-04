/**
 * Plain helpers for editing the category list, kept apart from the
 * database so they are easy to test.
 */

export type CategoryKind = "spending" | "income";

/** Your categories by kind, in the order they are shown. */
export type CategoryLists = { spending: string[]; income: string[]; all: string[] };

/** A typed category name, tidied: trimmed, single spaces, at most 40 characters. Null when empty. */
export function cleanCategoryName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return name || null;
}

/**
 * A question's other choices (a JSON array) after a category is renamed
 * or removed: from becomes to, or drops out when to is null. Duplicates
 * and the question's own suggestion are left out.
 */
export function swapChoice(json: string, from: string, to: string | null, suggestion: string | null): string {
  let list: unknown = [];
  try {
    list = JSON.parse(json);
  } catch {}
  if (!Array.isArray(list)) return "[]";
  const out = list
    .filter((c): c is string => typeof c === "string")
    .map((c) => (c === from ? to : c))
    .filter((c): c is string => c !== null && c !== suggestion);
  return JSON.stringify([...new Set(out)]);
}

/** The order of groups, and of the categories inside each, as ids. */
export type CategoryLayout = { id: number; categoryIds: number[] }[];

/**
 * A problem with a saved layout, or null when it lists every group and
 * every category exactly once and nothing else.
 */
export function layoutProblem(layout: CategoryLayout, groupIds: number[], categoryIds: number[]): string | null {
  const seenGroups = new Set<number>();
  const seenCats = new Set<number>();
  const groups = new Set(groupIds);
  const cats = new Set(categoryIds);
  for (const g of layout) {
    if (!groups.has(g.id) || seenGroups.has(g.id)) return "The groups changed. Reload and try again.";
    seenGroups.add(g.id);
    for (const c of g.categoryIds) {
      if (!cats.has(c) || seenCats.has(c)) return "The categories changed. Reload and try again.";
      seenCats.add(c);
    }
  }
  if (seenGroups.size !== groups.size || seenCats.size !== cats.size) return "The categories changed. Reload and try again.";
  return null;
}

/** The layout with a category taken out and put in a group at index (clamped). */
export function moveCategory(layout: CategoryLayout, catId: number, toGroupId: number, index: number): CategoryLayout {
  if (!layout.some((g) => g.id === toGroupId)) return layout;
  const without = layout.map((g) => ({ id: g.id, categoryIds: g.categoryIds.filter((c) => c !== catId) }));
  return without.map((g) => {
    if (g.id !== toGroupId) return g;
    const ids = [...g.categoryIds];
    ids.splice(Math.max(0, Math.min(index, ids.length)), 0, catId);
    return { id: g.id, categoryIds: ids };
  });
}

/** The layout with a group moved to index (clamped). */
export function moveGroup(layout: CategoryLayout, groupId: number, index: number): CategoryLayout {
  const g = layout.find((x) => x.id === groupId);
  if (!g) return layout;
  const rest = layout.filter((x) => x.id !== groupId);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, g);
  return rest;
}

/** True when two layouts are the same order. */
export function sameLayout(a: CategoryLayout, b: CategoryLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
