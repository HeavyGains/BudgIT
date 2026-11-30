import type { Metadata } from "next";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Budget" };

export default function BudgetPage() {
  return (
    <Screen title="Budget" intro="Spending by category against what you meant to spend.">
      <EmptyState
        title="No budget yet"
        body="Categories come with your imports. Budget versus actual and monthly insights follow."
        pr="PR 17"
      />
    </Screen>
  );
}
