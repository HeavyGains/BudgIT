"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChatView } from "@/lib/ask/chat";
import { ask, decide } from "./actions";

const STARTERS = [
  "Look for new patterns in my spending and suggest changes",
  "Read my category notes and set those budgets",
  "Add DMV registration for each of my three cars",
  "What did I spend on food last month?",
];

/** **bold** inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

/** Paragraphs and "- " bullet lists, which is all BudgIT is asked to write. */
function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push(<ul key={blocks.length}>{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>);
    bullets = [];
  };
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (/^[-*•] /.test(t)) bullets.push(t.slice(2));
    else {
      flush();
      if (t) blocks.push(<p key={blocks.length}>{inline(t.replace(/^#+\s*/, ""))}</p>);
    }
  }
  flush();
  return <div className="ask-prose">{blocks}</div>;
}

export function AskChat({ initial, spent: spentAtLoad, cap, autoSend }: { initial: ChatView; spent: string; cap: string; autoSend?: string }) {
  // A request from another screen (like "apply my Fuel note") starts a new chat.
  const [view, setView] = useState<ChatView>(autoSend ? { chatId: null, turns: [], proposals: [] } : initial);
  const started = useRef(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cost, setCost] = useState<string | null>(null);
  const [spent, setSpent] = useState(spentAtLoad);
  const end = useRef<HTMLDivElement>(null);
  const byId = new Map(view.proposals.map((p) => [p.id, p]));

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [view.turns.length, sending]);

  async function send(text: string) {
    const words = text.trim();
    if (!words || sending) return;
    setSending(words);
    setDraft("");
    setError(null);
    const result = await ask(view.chatId, words);
    setView(result.view);
    setError(result.error);
    if (result.spent) setSpent(result.spent);
    if (result.error) setDraft(words);
    setCost(result.costMicros !== undefined ? `This reply cost $${(result.costMicros / 1_000_000).toFixed(result.costMicros < 10_000 ? 4 : 2)}.` : null);
    setSending(null);
  }

  useEffect(() => {
    if (!autoSend || started.current) return;
    started.current = true;
    window.history.replaceState(null, "", "/ask");
    void send(autoSend);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend]);

  async function pick(ids: number[], choice: "apply" | "dismiss") {
    if (!view.chatId || busy) return;
    setBusy(true);
    const result = await decide(view.chatId, ids, choice);
    setView(result.view);
    setError(result.error);
    setBusy(false);
  }

  return (
    <div className="ask">
      <div className="ask-bar">
        <p className="muted">
          AI this month: {spent} of {cap}
          {cost ? ` · ${cost}` : ""}
        </p>
        {view.turns.length > 0 && (
          <button
            className="button button--quiet"
            disabled={!!sending}
            onClick={() => {
              setView({ chatId: null, turns: [], proposals: [] });
              setError(null);
              setCost(null);
            }}
          >
            New chat
          </button>
        )}
      </div>

      {!view.turns.length && !sending && (
        <section className="card ask-starters">
          <h2>Try asking</h2>
          {STARTERS.map((s) => (
            <button key={s} className="button" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </section>
      )}

      <div className="ask-turns">
        {view.turns.map((turn, i) =>
          turn.role === "user" ? (
            <div key={i} className="ask-msg ask-msg--you">
              {turn.text}
            </div>
          ) : (
            <div key={i} className="ask-msg ask-msg--budgit">
              {turn.text ? <Prose text={turn.text} /> : null}
              {turn.proposalIds.length > 0 && (
                <ul className="ask-proposals">
                  {turn.proposalIds.map((id) => {
                    const p = byId.get(id);
                    if (!p) return null;
                    return (
                      <li key={id} className={`ask-proposal ask-proposal--${p.status}`}>
                        <p className="ask-proposal-what">{p.summary}</p>
                        {p.why && <p className="muted">{p.why}</p>}
                        {p.status === "pending" ? (
                          <div className="ask-proposal-buttons">
                            <button className="button button--primary" disabled={busy} onClick={() => pick([id], "apply")}>
                              Apply
                            </button>
                            <button className="button button--quiet" disabled={busy} onClick={() => pick([id], "dismiss")}>
                              Dismiss
                            </button>
                          </div>
                        ) : (
                          <p className="ask-proposal-status">
                            {p.status === "applied" ? "Applied" : p.status === "dismissed" ? "Dismissed" : `Didn't work: ${p.error ?? ""}`}
                          </p>
                        )}
                      </li>
                    );
                  })}
                  {turn.proposalIds.filter((id) => byId.get(id)?.status === "pending").length > 1 && (
                    <li className="ask-proposal-all">
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() => pick(turn.proposalIds.filter((id) => byId.get(id)?.status === "pending"), "apply")}
                      >
                        Apply all {turn.proposalIds.filter((id) => byId.get(id)?.status === "pending").length}
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </div>
          ),
        )}
        {sending && (
          <>
            <div className="ask-msg ask-msg--you">{sending}</div>
            <div className="ask-msg ask-msg--budgit muted" role="status">
              Looking through your data…
            </div>
          </>
        )}
        <div ref={end} />
      </div>

      {error && (
        <p className="notice-text" role="alert">
          {error}
        </p>
      )}

      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          rows={2}
          maxLength={4000}
          value={draft}
          placeholder="Ask anything, or tell BudgIT what to change"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
        />
        <button className="button button--primary" disabled={!!sending || !draft.trim()}>
          {sending ? "Asking…" : "Send"}
        </button>
      </form>
    </div>
  );
}
