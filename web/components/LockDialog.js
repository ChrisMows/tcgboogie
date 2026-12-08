"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * The collection lock's pop-up (unlock keypad, first-time PIN setup): over the middle of the screen wherever the button
 * was pressed, so the keypad is always in view without scrolling. Escape or a tap outside closes it (unless busy).
 */
export default function LockDialog({ onClose, label, busy = false, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !busy) onClose?.(); };
    window.addEventListener("keydown", onKey);
    const body = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // the page behind doesn't scroll away
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = body; };
  }, [onClose, busy]);

  if (typeof document === "undefined") return null; // only ever opened in the browser, after a tap
  return createPortal(
    <div className="dq-backdrop lock-dialog-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <div className="dq-modal lock-dialog" role="dialog" aria-modal="true" aria-label={label}>
        <button type="button" className="dq-x" aria-label="Close" disabled={busy} onClick={onClose}>✕</button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
