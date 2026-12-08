"use client";

import { useEffect, useState } from "react";
import { LOCKED_MESSAGE, UNLOCKED_EVENT, openUnlock } from "@/lib/collection-lock-text";

/**
 * A form's error line. When the change was turned away by the collection lock, the PIN keypad pops up straight away
 * (components/CollectionLockBar.js), and the line keeps an Unlock button for later; it goes away once unlocked.
 */
export default function LockedErr({ msg, className = "err" }) {
  const locked = msg === LOCKED_MESSAGE;
  const [gone, setGone] = useState(false); // unlocked since: the line is out of date
  useEffect(() => {
    setGone(false);
    if (!locked) return;
    openUnlock(true);
    const clear = () => setGone(true);
    window.addEventListener(UNLOCKED_EVENT, clear);
    return () => window.removeEventListener(UNLOCKED_EVENT, clear);
  }, [locked, msg]);
  if (!msg || (locked && gone)) return null;
  return (
    <div className={className}>
      {msg}
      {locked && <> <button type="button" className="link-btn" onClick={() => openUnlock()}>🔓 Unlock</button></>}
    </div>
  );
}
