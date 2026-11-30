import type { ReactNode } from "react";

export function Screen({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children?: ReactNode;
}) {
  return (
    <div className="screen">
      <h1 className="screen-title">{title}</h1>
      {intro && <p className="screen-intro">{intro}</p>}
      {children}
    </div>
  );
}

/** Placeholder for a screen whose content arrives in a later PR. */
export function EmptyState({
  title,
  body,
  pr,
}: {
  title: string;
  body: string;
  pr: string;
}) {
  return (
    <section className="card empty">
      <h2>{title}</h2>
      <p>{body}</p>
      <p className="pill">Arrives in {pr}</p>
    </section>
  );
}
