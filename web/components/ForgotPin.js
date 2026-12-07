"use client";

import { useActionState, useEffect, useState } from "react";
import { sendPinResetAction } from "@/app/app/collection/lock-actions";

/** "Forgot PIN?": emails the reset link right here (the PIN box, a lockout message, Settings). */
export function ForgotPin({ label = "Forgot PIN?", className = "link-btn" }) {
  const [sent, send, sending] = useActionState(sendPinResetAction, null);
  return (
    <form action={send} className="forgot-pin">
      <button className={className} disabled={sending}>{sending ? "Sending…" : label}</button>
      {sent?.error && <div className="err" role="alert">{sent.error}</div>}
      {sent?.message && <div className="small good" role="status">{sent.message}</div>}
      {sent?.demoLink && <div className="small"><a href={sent.demoLink}>Open the reset link</a></div>}
    </form>
  );
}

const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const day = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? "" : " tomorrow");

function wait(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  return `about ${h} hour${h === 1 ? "" : "s"}`;
}

/**
 * A PIN answer from the server: the error, and after too many wrong PINs the time they can try again (in their own
 * time zone) with Forgot PIN offered. Wrong-PIN answers offer Forgot PIN too.
 */
export function PinError({ state }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!state?.retryAt) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [state]);
  if (!state?.error) return null;
  const left = state.retryAt ? state.retryAt - now : 0;
  return (
    <div className="pin-error" role="alert">
      <div className="err">
        {state.error}
        {state.retryAt && (left > 0
          ? <> You can try again at <b>{clock(state.retryAt)}{day(state.retryAt)}</b> (in {wait(left)}).</>
          : <> You can try again now.</>)}
      </div>
      {state.forgot && (
        <div className="small muted" style={{ marginTop: 4 }}>
          Can&apos;t remember it? <ForgotPin label="Email me a reset link" /> {state.retryAt && <>· or email support@tcgboogie.com</>}
        </div>
      )}
    </div>
  );
}
