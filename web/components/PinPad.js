"use client";

import { forwardRef, useImperativeHandle, useRef } from "react";
import { PIN_LENGTH } from "@/lib/collection-lock-text";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"];

/**
 * A phone-style keypad for the collection lock PIN: dots that fill as digits go in, big buttons to tap, and the
 * computer keyboard's number keys, Backspace and Escape when it has focus. onComplete(pin) runs once the last digit is
 * in (no Unlock or Next button to press). ref.focus() puts keyboard focus on it.
 */
const PinPad = forwardRef(function PinPad({ value, onChange, onComplete, disabled = false, label = "PIN", shake = false }, ref) {
  const box = useRef(null);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus({ preventScroll: true }) }), []);

  const press = (k) => {
    if (disabled) return;
    if (k === "back") return onChange(value.slice(0, -1));
    if (k === "clear") return onChange("");
    if (value.length >= PIN_LENGTH) return;
    const next = value + k;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete?.(next);
  };

  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); press("back"); }
    else if ((e.key === "Escape" || e.key === "Delete") && value) { e.preventDefault(); press("clear"); } // empty: Escape closes the pop-up
  };

  return (
    <div className="pin-pad" ref={box} tabIndex={0} onKeyDown={onKeyDown} role="group" aria-label={`${label}: ${value.length} of ${PIN_LENGTH} digits entered`}>
      <div className={`pin-dots ${shake ? "shake" : ""}`} aria-hidden="true">
        {Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={i < value.length ? "on" : ""} />)}
      </div>
      <div className="pin-keys">
        {KEYS.map((k) => (
          <button key={k} type="button" className={`pin-key ${k.length > 1 ? "pin-key-fn" : ""}`} disabled={disabled || (k === "back" && !value) || (k === "clear" && !value)}
            onClick={() => { press(k); box.current?.focus({ preventScroll: true }); }}
            aria-label={k === "back" ? "Delete last digit" : k === "clear" ? "Clear" : k}>
            {k === "back" ? "⌫" : k === "clear" ? "Clear" : k}
          </button>
        ))}
      </div>
    </div>
  );
});

export default PinPad;
