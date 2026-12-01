"use client";

import { useEffect } from "react";

/** Registers /sw.js so phones and desktop browsers offer "Install app". */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Installing is optional; the app works the same without it.
    });
  }, []);
  return null;
}
