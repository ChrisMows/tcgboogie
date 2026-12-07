"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { lockNowAction, unlockCollectionAction } from "@/app/app/collection/lock-actions";
import { ForgotPin, PinError } from "@/components/ForgotPin";
import { PIN_LENGTH, UNLOCK_EVENT } from "@/lib/collection-lock-text";

const time = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * The collection lock's bar at the top of member pages (only for members who turned the lock on in Settings):
 * locked, with an Unlock button that opens a PIN box; or unlocked until a time, with Lock now.
 * Any "Your collection is locked" message elsewhere opens the PIN box here (openUnlock in lib/collection-lock-text.js).
 */
export default function CollectionLockBar({ enabled, locked, until }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, unlock, unlocking] = useActionState(unlockCollectionAction, null);
  const [locking, start] = useTransition();
  const input = useRef(null);
  const bar = useRef(null);

  // "Unlock" pressed anywhere (a toast, a form error): open the PIN box and bring it into view.
  useEffect(() => {
    const show = (e) => {
      e?.preventDefault?.(); // handled here (openUnlock otherwise goes to the collection page)
      setOpen(true);
      bar.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => input.current?.focus(), 250);
    };
    window.addEventListener(UNLOCK_EVENT, show);
    if (new URLSearchParams(window.location.search).has("unlock")) setOpen(true);
    return () => window.removeEventListener(UNLOCK_EVENT, show);
  }, []);

  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  // Unlocked: refresh the page so every button works.
  useEffect(() => {
    if (state?.ok) { setOpen(false); router.refresh(); }
  }, [state, router]);

  // The hour is up: show the locked bar again.
  useEffect(() => {
    if (locked || !until) return;
    const wait = until - Date.now();
    if (wait > 2 ** 31 - 1) return;
    const t = setTimeout(() => router.refresh(), Math.max(0, wait) + 500);
    return () => clearTimeout(t);
  }, [locked, until, router]);

  if (!enabled) return null;

  if (!locked) {
    return (
      <div className="lock-bar unlocked" ref={bar}>
        <span>🔓 Collection unlocked{until ? <> until {time(until)}</> : null}</span>
        <button type="button" className="btn sm" disabled={locking} onClick={() => start(async () => { await lockNowAction(); router.refresh(); })}>
          🔒 Lock now
        </button>
      </div>
    );
  }

  return (
    <div className="lock-bar locked" ref={bar}>
      <div className="lock-bar-row">
        <span>🔒 <b>Collection locked.</b> <span className="muted">You can look, but not add, edit or remove.</span></span>
        {!open && <button type="button" className="btn sm primary" onClick={() => setOpen(true)}>Unlock</button>}
      </div>
      {open && (<>
        <form action={unlock} className="lock-pin-form">
          <label className="sr-only" htmlFor="lock-bar-pin">PIN</label>
          <input
            ref={input} id="lock-bar-pin" name="pin" type="password" inputMode="numeric" pattern={`\\d{${PIN_LENGTH}}`} maxLength={PIN_LENGTH}
            autoComplete="off" placeholder={`${PIN_LENGTH}-digit PIN`} className="pin-input" required
          />
          <button className="btn sm primary" disabled={unlocking}>{unlocking ? "Checking…" : "Unlock"}</button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>Cancel</button>
        </form>
        {/* Outside the PIN form: Forgot PIN is a form of its own. */}
        <PinError state={state} />
        <div className="lock-bar-foot">
          <span className="hint">Stays unlocked for an hour, or until you close the browser.</span>
          {!state?.forgot && <ForgotPin />}
        </div>
      </>)}
    </div>
  );
}
