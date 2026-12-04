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
