"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { setItemsGrading } from "@/app/app/collection/actions";
import { GRADING_BINDER } from "@/lib/collection";
import { openUnlock } from "@/lib/collection-lock-text";
import { useToast } from "@/components/Toast";

/**
 * A card page's grading icon, beside the wishlist, alerts and signature star: marks the copies you own "Selected for
 * grading" (every copy that can be graded: raw or slabbed, not sealed), which puts the card in your built-in Selected
 * for Grading binder. Lit while any copy is marked; tapping it then takes them all out.
 */
export default function GradingButton({ ids, on: saved }) {
  const router = useRouter();
  const [on, setOn] = useState(saved);
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  useEffect(() => setOn(saved), [saved]);
  const click = () => {
    const next = !on;
    setOn(next); // shown at once, then saved
    start(async () => {
      const r = await setItemsGrading(ids, next);
      if (r?.ok === false) { setOn(!next); if (r.locked) openUnlock(true); else show(r.error || "That didn't save. Please try again.", null, "bad"); }
      else { show(next ? `In your ${GRADING_BINDER.name} binder.` : `Taken out of ${GRADING_BINDER.name}.`); router.refresh(); }
    });
  };
  const label = on ? `Selected for grading: in your ${GRADING_BINDER.name} binder. Tap to take it out.` : "Select for grading";
  return (<>
    {toast}
    <button type="button" className={`alert-bell ${on ? "set" : ""}`} onClick={click} disabled={pending} aria-pressed={on} title={label} aria-label={label}>
      {/* A graded slab: the label strip and a check. */}
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="2.5" width="14" height="19" rx="2" fill={on ? "currentColor" : "none"} fillOpacity={on ? 0.18 : 0} /><path d="M5 7.5h14" /><path d="m9 13.5 2 2 4-4" />
      </svg>
    </button>
  </>);
}
