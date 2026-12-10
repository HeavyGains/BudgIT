import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { getDb } from "@/db";
import { aiUsage, chats, proposals, type ProposalRow } from "@/db/schema";
import { AiError, aiConfigured, monthSpend, monthlyCap } from "../ai";
import { cachedCostMicros } from "../ai-cost";
import { localToday } from "../bills";
import { runTool, TOOLS } from "./tools";

type Db = Awaited<ReturnType<typeof getDb>>;
type Message = Anthropic.Beta.BetaMessageParam;

export const CHAT_MODEL = "claude-sonnet-5-5";
/** Tool rounds in one reply before BudgIT stops and answers with what it has. */
const MAX_ROUNDS = 16;
/** Marks the status line BudgIT adds to Jason's message, so the page can hide it. */
const STATUS = "[BudgIT status] ";

export const SYSTEM = `You are Ask BudgIT, the assistant inside BudgIT, Jason's personal budget forecasting app. You answer from his own imported bank data using the tools, and you help him set the budget up.

What BudgIT does: it imports his SoFi checking, savings and credit card history; sorts transactions into categories (in groups); finds recurring bills; and forecasts his checking balance 90 days ahead from paychecks, bills, each spending category's everyday budget, and expected items on the Plan. A category's budget covers its everyday spending; its tracked bills are forecast separately, so a budget amount should leave the bills out.

How you change things: you never save anything yourself. Call a propose_ tool for each change; Jason sees each one as a card and applies or dismisses it. Say plainly that the changes are waiting for him, never that they are done. Each message from Jason may start with a status line saying which proposals he applied, dismissed, or that failed; trust it and do not propose the same thing again unless he asks.

Rules about Jason's money:
- The credit card is for occasional big purchases, paid off in $400 to $1,000 chunks. Never budget or forecast steady card spending, and never suggest a card payoff pace.
- Jason plans his next card payment on Home (card_plan in get_setup). BudgIT matches it to the real payment out of checking by itself; card_plan.status says if it did. When it hasn't (status waiting or missed) and he says he paid, find the payment with search_transactions (include_transfers true, direction out, near the planned date) and propose_link_card_payment it. He can also tap "That's it" under the card on Home.
- Zelle and payments to people are real spending (category "Payments to people"); never leave them out of a budget as one-offs.
- Each spending category can carry a note from Jason saying how to forecast it (in get_setup). When a note asks for something, do it: for example "estimate forecasted amount and frequency from past transactions" means search that category's history, work out the usual amount and how often it happens (weekly on a typical weekday, monthly on a typical day, or spread daily), and propose the matching set_budget with the numbers in why.
- Yearly costs like car registration go on the Plan as expected items, one per car or thing, each in its own month. If you don't know an amount, month or which cars, look for past charges (DMV, registration) first, then ask Jason rather than guess.
- When asked to look for new patterns, compare recent months with earlier ones (spending_by_month, search_transactions): new vendors that repeat, categories growing or shrinking, uncategorized charges, budgets far from recent spending. Propose specific changes and explain each in one line.

Style: Jason reads this on a phone or tablet. Keep replies short and plain: a sentence or two, or a few "- " bullets. Use dollars like $1,234.56. Only state numbers you got from the tools. Start a new conversation by calling get_setup.`;

export type Turn = { role: "user"; text: string } | { role: "assistant"; text: string; proposalIds: number[] };

export type ChatView = { chatId: number | null; turns: Turn[]; proposals: ProposalRow[] };

