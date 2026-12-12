"use client";

import { useEffect, useRef, useState } from "react";
import { bringIntoView } from "@/lib/bring-into-view";
import { CONDITIONS, GRADERS, canSealPromo, fitGrade, gradeKey, gradeOption, gradesFor, marketValue, money, printingShort } from "@/lib/collection";
import LockedErr from "@/components/LockedErr";

const Err = LockedErr;
const COND_SHORT = { "Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", Damaged: "DMG" };
const MAIN_GRADERS = ["PSA", "CGC", "BGS"]; // as chips; the rest under Other

/**
 * Details for one collection line, simple first (like the deal and alert sheets): own or want, raw or graded, the
 * printing (when the card comes in more than one, each with its Near Mint price, so a Reverse Holo is easy to find),
 * condition or the grader and grade as chips, a slab's cert number, how many, and what it's worth. Everything else
 * (your own value, binder, what you paid, when, notes) is under More options.
 */
export default function ItemForm({ product, initial, binders = [], onSubmit, submitLabel = "Add to collection", pending, errors = {}, allowList = true }) {
  const isCard = product.type === "card";
  const printings = isCard ? Object.keys(product.prices || {}) : [];
  const [list, setList] = useState(initial?.list || "owned");
  const [kind, setKind] = useState(isCard ? initial?.kind || "raw" : "sealed");
  const [printing, setPrinting] = useState(initial?.printing || printings[0] || null);
  const [condition, setCondition] = useState(initial?.condition || "Near Mint");
  const promo = canSealPromo(product); // promo cards can also be kept sealed in their pack
  const [sealedPromo, setSealedPromo] = useState(Boolean(promo && initial?.sealedPromo && (initial?.kind || "raw") === "raw"));
  const [grader, setGrader] = useState(initial?.grader || "PSA");
  const [grade, setGrade] = useState(initial?.grade || "10");
  const [quantity, setQuantity] = useState(initial?.quantity || 1);
  const [purchasePrice, setPurchasePrice] = useState(initial?.purchasePrice ?? "");
  const [purchaseDate, setPurchaseDate] = useState(initial?.purchaseDate ? String(initial.purchaseDate).slice(0, 10) : "");
  const [customValue, setCustomValue] = useState(initial?.customValue ?? "");
  const [certNumber, setCertNumber] = useState(initial?.certNumber || "");
  const [binderId, setBinderId] = useState(initial?.binderId || "");
  const [notes, setNotes] = useState(initial?.notes || "");
  const [more, setMore] = useState(Boolean(initial?.purchasePrice || initial?.purchaseDate || initial?.notes || initial?.customValue || initial?.binderId));

  const value = marketValue(product, { kind, printing, condition: sealedPromo ? "Near Mint" : condition, grader, grade });
  const pickKind = (k, sealed = false) => { setKind(k); setSealedPromo(sealed); };
  const gradedKeys = Object.keys(product.graded || {});
  const owned = list === "owned";
  const pickGrader = (g) => { setGrader(g); setGrade(fitGrade(g, grade)); };
  const moreErrors = errors.purchasePrice || errors.purchaseDate || errors.customValue;
  // Save turned back with a problem: bring the first red note into view (it can be above the button on phones).
  const form = useRef(null);
  useEffect(() => {
    if (Object.values(errors || {}).some(Boolean)) bringIntoView(form.current?.querySelector(".err"), { block: "nearest" });
  }, [errors]);

  return (
    <form className="item-form simple" ref={form} onSubmit={(e) => {
      e.preventDefault();
      onSubmit({ list, kind, printing, condition: sealedPromo ? "Near Mint" : condition, sealedPromo: kind === "raw" && sealedPromo, grader, grade, quantity, purchasePrice, purchaseDate, customValue, certNumber: kind === "graded" ? certNumber : "", binderId, notes });
    }}>
      {allowList && (
        <div className="seg wide" role="group" aria-label="Add to">
          <button type="button" className={owned ? "on" : ""} onClick={() => setList("owned")}>I own this</button>
          <button type="button" className={!owned ? "on" : ""} onClick={() => setList("wishlist")}>♡ I want this</button>
        </div>
      )}

      {isCard && (
        <div className="seg wide" role="group" aria-label={promo ? "Raw, sealed or graded" : "Raw or graded"}>
          <button type="button" className={kind === "raw" && !sealedPromo ? "on" : ""} onClick={() => pickKind("raw")}>Raw card</button>
          {promo && <button type="button" className={kind === "raw" && sealedPromo ? "on" : ""} onClick={() => pickKind("raw", true)}
            title="Still in its sealed pack (from an ETB, blister or collection box)">Sealed promo</button>}
          <button type="button" className={kind === "graded" ? "on" : ""} onClick={() => pickKind("graded")}>Graded slab</button>
        </div>
      )}

      {isCard && printings.length > 1 && (
        <div className="if-row">
          <span className="field">Printing</span>
          <div className="chips" role="radiogroup" aria-label="Printing">
            {printings.map((p) => {
              const nm = product.prices?.[p]?.["Near Mint"]?.market;
              return (
                <button key={p} type="button" role="radio" aria-checked={printing === p} className={`chip ${printing === p ? "on" : ""}`} title={p} onClick={() => setPrinting(p)}>
                  {printingShort(p)}{nm != null ? <span className="chip-price"> {money(nm)}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {kind === "raw" && sealedPromo && (
        <p className="small muted">Still in its sealed pack. Valued at the card&apos;s Near Mint price for now.</p>
      )}

      {kind === "raw" && !sealedPromo && (
        <div className="if-row">
          <span className="field">Condition</span>
          <div className="chips" role="radiogroup" aria-label="Condition">
            {CONDITIONS.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={condition === c} className={`chip ${condition === c ? "on" : ""}`} title={c} onClick={() => setCondition(c)}>{COND_SHORT[c] || c}</button>
            ))}
          </div>
        </div>
      )}

      {kind === "graded" && (
        <>
          <div className="if-row">
            <span className="field">Graded by</span>
            <div className="chips" role="radiogroup" aria-label="Grading company">
              {MAIN_GRADERS.map((g) => (
                <button key={g} type="button" role="radio" aria-checked={grader === g} className={`chip ${grader === g ? "on" : ""}`} onClick={() => pickGrader(g)}>{g}</button>
              ))}
              <select className={`chip-select ${MAIN_GRADERS.includes(grader) ? "" : "on"}`} aria-label="Other grading company" value={MAIN_GRADERS.includes(grader) ? "" : grader}
                onChange={(e) => e.target.value && pickGrader(e.target.value)}>
                <option value="">Other…</option>
                {GRADERS.filter((g) => !MAIN_GRADERS.includes(g)).map((g) => <option key={g}>{g}</option>)}
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div>
              <label className="field" htmlFor="if-grade">Grade</label>
              <select id="if-grade" value={grade} onChange={(e) => setGrade(e.target.value)}>
                {gradesFor(grader).map((g) => <option key={g} value={g}>{gradeOption(grader, g)}{product.detailsLoading || gradedKeys.includes(gradeKey(grader, g)) ? "" : " (no recent sales)"}</option>)}
              </select>
            </div>
            <div>
              <label className="field" htmlFor="if-cert">Cert number <span className="muted">(optional)</span></label>
              <input id="if-cert" type="text" inputMode="numeric" maxLength={20} placeholder={`From the ${grader} label`} value={certNumber} onChange={(e) => setCertNumber(e.target.value)} />
              <span className="small muted">Shown on your slab.</span>
            </div>
          </div>
          <Err msg={errors.grade} />
        </>
      )}

      <div className="if-row">
        <span className="field">How many</span>
        <div className="stepper">
          <button type="button" onClick={() => setQuantity((q) => Math.max(1, Number(q) - 1))} aria-label="One fewer">−</button>
          <input id="if-qty" type="number" min="1" max="9999" value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label="Quantity" />
          <button type="button" onClick={() => setQuantity((q) => Number(q) + 1)} aria-label="One more">+</button>
        </div>
      </div>
      <Err msg={errors.quantity} />

      <div className="value-line">
        {value !== null ? <>Worth about <b>{money(value)}</b> each{Number(quantity) > 1 ? <> · <b>{money(value * quantity)}</b> for {quantity}</> : null}</>
          : <span className="muted">{kind === "graded" ? `No recent ${grader} ${grade} sales to value it from. You can set your own value under More options.` : "No current price for this one yet. You can set your own value under More options."}</span>}
      </div>

      {owned && (
        <button type="button" className="link-btn if-more-btn" aria-expanded={more || Boolean(moreErrors)} onClick={() => setMore(!more)}>
          {more ? "− Fewer options" : "+ More options (your own value, binder, price paid, notes)"}
        </button>
      )}
      {owned && (more || moreErrors) && (
        <div className="form-grid if-more">
          {owned && (
            <div>
              <label className="field" htmlFor="if-own">Your own value per copy</label>
              <input id="if-own" type="number" min="0" step="0.01" inputMode="decimal" placeholder="$" value={customValue} onChange={(e) => setCustomValue(e.target.value)} />
              <span className="small muted">Used only while we have no market price for this copy.</span>
              <Err msg={errors.customValue} />
            </div>
          )}
          {owned && binders.length > 0 && (
            <div>
              <label className="field" htmlFor="if-binder">Binder</label>
              <select id="if-binder" data-tour="item-binder" value={binderId || ""} onChange={(e) => setBinderId(e.target.value)}>
                <option value="">No binder</option>
                {binders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          {owned && (
            <>
              <div>
                <label className="field" htmlFor="if-paid">Paid per copy</label>
                <input id="if-paid" type="number" min="0" step="0.01" inputMode="decimal" placeholder="$" value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
                <Err msg={errors.purchasePrice} />
              </div>
              <div>
                <label className="field" htmlFor="if-date">Date bought</label>
                <input id="if-date" type="date" value={purchaseDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setPurchaseDate(e.target.value)} />
                <Err msg={errors.purchaseDate} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="field" htmlFor="if-notes">Notes</label>
                <input id="if-notes" type="text" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. pulled from a booster box, centering 55/45" />
              </div>
            </>
          )}
        </div>
      )}
      <Err msg={errors._} />
      <div style={{ marginTop: 14 }}>
        <button className="btn primary" disabled={pending}>{pending ? "Saving..." : owned ? submitLabel : "Add to wishlist"}</button>
      </div>
    </form>
  );
}
