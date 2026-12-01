"use client";

import { GRADING_BINDER } from "@/lib/collection";

/** A slab outline: the grading mark's icon. */
const SlabIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="2.5" width="14" height="19" rx="2" /><path d="M5 7.5h14" /><path d="M9 12.5l2 2 4-4" />
  </svg>
);

/**
 * "Selected for grading" on one owned card: lime when on. Every card marked shows in the built-in Selected for Grading
 * binder. A press on it never starts select mode (that's the card's long press).
 * icon: just the icon, for collection tiles and list rows. It sits inside the tile's link, so it's a span with the
 * button role (a <button> can't go inside a link) and stops the tap from opening the card.
 */
export default function GradeToggle({ item, pending, onToggle, icon = false, label = null }) {
  const on = Boolean(item.forGrading);
  const title = on ? "Selected for grading. Tap to take it out." : "Select for grading";
  const toggle = (e) => { e.preventDefault(); e.stopPropagation(); if (!pending) onToggle(item, !on); };
  const guard = { onPointerDown: (e) => e.stopPropagation(), onContextMenu: (e) => e.stopPropagation() };
  if (icon) {
    return (
      <span role="button" tabIndex={0} className={`grade-icon ${on ? "on" : ""}`} aria-pressed={on} aria-disabled={pending || undefined}
        title={title} aria-label={title} {...guard} onClick={toggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") toggle(e); }}>
        <SlabIcon />
      </span>
    );
  }
  return (
    <button type="button" className={`grade-toggle ${on ? "on" : ""}`} disabled={pending} aria-pressed={on}
      title={on ? `In your ${GRADING_BINDER.name} binder. Tap to take it out.` : "Mark this card to send for grading"} {...guard} onClick={toggle}>
      <span className="grade-toggle-box" aria-hidden="true">{on ? "✓" : ""}</span>
      <span className="grade-toggle-text">{on ? "Selected for grading" : "Select for grading"}</span>
      {label && <span className="grade-toggle-sub">{label}</span>}
    </button>
  );
}