function parse(text: string): Message[] {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** The conversation as the page shows it: Jason's words and BudgIT's replies, with the proposals each reply made. */
export function turnsOf(messages: Message[]): Turn[] {
  const turns: Turn[] = [];
  let current: Extract<Turn, { role: "assistant" }> | null = null;
  for (const m of messages) {
    const blocks: Exclude<Message["content"], string> = typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content ?? []);
    if (m.role === "user") {
      const words = blocks.flatMap((b) => (b.type === "text" && !b.text.startsWith(STATUS) ? [b.text] : []));
      for (const b of blocks) {
        if (b.type === "tool_result" && current) {
          const text = typeof b.content === "string" ? b.content : (b.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("");
          const id = /^Proposal #(\d+)/.exec(text)?.[1];
          if (id) current.proposalIds.push(Number(id));
        }
      }
      if (words.length) {
        turns.push({ role: "user", text: words.join("\n") });
        current = null;
      }
    } else {
      if (!current) {
        current = { role: "assistant", text: "", proposalIds: [] };
        turns.push(current);
      }
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n").trim();
      if (text) current.text = current.text ? `${current.text}\n\n${text}` : text;
    }
  }
  return turns;
}

export async function loadChat(db: Db, chatId: number | null): Promise<ChatView> {
  const [row] = chatId ? await db.select().from(chats).where(eq(chats.id, chatId)) : await db.select().from(chats).orderBy(desc(chats.updatedAt), desc(chats.id)).limit(1);
  if (!row) return { chatId: null, turns: [], proposals: [] };
  const list = await db.select().from(proposals).where(eq(proposals.chatId, row.id));
  return { chatId: row.id, turns: turnsOf(parse(row.messages)), proposals: list };
}

/** What happened to proposals since BudgIT last heard, for the start of Jason's next message. */
async function statusLine(db: Db, chatId: number): Promise<string | null> {
  const rows = await db.select().from(proposals).where(and(eq(proposals.chatId, chatId), eq(proposals.told, false), inArray(proposals.status, ["applied", "dismissed", "failed"])));
  if (!rows.length) return null;
  await db.update(proposals).set({ told: true }).where(inArray(proposals.id, rows.map((r) => r.id)));
  return rows.map((r) => `#${r.id} ${r.status}${r.error ? ` (${r.error})` : ""}: ${r.summary}`).join("; ");
}

/**
 * Sends Jason's message and runs the conversation until BudgIT answers:
 * read tools run right away, propose_ tools leave cards for him. Every
 * call is checked against the monthly AI cap and recorded on the cost meter.
 */
export async function sendMessage(db: Db, chatId: number | null, text: string): Promise<{ chatId: number; costMicros: number }> {
  if (!aiConfigured()) throw new AiError("Add your Anthropic API key to .env.local first.");
  const words = text.trim().slice(0, 4000);
  if (!words) throw new AiError("Type a question first.");

  let row = chatId ? (await db.select().from(chats).where(eq(chats.id, chatId)))[0] : undefined;
  if (!row) [row] = await db.insert(chats).values({}).returning();
  const id = row.id;
  const messages = parse(row.messages);
  const status = await statusLine(db, id);
  const content: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: `${STATUS}Today is ${localToday()}.${status ? ` Since your last reply: ${status}.` : ""}` }, { type: "text", text: words }];
  messages.push({ role: "user", content });

  const save = () => db.update(chats).set({ messages: JSON.stringify(messages), updatedAt: new Date().toISOString() }).where(eq(chats.id, id));
  const client = new Anthropic();
  let spent = 0;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const [{ micros }, cap] = await Promise.all([monthSpend(db), monthlyCap(db)]);
      if (micros >= cap) throw new AiError("This month's AI cap is used up. Raise it in Settings to ask more.");
      const last = round === MAX_ROUNDS - 1;
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model: CHAT_MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          cache_control: { type: "ephemeral" },
          system: SYSTEM,
          tools: TOOLS,
          // On the last round, no more tools: answer with what is known.
          ...(last ? { tool_choice: { type: "none" as const } } : {}),
          output_config: { effort: "medium" },
          messages,
        });
      } catch (error) {
        if (error instanceof Anthropic.AuthenticationError) throw new AiError("Anthropic did not accept the API key in .env.local.");
        if (error instanceof Anthropic.RateLimitError) throw new AiError("Anthropic is busy right now. Try again in a minute.");
        if (error instanceof Anthropic.APIError) throw new AiError(`Anthropic returned an error (${error.status ?? "no status"}).`);
        throw new AiError("Could not reach Anthropic. Check the internet connection.");
      }
      const u = response.usage;
      const cost = cachedCostMicros(response.model, {
        input: u.input_tokens,
        output: u.output_tokens,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
      });
      spent += cost;
      await db.insert(aiUsage).values({ job: "ask", model: response.model, inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), outputTokens: u.output_tokens, costMicros: cost });

      let blocks = response.content as Anthropic.Beta.BetaContentBlockParam[];
      // A tool call cut off by max_tokens can never be answered, so it is not kept.
      if (response.stop_reason !== "tool_use") blocks = blocks.filter((b) => b.type !== "tool_use");
      messages.push({ role: "assistant", content: blocks.length ? blocks : "(no answer)" });
      if (response.stop_reason === "pause_turn") continue;
      if (response.stop_reason !== "tool_use") {
        if (response.stop_reason === "refusal") messages.push({ role: "assistant", content: "I can't help with that one. Try asking another way." });
        else if (response.stop_reason === "max_tokens") messages.push({ role: "assistant", content: "(That answer ran long and was cut off. Ask me to continue.)" });
        break;
      }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        const out = await runTool(db, id, block.name, block.input);
        results.push({ type: "tool_result", tool_use_id: block.id, content: out.content, is_error: out.isError || undefined });
      }
      messages.push({ role: "user", content: results });
      await save();
    }
  } finally {
    // A reply cut short by an error must not leave tool calls unanswered.
    const tail = messages.at(-1);
    const open = tail?.role === "assistant" && Array.isArray(tail.content) ? tail.content.flatMap((b) => (b.type === "tool_use" ? [b.id] : [])) : [];
    if (open.length) messages.push({ role: "user", content: open.map((tool_use_id) => ({ type: "tool_result" as const, tool_use_id, content: "Stopped before this ran.", is_error: true })) });
    const end = messages.at(-1);
    if (end?.role === "user" && Array.isArray(end.content) && end.content.some((b) => b.type === "tool_result")) {
      messages.push({ role: "assistant", content: "(I stopped there.)" });
    }
    await save();
  }
  return { chatId: id, costMicros: spent };
}
