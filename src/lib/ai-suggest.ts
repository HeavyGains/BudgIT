/**
 * The AI's side of naming vendors and picking categories: what is sent,
 * the shape of the answer, and how an answer becomes a question. Plain
 * functions, so they are tested without calling the API. The category
 * list is yours, from Settings, passed in each time.
 */
/** Claude Haiku 5.5: cheap and quick, plenty for sorting vendors. */
export const SUGGEST_MODEL = "claude-haiku-5-5";

/** One vendor BudgIT could not sort, as sent to the AI. */
export type UnknownVendor = {
  vendorKey: string;
  description: string;
  type: string;
  count: number;
  totalCents: number;
  lastDate: string;
};

export const SYSTEM_PROMPT = `You sort bank transactions for a personal budget app in the US.
For each vendor you get the bank's description (often cut off at about 22 characters), the payment type, how many times it appears, the total amount (negative is money out) and the latest date.
For each one, give:
- name: a clean display name. Finish a cut-off word only when you are confident ("Lunada Garden Bist" -> "Lunada Garden Bistro"). Otherwise keep it as given.
- category: the best category from the list, or "Unsure" when the description does not say what was bought (for example a bank, a check, or a generic debit).
- alternatives: up to 2 other categories from the list that could also fit, most likely first. Never repeat the category.
- confidence: 0 to 1, how sure you are of the category.
- note: at most 10 words on what it seems to be, like "Restaurant in Avila Beach".
Return every vendor, using its id.`;

export function userPrompt(vendors: UnknownVendor[], categories: readonly string[]): string {
  const lines = vendors.map((v, i) =>
    JSON.stringify({
      id: i,
      description: v.description,
      type: v.type,
      count: v.count,
      total: (v.totalCents / 100).toFixed(2),
      latest: v.lastDate,
    }),
  );
  return `Categories: ${categories.join(", ")}\n\nVendors:\n${lines.join("\n")}`;
}

/** The answer shape, enforced by structured outputs. */
export function answerSchema(categories: readonly string[]) {
  return {
    type: "object",
    properties: {
      vendors: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "integer" },
            name: { type: "string" },
            category: { type: "string", enum: [...categories, "Unsure"] },
            alternatives: { type: "array", items: { type: "string", enum: [...categories] } },
            confidence: { type: "number" },
            note: { type: "string" },
          },
          required: ["id", "name", "category", "alternatives", "confidence", "note"],
          additionalProperties: false,
        },
      },
    },
    required: ["vendors"],
    additionalProperties: false,
  } as const;
}

export type Suggestion = {
  vendorKey: string;
  suggestedName: string;
  suggestion: string | null;
  choices: string[];
  confidence: number;
  note: string;
};

/**
 * Turns the AI's answer into one suggestion per vendor sent. Anything off
 * (an unknown id, a made-up category) is dropped rather than trusted.
 */
export function readAnswer(answer: unknown, vendors: UnknownVendor[], categories: readonly string[]): Suggestion[] {
  const items = (answer as { vendors?: unknown })?.vendors;
  if (!Array.isArray(items)) return [];
  const seen = new Set<number>();
  const out: Suggestion[] = [];
  for (const item of items as Record<string, unknown>[]) {
    const id = item?.id;
    if (typeof id !== "number" || !vendors[id] || seen.has(id)) continue;
    seen.add(id);
    const v = vendors[id];
    const category = typeof item.category === "string" && categories.includes(item.category) ? item.category : null;
    const alternatives = Array.isArray(item.alternatives) ? item.alternatives : [];
    const choices = [...new Set(alternatives.filter((c): c is string => typeof c === "string" && categories.includes(c)))]
      .filter((c) => c !== category)
      .slice(0, 2);
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 60) : "";
    const confidence = typeof item.confidence === "number" ? Math.min(1, Math.max(0, item.confidence)) : 0;
    out.push({
      vendorKey: v.vendorKey,
      suggestedName: name || v.vendorKey,
      suggestion: category,
      choices,
      confidence: category ? confidence : 0,
      note: typeof item.note === "string" ? item.note.trim().slice(0, 80) : "",
    });
  }
  return out;
}

/** Sure enough to accept in one tap from "Accept all". */
export const CONFIDENT = 0.85;
