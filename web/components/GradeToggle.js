"use client";

import { GRADING_BINDER } from "@/lib/collection";

/**
 * "Selected for grading" on one owned card: lime when on. Every card marked shows in the built-in Selected for Grading
 * binder. A press on it never starts select mode (that's the card's long press).
 */
export default function GradeToggle({ item, pending, onToggle, compact = false, label = null }) {
  const on = Boolean(item.forGrading);
  return (
    <button type="button" className={`grade-toggle ${on ? "on" : ""} ${compact ? "compact" : ""}`} disabled={pending} aria-pressed={on}
      title={on ? `In your ${GRADING_BINDER.name} binder. Tap to take it out.` : "Mark this card to send for grading"}
      onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(item, !on); }}>
      <span className="grade-toggle-box" aria-hidden="true">{on ? "✓" : ""}</span>
      <span className="grade-toggle-text">{compact ? (on ? "Grading" : "Grade") : on ? "Selected for grading" : "Select for grading"}</span>
      {!compact && <span className="grade-toggle-short">For grading</span>}{/* narrow phone tiles: the box says on or off */}
      {label && <span className="grade-toggle-sub">{label}</span>}
    </button>
  );
}
