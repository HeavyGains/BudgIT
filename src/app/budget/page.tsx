import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, Screen } from "@/components/Screen";

export const metadata: Metadata = { title: "Budget" };

export default function BudgetPage() {
  return (
    <Screen title="Budget" intro="Spending by category against what you meant to spend.">
      <section className="card setting">
        <div>
          <h2>Categories</h2>
          <p className="muted">See what landed in each category, fix wrong ones, and add, rename or remove categories.</p>
        </div>
        <Link className="button" href="/settings/categories">Open categories</Link>
      </section>
      <EmptyState
        title="No budget yet"
        body="Categories come with your imports. Budget versus actual and monthly insights follow."
        pr="PR 17"
      />
    </Screen>
  );
}
