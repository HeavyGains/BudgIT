import type { Metadata } from "next";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { aiConfigured, monthlyCap, monthSpend } from "@/lib/ai";
import { formatMicros } from "@/lib/ai-cost";
import { loadChat } from "@/lib/ask/chat";
import { AskChat } from "./AskChat";

export const metadata: Metadata = { title: "Ask" };
export const dynamic = "force-dynamic";

export default async function AskPage({ searchParams }: { searchParams: Promise<{ apply?: string }> }) {
  const { apply } = await searchParams;
  const category = apply === "__transfers" ? "Cash and transfers out" : apply?.slice(0, 80);
  const autoSend = category ? `Read my note on the ${category} category and do what it asks: look at its past transactions and propose the budget amount and timing that match.` : undefined;
  const db = await getDb();
  const [view, spend, cap] = await Promise.all([loadChat(db, null), monthSpend(db), monthlyCap(db)]);
  return (
    <Screen title="Ask BudgIT" intro="Ask about your money, or ask BudgIT to set things up. Every change waits for you to apply it.">
      {aiConfigured() ? (
        <AskChat key={autoSend ?? "chat"} autoSend={autoSend} initial={view} spent={formatMicros(spend.micros)} cap={formatMicros(cap)} />
      ) : (
        <section className="card empty">
          <h2>Add your API key first</h2>
          <p>Ask BudgIT needs ANTHROPIC_API_KEY in .env.local.</p>
        </section>
      )}
    </Screen>
  );
}
