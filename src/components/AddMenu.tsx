"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

type Variant = "fab" | "sidebar";

/**
 * The plus button: Import and Add expected expense. On the phone it floats
 * above the tab bar; on desktop it sits at the top of the sidebar.
 * Add expected expense arrives in a later PR, so it is shown but disabled.
 */
export function AddMenu({ variant }: { variant: Variant }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`add-menu add-menu--${variant}`}>
      <button
        ref={buttonRef}
        type="button"
        className={variant === "fab" ? "fab" : "button button--primary add-button"}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={variant === "fab" ? "Add" : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="plus" size={variant === "fab" ? 28 : 20} />
        {variant === "sidebar" && <span>Add</span>}
      </button>
      {open && (
        <div id={menuId} className="add-popover" role="group" aria-label="Add">
          <Link href="/import" className="add-item" onClick={() => setOpen(false)}>
            <Icon name="upload" />
            <span>
              <strong>Import</strong>
              <small>SoFi checking or savings CSV</small>
            </span>
          </Link>
          <button type="button" className="add-item" disabled>
            <Icon name="receipt" />
            <span>
              <strong>Add expected expense</strong>
              <small>Coming in PR 11</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
