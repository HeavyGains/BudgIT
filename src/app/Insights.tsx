import Link from "next/link";
import type { Insight } from "@/lib/insights";
import { dismissInsightAction } from "./actions";

/** How many show before "more". */
const SHOWN = 4;

function Row({ item }: { item: Insight }) {
  return (
    <li className={`insight insight--${item.tone}`}>
      <Link href={item.href} className="insight-body">
        <strong>{item.title}</strong>
        <span className="muted">{item.detail}</span>
      </Link>
      <form action={dismissInsightAction}>
        <input type="hidden" name="key" value={item.key} />
        <button className="insight-x" aria-label={`Dismiss: ${item.title}`} title="Dismiss">
          ×
        </button>
      </form>
    </li>
  );
}

/** What changed lately: bills, category pace, paychecks. Rule-based, no AI. */
export function Insights({ items }: { items: Insight[] }) {
  if (!items.length) return null;
  const rest = items.slice(SHOWN);
  return (
    <section className="card insights" aria-labelledby="insights-title">
      <h2 id="insights-title">What changed</h2>
      <ul className="insight-list">
        {items.slice(0, SHOWN).map((i) => (
          <Row key={i.key} item={i} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="insight-more">
          <summary>{rest.length} more</summary>
          <ul className="insight-list">
            {rest.map((i) => (
              <Row key={i.key} item={i} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
