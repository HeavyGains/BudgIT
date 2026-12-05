import type { BillQuestion } from "@/lib/bills-db";
import { answerBill } from "./actions";

/** Charges that don't fit their bill, each with the three answers. Shown on Bills and in Questions. */
export function BillQuestions({ items }: { items: BillQuestion[] }) {
  if (!items.length) return null;
  return (
    <section className="card bill-questions">
      <h2>
        {items.length === 1 ? "A charge doesn't fit its bill" : `${items.length} charges don't fit their bills`}
      </h2>
      <ul className="question-list">
        {items.map((q) => (
          <li key={q.id} className="question">
            <p>
              <strong>{q.vendor}</strong>: {q.reason}
            </p>
            <form action={answerBill} className="bill-actions">
              <input type="hidden" name="id" value={q.id} />
              <button className="button button--primary" name="pick" value="new">
                It&apos;s the new price
              </button>
              <button className="button" name="pick" value="once">
                Just this once
              </button>
              <button className="button button--quiet" name="pick" value="skip">
                Skip
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
