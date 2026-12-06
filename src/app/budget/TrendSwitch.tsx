"use client";
import { useState, type ReactNode } from "react";

import { VIEW_COOKIE } from "@/lib/trends";

function remember(key: string) {
  document.cookie = `${VIEW_COOKIE}=${key}; path=/; max-age=31536000; samesite=lax`;
}

/** Chips that pick which Budget chart shows. The choice is kept in a cookie, so the page opens on it next time. */
export function TrendSwitch({ views, initial }: { views: { key: string; label: string; body: ReactNode }[]; initial: string }) {
  const [view, setView] = useState(views.some((v) => v.key === initial) ? initial : views[0].key);
  const pick = (key: string) => {
    setView(key);
    remember(key);
  };
  return (
    <>
      <div className="cf-ranges trend-switch" role="group" aria-label="Chart">
        {views.map((v) => (
          <button key={v.key} type="button" className="cf-range" aria-pressed={view === v.key} onClick={() => pick(v.key)}>
            {v.label}
          </button>
        ))}
      </div>
      {views.map((v) => (
        <div key={v.key} hidden={view !== v.key}>
          {v.body}
        </div>
      ))}
    </>
  );
}
