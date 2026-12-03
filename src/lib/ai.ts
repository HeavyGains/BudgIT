import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { aiUsage, settings } from "@/db/schema";
import { costMicros } from "./ai-cost";

type Db = Awaited<ReturnType<typeof getDb>>;

/** The cap until you set your own in Settings: $1.00 a month. */
export const DEFAULT_CAP_MICROS = 1_000_000;

/** True once ANTHROPIC_API_KEY is in .env.local. */
export function aiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function monthlyCap(db: Db): Promise<number> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "ai_cap_micros"));
  const n = Number(row?.value);
  return row && Number.isFinite(n) && n >= 0 ? n : DEFAULT_CAP_MICROS;
}

export async function setMonthlyCap(db: Db, micros: number) {
  await db
    .insert(settings)
    .values({ key: "ai_cap_micros", value: String(micros) })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(micros) } });
}

/** Spent this calendar month (UTC), in millionths of a dollar, and how many calls. */
export async function monthSpend(db: Db): Promise<{ micros: number; calls: number }> {
  const [row] = await db
    .select({ micros: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)`, calls: sql<number>`count(*)` })
    .from(aiUsage)
    .where(sql`${aiUsage.createdAt} >= strftime('%Y-%m-01', 'now')`);
  return { micros: Number(row?.micros ?? 0), calls: Number(row?.calls ?? 0) };
}

export class AiError extends Error {}

/**
 * One structured-output call to Claude. Checks the monthly cap first and
 * records the tokens and cost of every call that ran, even one whose
 * answer could not be used.
 */
export async function askJson(
  db: Db,
  job: string,
  req: { model: string; system: string; prompt: string; schema: Record<string, unknown> },
): Promise<unknown> {
  if (!aiConfigured()) throw new AiError("Add your Anthropic API key to .env.local first.");
  const [{ micros }, cap] = await Promise.all([monthSpend(db), monthlyCap(db)]);
  if (micros >= cap) throw new AiError("This month's AI cap is used up. Raise it in Settings to ask more.");

  const client = new Anthropic();
  let response: Anthropic.Message;
  try {
    response = await client.messages.create({
      model: req.model,
      max_tokens: 16000,
      system: req.system,
      output_config: { effort: "low", format: { type: "json_schema", schema: req.schema } },
      messages: [{ role: "user", content: req.prompt }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new AiError("Anthropic did not accept the API key in .env.local.");
    if (error instanceof Anthropic.RateLimitError) throw new AiError("Anthropic is busy right now. Try again in a minute.");
    if (error instanceof Anthropic.APIError) throw new AiError(`Anthropic returned an error (${error.status ?? "no status"}).`);
    throw new AiError("Could not reach Anthropic. Check the internet connection.");
  }

  const { input_tokens, output_tokens } = response.usage;
  await db.insert(aiUsage).values({
    job,
    model: req.model,
    inputTokens: input_tokens,
    outputTokens: output_tokens,
    costMicros: costMicros(req.model, input_tokens, output_tokens),
  });

  if (response.stop_reason !== "end_turn") throw new AiError(`The answer stopped early (${response.stop_reason}).`);
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("The answer could not be read.");
  }
}
