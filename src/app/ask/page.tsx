import type { Metadata } from "next";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { aiConfigured, monthlyCap, monthSpend } from "@/lib/ai";
import { formatMicros } from "@/lib/ai-cost";
import { loadChat } from "@/lib/ask/chat";
import { AskChat } from "./AskChat";

export const metadata: Metadata = { title: "Ask" };
export const dynamic = "force-dynamic";

export default async function AskPage() {
  const db = await getDb();
  const [view, spend, cap] = await Promise.all([loadChat(db, null), monthSpend(db), monthlyCap(db)]);
  return (
    <Screen title="Ask BudgIT" intro="Ask about your money, or ask BudgIT to set things up. Every change waits for you to apply it.">
      {aiConfigured() ? (
        <AskChat initial={view} spent={formatMicros(spend.micros)} cap={formatMicros(cap)} />
      ) : (
        <section className="card empty">
          <h2>Add your API key first</h2>
          <p>Ask BudgIT needs ANTHROPIC_API_KEY in .env.local.</p>
        </section>
      )}
    </Screen>
  );
}
