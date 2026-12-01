import type { Metadata } from "next";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Bills" };

export default function BillsPage() {
  return (
    <Screen title="Bills" intro="What repeats, how much, and when it is due next.">
      <EmptyState
        title="No bills found yet"
        body="BudgIT will spot your repeating bills and subscriptions from your imported history."
        pr="PR 9"
      />
    </Screen>
  );
}
