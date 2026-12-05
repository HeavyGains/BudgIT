import type { Metadata } from "next";
import Link from "next/link";
import { Screen } from "@/components/Screen";
import { getDb } from "@/db";
import { aiConfigured, monthlyCap, monthSpend } from "@/lib/ai";
import { formatMicros } from "@/lib/ai-cost";
import { CONFIDENT } from "@/lib/ai-suggest";
import { formatCents } from "@/lib/money";
import { openQuestions, settledCount, unknownVendors, type OpenQuestion } from "@/lib/questions-db";
import type { CategoryLists } from "@/lib/categories";
import { categoryLists } from "@/lib/categories-db";
import { refreshVendors } from "@/lib/vendors-db";
import { billQuestions } from "@/lib/bills-db";
import { BillQuestions } from "../bills/BillQuestions";
import { acceptAll, answer, askVendors } from "./actions";

export const metadata: Metadata = { title: "Questions" };
export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const note = typeof params.note === "string" ? params.note.slice(0, 200) : null;
  const db = await getDb();
  await refreshVendors(db);
  const [bills, open, unknown, settled, spend, cap, cats] = await Promise.all([
    billQuestions(db),
    openQuestions(db),
    unknownVendors(db),
    settledCount(db),
    monthSpend(db),
    monthlyCap(db),
    categoryLists(db),
  ]);
  const ready = aiConfigured();
  const sure = open.filter((q) => q.suggestion && (q.confidence ?? 0) >= CONFIDENT).length;

  return (
    <Screen title="Questions" intro="When BudgIT is unsure about something, it asks here. Each answer becomes a rule.">
      {note && (
        <p className="card" role="status">
          {note}
        </p>
      )}

      {!ready && (
        <section className="card notice-card">
          <h2>Add your Anthropic API key</h2>
          <p className="muted">
            Make a file named <code>.env.local</code> in the BudgIT folder with one line,{" "}
            <code>ANTHROPIC_API_KEY=</code> followed by your key, then restart <code>npm run dev</code>. The key stays
            on this PC.
          </p>
        </section>
      )}

      <BillQuestions items={bills} />

      {unknown.length > 0 && (
        <section className="card setting">
          <div>
            <h2>
              {unknown.length} {unknown.length === 1 ? "vendor has" : "vendors have"} no category
            </h2>
            <p className="muted">
              BudgIT sends Claude each one&apos;s bank description, payment type, count and total, never account
              numbers, and suggests a name and category for you to confirm.
            </p>
          </div>
          <form action={askVendors}>
            <button className="button button--primary" disabled={!ready}>
              Ask BudgIT
            </button>
          </form>
        </section>
      )}

      {sure > 1 && (
        <form action={acceptAll} className="card setting">
          <p className="muted">
            BudgIT is sure about {sure} of these. Accept them all with the suggested names and categories?
          </p>
          <button className="button">Accept {sure} sure answers</button>
        </form>
      )}

      {open.length > 0 ? (
        <ul className="question-list">
          {open.map((q) => (
            <QuestionCard key={q.id} q={q} cats={cats} />
          ))}
        </ul>
      ) : (
        unknown.length === 0 &&
        bills.length === 0 && (
          <section className="card empty">
            <h2>All caught up</h2>
            <p>No questions right now. New ones show up after an import brings in vendors BudgIT doesn&apos;t know.</p>
          </section>
        )
      )}

      <p className="muted">
        AI this month: <span className="amount">{formatMicros(spend.micros)}</span> of{" "}
        <span className="amount">{formatMicros(cap)}</span> cap, {spend.calls} {spend.calls === 1 ? "call" : "calls"}.
        {settled > 0 && ` ${settled} answered or skipped so far.`} <Link href="/settings">Change the cap</Link>
      </p>
    </Screen>
  );
}

function QuestionCard({ q, cats }: { q: OpenQuestion; cats: CategoryLists }) {
  const renamed = q.suggestedName && q.suggestedName !== q.subject;
  return (
    <li className="card question">
      <h2>{q.suggestion ? `${q.suggestedName}: ${q.suggestion}?` : `What is ${q.suggestedName}?`}</h2>
      <p className="muted">
        {q.note && `${q.note}. `}Bank shows {q.description}, {q.count} {q.count === 1 ? "time" : "times"},{" "}
        <span className="amount">{formatCents(Math.abs(q.totalCents))}</span> {q.totalCents < 0 ? "spent" : "received"}
      </p>
      <form action={answer} className="question-form">
        <input type="hidden" name="id" value={q.id} />
        <label className="question-name">
          Name
          <input name="name" defaultValue={q.suggestedName ?? q.subject} maxLength={60} />
          {renamed && <small>Bank&apos;s version: {q.subject}</small>}
        </label>
        <div className="question-choices">
          {q.suggestion && (
            <button className="button button--primary" name="pick" value={q.suggestion}>
              {q.suggestion}
            </button>
          )}
          {q.choiceList.map((c) => (
            <button key={c} className="button" name="pick" value={c}>
              {c}
            </button>
          ))}
          <button className="button button--quiet" name="pick" value="skip">
            Skip
          </button>
        </div>
        <div className="question-other">
          <select name="other" defaultValue="" aria-label="Another category">
            <option value="" disabled>
              Something else…
            </option>
            <optgroup label="Spending">
              {cats.spending.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </optgroup>
            <optgroup label="Income">
              {cats.income.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </optgroup>
          </select>
          <button className="button" name="pick" value="other">
            Save
          </button>
        </div>
      </form>
    </li>
  );
}
