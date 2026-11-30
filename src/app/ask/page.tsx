import type { Metadata } from "next";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Ask" };

export default function AskPage() {
  return (
    <Screen title="Ask BudgIT" intro="Questions about your money, answered from your own data.">
      <EmptyState
        title="Chat is not on yet"
        body="Ask things like “How much did I spend on food in October?” and get answers that link to the transactions behind them."
        pr="PR 14"
      />
    </Screen>
  );
}
