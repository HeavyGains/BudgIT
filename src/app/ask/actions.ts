"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { AiError, monthSpend } from "@/lib/ai";
import { formatMicros } from "@/lib/ai-cost";
import { applyProposal, dismissProposal } from "@/lib/ask/apply";
import { loadChat, sendMessage, type ChatView } from "@/lib/ask/chat";

export type AskResult = { view: ChatView; error: string | null; costMicros?: number; spent?: string };

/** Every screen a proposal can change. */
function refresh() {
  for (const path of ["/", "/budget", "/plan", "/bills", "/activity", "/settings/categories"]) revalidatePath(path);
}

/** Sends a message and waits for BudgIT's reply, tool calls and all. */
export async function ask(chatId: number | null, text: string): Promise<AskResult> {
  const db = await getDb();
  try {
    const { chatId: id, costMicros } = await sendMessage(db, chatId, text);
    return { view: await loadChat(db, id), error: null, costMicros, spent: formatMicros((await monthSpend(db)).micros) };
  } catch (error) {
    if (!(error instanceof AiError)) console.error("Ask BudgIT failed", error);
    const view = chatId ? await loadChat(db, chatId) : { chatId: null, turns: [], proposals: [] };
    return { view, error: error instanceof AiError ? error.message : "Something went wrong. Try again." };
  }
}

/** Apply or dismiss proposals from one chat. Returns the chat as it now stands. */
export async function decide(chatId: number, ids: number[], pick: "apply" | "dismiss"): Promise<AskResult> {
  const db = await getDb();
  const problems: string[] = [];
  for (const id of ids.filter((n) => Number.isInteger(n) && n > 0).slice(0, 50)) {
    if (pick === "dismiss") await dismissProposal(db, id);
    else {
      const problem = await applyProposal(db, id);
      if (problem) problems.push(problem);
    }
  }
  if (pick === "apply") refresh();
  return { view: await loadChat(db, chatId), error: problems.length ? problems.join(" ") : null };
}
