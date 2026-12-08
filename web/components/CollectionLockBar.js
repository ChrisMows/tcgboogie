"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { lockNowAction, unlockCollectionAction } from "@/app/app/collection/lock-actions";
import { ForgotPin, PinError } from "@/components/ForgotPin";
import LockDialog from "@/components/LockDialog";
import PinPad from "@/components/PinPad";
import { UNLOCKED_EVENT, UNLOCK_EVENT } from "@/lib/collection-lock-text";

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
  const [, startUnlock] = useTransition();
  const [pin, setPin] = useState("");
  const input = useRef(null);
  const bar = useRef(null);

  // "Unlock" pressed anywhere (a toast, a form error, the padlock): the keypad pops up over the page, right there.
  useEffect(() => {
    const show = (e) => {
      e?.preventDefault?.(); // handled here (openUnlock otherwise goes to the collection page)
      setOpen(true);
    };
    window.addEventListener(UNLOCK_EVENT, show);
    if (new URLSearchParams(window.location.search).has("unlock")) setOpen(true);
    return () => window.removeEventListener(UNLOCK_EVENT, show);
  }, []);

  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 0); }, [open]);
  const close = () => { setOpen(false); setPin(""); };

  // Unlocked: refresh the page so every button works. A wrong PIN: the dots shake and empty for another go.
  useEffect(() => {
    if (state?.ok || state?.error) setPin(""); // never left filled in for next time
    if (state?.ok) { setOpen(false); window.dispatchEvent(new Event(UNLOCKED_EVENT)); router.refresh(); }
  }, [state, router]);

  // The 4th digit checks the PIN straight away.
  const check = (full) => {
    const data = new FormData();
    data.set("pin", full);
    startUnlock(() => unlock(data));
  };

  // Unlocked: a short note ("unlocked until 2:09 PM"), shown once per unlock for a few seconds, then gone. The padlock on
  // the collection page locks again sooner; the locked bar comes back on its own when the hour is up.
  const [showUnlocked, setShowUnlocked] = useState(false);
  const [fading, setFading] = useState(false);
  useEffect(() => {
    if (!enabled || locked || !until) { setShowUnlocked(false); return; }
    const key = `tcgb-unlock-shown-${until}`;
    try { if (sessionStorage.getItem(key)) return; } catch { /* storage blocked: show it each page */ }
    setFading(false);
    setShowUnlocked(true);
    const fade = setTimeout(() => setFading(true), 3500);
    const hide = setTimeout(() => {
      setShowUnlocked(false);
      try { sessionStorage.setItem(key, "1"); } catch { /* ignore */ }
    }, 4000);
    return () => { clearTimeout(fade); clearTimeout(hide); };
  }, [enabled, locked, until]);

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
    if (!showUnlocked) return null;
    return (
      <div className={`lock-bar unlocked ${fading ? "fading" : ""}`} ref={bar} role="status">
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
      {open && (
        <LockDialog onClose={close} label="Unlock your collection" busy={unlocking}>
          <div className="lock-pin-form">
            <h2>🔒 Unlock your collection</h2>
            <div className="small muted">{unlocking ? "Checking…" : "Enter your PIN"}</div>
            <PinPad ref={input} value={pin} onChange={setPin} onComplete={check} disabled={unlocking} label="Your PIN" shake={Boolean(state?.error) && !pin} />
          </div>
          {/* Outside the PIN form: Forgot PIN is a form of its own. */}
          <PinError state={state} />
          <div className="lock-bar-foot">
            <span className="hint">Stays unlocked for an hour, or until you close the browser.</span>
            {!state?.forgot && <ForgotPin />}
          </div>
          <button type="button" className="btn sm ghost lock-dialog-cancel" disabled={unlocking} onClick={close}>Cancel</button>
        </LockDialog>
      )}
    </div>
  );
}
