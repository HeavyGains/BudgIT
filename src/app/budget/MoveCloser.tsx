"use client";

import { useEffect } from "react";

/**
 * Closes the change-category boxes on Budget: a tap outside, Esc, opening
 * another one, or after Move is pressed.
 */
export function MoveCloser() {
  useEffect(() => {
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details.budget-move[open]")];
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      for (const d of open()) if (!d.contains(target)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") for (const d of open()) d.open = false;
    };
    const onSubmit = (e: SubmitEvent) => {
      const d = (e.target as Element).closest("details.budget-move");
      if (d instanceof HTMLDetailsElement) setTimeout(() => (d.open = false), 0);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    document.addEventListener("submit", onSubmit);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);
  return null;
}
