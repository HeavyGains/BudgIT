import type { Metadata } from "next";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Plan" };

export default function PlanPage() {
  return (
    <Screen title="Plan" intro="Expected expenses and income that are not in your history yet.">
      <EmptyState
        title="Nothing planned yet"
        body="Add a future expense, like a car repair, and the forecast dips on that date."
        pr="PR 11"
      />
    </Screen>
  );
}
