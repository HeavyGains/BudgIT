import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { ImportForm } from "./ImportForm";
import { StatementForm } from "./StatementForm";

export const metadata: Metadata = { title: "Import" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const db = await getDb();
  const targets = await db
    .select({ id: accounts.id, name: accounts.name, kind: accounts.kind })
    .from(accounts)
    .where(and(eq(accounts.archived, false), inArray(accounts.kind, ["checking", "savings", "credit_card"])))
    .orderBy(asc(accounts.id));

  return (
    <Screen
      title="Import"
      intro="Pick a CSV from SoFi checking, savings or your card, or from another bank. You see a preview first, and only transactions BudgIT has not seen are added."
    >
      {targets.length === 0 ? (
        <section className="card empty">
          <h2>Add a checking account first</h2>
          <p>
            Imports go into a checking, savings or card account. <Link href="/accounts">Add one on Accounts</Link>.
          </p>
        </section>
      ) : (
        <>
          <ImportForm accounts={targets} />
          {targets.some((a) => a.kind === "credit_card") && <StatementForm cards={targets.filter((a) => a.kind === "credit_card")} />}
        </>
      )}
    </Screen>
  );
}
