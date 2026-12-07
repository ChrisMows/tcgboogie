"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { savePinAction } from "@/app/app/collection/lock-actions";
import { PinError } from "@/components/ForgotPin";
import PinPad from "@/components/PinPad";
import { PIN_LENGTH, UNLOCK_MINUTES } from "@/lib/collection-lock-text";

/**
 * Collection page → padlock, before a PIN exists: a short walk-through (what the lock does, choose a PIN, tap it again)
 * on the keypad (components/PinPad.js), then the collection locks. The same savePinAction as Settings → Collection lock.
 */
export default function CollectionLockSetup({ onClose }) {
  const router = useRouter();
  const [step, setStep] = useState(1); // 1 what it does, 2 choose, 3 confirm
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [note, setNote] = useState(null);
  const [serverErr, setServerErr] = useState(false); // the last save's error, until they tap again
  const [state, save, saving] = useActionState(savePinAction, null);
  const [, startSave] = useTransition();
  const pad = useRef(null);
  const box = useRef(null);

  useEffect(() => { box.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, []); // opened from the padlock above
  useEffect(() => { if (step > 1) pad.current?.focus(); }, [step]);
  useEffect(() => {
    if (state?.ok) { router.refresh(); onClose?.(); }
    else if (state?.error) { setStep(2); setPin(""); setAgain(""); setServerErr(true); }
  }, [state, router, onClose]);

  const typing = (set) => (v) => { set(v); setNote(null); setServerErr(false); };

  // Step 2: the 4th digit moves on. Step 3: the 4th digit locks (or starts over when they don't match).
  const chosen = () => setStep(3);
  const confirmed = (full) => {
    if (full !== pin) {
      setNote("Those don't match. Choose your PIN again.");
      setPin(""); setAgain(""); setStep(2);
      return;
    }
    const data = new FormData();
    data.set("pin", pin);
    data.set("confirm", full);
    startSave(() => save(data));
  };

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
        <>
          <h3>Step 1 of 2: choose a PIN</h3>
          <p className="small muted">Pick {PIN_LENGTH} digits you&apos;ll remember, but not something easy to guess like 1234.</p>
          <PinPad ref={pad} key="choose" value={pin} onChange={typing(setPin)} onComplete={chosen} label="Choose a PIN" shake={Boolean(note) && !pin} />
          {note && <div className="err">{note}</div>}
          {!note && serverErr && <PinError state={state} />}
          <div className="row lock-setup-buttons">
            <button type="button" className="btn sm ghost" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <h3>Step 2 of 2: tap it again</h3>
          <p className="small muted">{saving ? "Locking…" : "Your collection locks as soon as it matches."}</p>
          <PinPad ref={pad} key="confirm" value={again} onChange={typing(setAgain)} onComplete={confirmed} disabled={saving} label="Your PIN again" />
          <div className="row lock-setup-buttons">
            <button type="button" className="btn sm ghost" disabled={saving} onClick={() => { setPin(""); setAgain(""); setStep(2); }}>Back</button>
          </div>
        </>
      )}
    </div>
  );
}
