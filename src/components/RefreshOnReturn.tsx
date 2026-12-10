"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Away at least this long, and the page reloads its data when you come back. */
const AWAY_MS = 60_000;

/**
 * An installed BudgIT window can sit open for hours while you change
 * things on your phone. When you come back to it after a minute or more,
 * this fetches the page's data again, so every device shows the same thing.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let leftAt = document.visibilityState === "hidden" ? Date.now() : 0;
    const away = () => {
      if (!leftAt) leftAt = Date.now();
    };
    const back = () => {
      if (document.visibilityState === "hidden") return away();
      if (leftAt && Date.now() - leftAt >= AWAY_MS) router.refresh();
      leftAt = 0;
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("blur", away);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("blur", away);
      window.removeEventListener("focus", back);
    };
  }, [router]);
  return null;
}
