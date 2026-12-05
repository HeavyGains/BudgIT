"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatCents } from "@/lib/money";
import { commitStatements, previewStatements, type StatementPreview } from "./statement-actions";

function day(iso: string | null) {
  return iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}

/** Card statement PDFs: SoFi's CSV only reaches back 90 days, its statements go back years. */
export function StatementForm({ cards }: { cards: { id: number; name: string }[] }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(cards[0].id);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<StatementPreview[] | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const form = (list: File[]) => {
    const f = new FormData();
    for (const file of list) f.append("files", file);
    return f;
  };

  function check(id: number, list: File[]) {
    setError("");
    setDone("");
    if (!list.length) return setPreviews(null);
    start(async () => {
      const result = await previewStatements(id, form(list));
      if ("error" in result) {
        setError(result.error);
        setPreviews(null);
      } else setPreviews(result);
    });
  }

  function save() {
    start(async () => {
      const result = await commitStatements(accountId, form(files));
      if ("error" in result) return setError(result.error);
      setDone(
        `Added ${result.added} transaction${result.added === 1 ? "" : "s"}${result.skipped ? `; ${result.skipped} statement${result.skipped > 1 ? "s" : ""} skipped` : ""}.`,
      );
      setFiles([]);
      setPreviews(null);
      if (input.current) input.current.value = "";
      router.refresh();
    });
  }

  const fresh = previews?.reduce((t, p) => t + (p.errors.length ? 0 : p.fresh), 0) ?? 0;
  const usable = previews?.filter((p) => !p.errors.length && !(p.sameFile && p.fresh === 0)).length ?? 0;
  return (
    <section className="card import">
      <h2>Card statements (PDF)</h2>
      <p className="muted">
        For card history older than the CSV&apos;s 90 days. Pick one or more SoFi card statements. Rows you already imported from a CSV are skipped,
        and each statement&apos;s closing balance and due date are saved.
      </p>
      <div className="form form--inline">
        {cards.length > 1 && (
          <label>
            Card
            <select
              value={accountId}
              onChange={(e) => {
                setAccountId(Number(e.target.value));
                check(Number(e.target.value), files);
              }}
            >
              {cards.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Statement PDFs
          <input
            ref={input}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            onChange={(e) => {
              const list = [...(e.currentTarget.files ?? [])];
              setFiles(list);
              check(accountId, list);
            }}
          />
        </label>
      </div>

      {busy && <p className="muted">Reading the statements…</p>}
      {error && <p className="notice-text" role="alert">{error}</p>}
      {done && <p className="ok">{done}</p>}

      {previews && (
        <div className="preview">
          <ul className="tx-list statement-list">
            {previews.map((p) => (
              <li key={p.name}>
                <span className="tx-desc">
                  {p.closingDate ? `Closed ${day(p.closingDate)}` : p.name}
                  {p.errors.map((e) => (
                    <span key={e} className="notice-text statement-note">
                      {e}
                    </span>
                  ))}
                  {p.sameFile && <span className="warn statement-note">You imported this exact file before.</span>}
                  {!p.errors.length && (
                    <span className="muted statement-note">
                      {p.fresh} new of {p.total} rows{p.dueDate ? ` · due ${day(p.dueDate)}` : ""}
                      {p.minimumCents !== null ? ` · minimum ${formatCents(p.minimumCents)}` : ""}
                    </span>
                  )}
                </span>
                {p.closingDate && (
                  <span className="amount" title="Owed at closing">
                    {formatCents(p.newBalanceCents)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <button className="button button--primary" disabled={busy || usable === 0} onClick={save}>
            {usable === 0
              ? "Nothing to import"
              : fresh === 0
                ? `Save ${usable > 1 ? "balances" : "balance"} only`
                : `Import ${fresh} transaction${fresh > 1 ? "s" : ""}`}
          </button>
        </div>
      )}
    </section>
  );
}
