"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { removeLockAction, resetLockAction, savePinAction } from "@/app/app/collection/lock-actions";
import { ForgotPin, PinError } from "@/components/ForgotPin";
import { PIN_LENGTH, UNLOCK_MINUTES } from "@/lib/collection-lock-text";

function PinField({ name, label, autoFocus }) {
  return (
    <div>
      <label className="field" htmlFor={`lock-${name}`}>{label}</label>
      <input
        id={`lock-${name}`} name={name} type="password" inputMode="numeric" pattern={`\\d{${PIN_LENGTH}}`} maxLength={PIN_LENGTH}
        autoComplete="off" className="pin-input" required autoFocus={autoFocus}
      />
    </div>
  );
}

const Done = ({ state }) => (state?.ok && state.message ? <div className="small good" role="status" style={{ marginTop: 8 }}>{state.message}</div> : null);

/**
 * Settings → Collection lock: turn it on (set a PIN), change the PIN, turn it off, or reset a forgotten PIN by email.
 * resetToken: a still-good token from the emailed link (shows "Turn off the lock"); resetProblem: the link was opened but
 * has expired, was used, or belongs to another account.
 */
export default function CollectionLockSettings({ enabled, email, resetToken, resetProblem }) {
  const [saved, save, saving] = useActionState(savePinAction, null);
  const [removed, remove, removing] = useActionState(removeLockAction, null);
  const [reset, doReset, resetting] = useActionState(resetLockAction, null);
  const [mode, setMode] = useState(null); // "change" | "off"
  const panel = useRef(null);

  // Arrived from the emailed link (maybe after signing in, which drops the #): bring this section into view.
  useEffect(() => {
    if (resetToken || resetProblem) panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [resetToken, resetProblem]);

  return (
    <div className="panel lock-settings" id="collection-lock" ref={panel}>
      <h2>Collection lock</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Lock your collection with a {PIN_LENGTH}-digit PIN so nobody else using your phone or computer can add, edit, move or
        remove cards. Viewing still works. Unlocking lasts {UNLOCK_MINUTES} minutes, or until you close the browser.
      </p>

      {resetToken && enabled && !reset?.ok && (
        <div className="notice warn">
          <form action={doReset}>
            <input type="hidden" name="token" value={resetToken} />
            <div>You opened the reset link from your email. Turn the collection lock off?</div>
            <button className="btn sm primary" style={{ marginTop: 8 }} disabled={resetting}>Turn off the lock</button>
          </form>
          <PinError state={reset} />
        </div>
      )}
      {resetProblem && enabled && (
        <div className="notice warn">
          That reset link has expired, was already used, or is for a different account. Make sure you&apos;re signed in with
          the account the email went to, then ask for a new link. <ForgotPin label="Email me a new link" />
        </div>
      )}
      {reset?.ok && <div className="notice good">{reset.message}</div>}

      {!enabled ? (
        <>
          <form action={save} key="on">
            <div className="pin-row">
              <PinField name="pin" label="Choose a PIN" />
              <PinField name="confirm" label="Type it again" />
            </div>
            <button className="btn sm primary" style={{ marginTop: 12 }} disabled={saving}>🔒 Turn on the lock</button>
          </form>
          <PinError state={saved} />
          <Done state={removed?.ok ? removed : null} />
          <div className="hint">Pick something you&apos;ll remember. Forgot it later? We email you a link that turns the lock off, on any device.</div>
        </>
      ) : (
        <>
          {saved?.ok ? <Done state={saved} /> : <div className="small good">🔒 The lock is on.</div>}
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap", justifyContent: "flex-start" }}>
            <button type="button" className={`btn sm ${mode === "change" ? "primary" : ""}`} onClick={() => setMode(mode === "change" ? null : "change")}>Change PIN</button>
            <button type="button" className={`btn sm ${mode === "off" ? "primary" : ""}`} onClick={() => setMode(mode === "off" ? null : "off")}>Turn off the lock</button>
          </div>

          {mode === "change" && (
            <>
              <form action={save} key="change">
                <input type="hidden" name="changing" value="1" />
                <div className="pin-row">
                  <PinField name="current" label="Current PIN" autoFocus />
                  <PinField name="pin" label="New PIN" />
                  <PinField name="confirm" label="New PIN again" />
                </div>
                <button className="btn sm primary" style={{ marginTop: 12 }} disabled={saving}>Save new PIN</button>
              </form>
              {!saved?.ok && <PinError state={saved} />}
            </>
          )}

          {mode === "off" && (
            <>
              <form action={remove} key="off">
                <div className="pin-row">
                  <PinField name="current" label="Your PIN" autoFocus />
                </div>
                <button className="btn sm danger" style={{ marginTop: 12 }} disabled={removing}>Turn off the lock</button>
              </form>
              <PinError state={removed} />
            </>
          )}

          <div style={{ marginTop: 16 }}>
            <div className="small muted">
              Forgot your PIN? We&apos;ll email a link to {email || "your email"} that turns the lock off. It works for an hour, on any
              device (you&apos;ll sign in first if needed). No access to that email? Write to support@tcgboogie.com and we&apos;ll turn it off for you.
            </div>
            <div style={{ marginTop: 8 }}><ForgotPin label="✉️ Email me a reset link" className="btn sm" /></div>
          </div>
        </>
      )}
    </div>
  );
}
