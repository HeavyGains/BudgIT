"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * The details of one transaction, over the list. A bottom sheet on the
 * phone, a centered panel on desktop. Closing goes back to the list URL,
 * so filters and scroll position stay where they were.
 */
export function TxSheet({ closeHref, title, children }: { closeHref: string; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // The X, Esc and a tap outside all end here: back to the list URL.
  const close = () => {
    ref.current?.close();
    router.replace(closeHref, { scroll: false });
  };

  return (
    <dialog
      ref={ref}
      className="tx-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // A tap on the dimmed area outside the panel closes it.
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="tx-sheet-body">
        <button type="button" className="icon-button tx-sheet-close" aria-label="Close" onClick={close}>
          ✕
        </button>
        {children}
      </div>
    </dialog>
  );
}
