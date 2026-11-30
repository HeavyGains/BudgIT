import type { Metadata } from "next";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Screen title="Activity" intro="Every transaction across your accounts.">
      <EmptyState
        title="No transactions yet"
        body="Import your SoFi checking CSV and your transactions show up here, with search and filters."
        pr="PR 3 and PR 4"
      />
    </Screen>
  );
}
