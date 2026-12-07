"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { savePinAction } from "@/app/app/collection/lock-actions";
import { PinError } from "@/components/ForgotPin";
import { PIN_LENGTH, UNLOCK_MINUTES } from "@/lib/collection-lock-text";

const digits = (v) => String(v || "").replace(/\D/g, "").slice(0, PIN_LENGTH);

/**
 * Collection page → Lock, before a PIN exists: a short walk-through (what the lock does, choose a PIN, type it again),
 * then the collection locks. The same savePinAction as Settings → Collection lock.
 */
export default function CollectionLockSetup({ onClose }) {
  const router = useRouter();
  const [step, setStep] = useState(1); // 1 what it does, 2 choose, 3 confirm
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [note, setNote] = useState(null);
  const [serverErr, setServerErr] = useState(false); // the last save's error, until they type again
  const [state, save, saving] = useActionState(savePinAction, null);
  const input = useRef(null);

  const box = useRef(null);
  useEffect(() => { box.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, []); // opened from the padlock above
  useEffect(() => { if (step > 1) input.current?.focus(); }, [step]);
  useEffect(() => {
    if (state?.ok) { router.refresh(); onClose?.(); }
    else if (state?.error) { setStep(2); setPin(""); setAgain(""); setServerErr(true); }
  }, [state, router, onClose]);

  const next = (e) => {
    e.preventDefault();
    if (pin.length !== PIN_LENGTH) return setNote(`Your PIN needs ${PIN_LENGTH} digits.`);
    setNote(null);
    setStep(3);
  };
  const submit = (e) => {
    if (again !== pin) {
      e.preventDefault();
      setNote("Those don't match. Choose your PIN again.");
      setPin(""); setAgain(""); setStep(2);
    }
  };

  const field = (value, set, label) => (
    <input
      ref={input} key={label} aria-label={label} type="password" inputMode="numeric" pattern={`\\d{${PIN_LENGTH}}`} maxLength={PIN_LENGTH}
      autoComplete="off" className="pin-input" value={value} onChange={(e) => { set(digits(e.target.value)); setNote(null); setServerErr(false); }} required
    />
  );

  return (
    <div className="panel coll-pop lock-setup" ref={box}>
      <div className="lock-setup-steps" aria-hidden="true">
        {[1, 2, 3].map((n) => <span key={n} className={n <= step ? "on" : ""} />)}
      </div>

      {step === 1 && (
        <>
          <h3>🔒 Lock your collection</h3>
          <p className="small muted">
            With a {PIN_LENGTH}-digit PIN, nobody else using your phone or computer can add, edit, move or remove cards. Looking still works.
            You unlock it with the PIN when you want to make changes; it stays unlocked for {UNLOCK_MINUTES} minutes, or until you close the browser.
          </p>
          <p className="small muted">Forget the PIN later? We email you a link that turns the lock off.</p>
          <div className="row lock-setup-buttons">
            <button type="button" className="btn sm primary" onClick={() => setStep(2)}>Set a PIN</button>
            <button type="button" className="btn sm ghost" onClick={onClose}>Not now</button>
          </div>
        </>
      )}

      {step === 2 && (
        <form onSubmit={next}>
          <h3>Step 1 of 2: choose a PIN</h3>
          <p className="small muted">Pick {PIN_LENGTH} digits you&apos;ll remember, but not something easy to guess like 1234.</p>
          {field(pin, setPin, "Choose a PIN")}
          {note && <div className="err">{note}</div>}
          {!note && serverErr && <PinError state={state} />}
          <div className="row lock-setup-buttons">
            <button className="btn sm primary">Next</button>
            <button type="button" className="btn sm ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}

      {step === 3 && (
        <form action={save} onSubmit={submit}>
          <h3>Step 2 of 2: type it again</h3>
          <p className="small muted">Your collection locks as soon as it matches.</p>
          <input type="hidden" name="pin" value={pin} />
          {field(again, setAgain, "Type your PIN again")}
          <input type="hidden" name="confirm" value={again} />
          {note && <div className="err">{note}</div>}
          <div className="row lock-setup-buttons">
            <button className="btn sm primary" disabled={saving}>{saving ? "Locking…" : "🔒 Lock my collection"}</button>
            <button type="button" className="btn sm ghost" onClick={() => { setAgain(""); setStep(2); }}>Back</button>
          </div>
        </form>
      )}
    </div>
  );
}
