"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CardThumb from "@/components/CardThumb";
import { money, pct } from "@/lib/collection";

// A card pulled out of its binder pocket (components/SaleBinder.js) and brought front and center. Binder pages load
// from the side, so the card first slides sideways out of the sleeve toward the spine, then lifts and flies to the
// middle of the screen, turning a little on the way. Putting it back runs the same moves the other way: back beside
// its pocket, then sideways into the sleeve.
const SLIDE_MS = 380;
const FLY_MS = 560;

// Up close, TCGplayer's bigger picture of the same card (its 200 and 400 pixel ones look soft that size).
const big = (url) => (url ? String(url).replace(/_in_\d+x\d+\./, "_in_800x800.") : url);

/** Where the card ends up: centred, as big as the screen allows, with room for its caption under it. */
function finalBox(r) {
  const vw = window.innerWidth, vh = window.innerHeight;
  let h = Math.min(vh * 0.6, 560);
  let w = (h * r.width) / r.height;
  if (w > vw * 0.84) { w = vw * 0.84; h = (w * r.height) / r.width; }
  return { x: (vw - w) / 2, y: Math.max(16, (vh - h) / 2 - 56), w, h };
}

// One transform list for every keyframe (so the browser can blend them): where it is, how big, and its tilt.
const tf = (x, y, s, ry = 0, rz = 0) => `translate(${x}px, ${y}px) scale(${s}) rotateY(${ry}deg) rotateZ(${rz}deg)`;

/**
 * lift: { slot, el (the pocket's card element), dir (+1 slides out to the right, -1 to the left) }.
 * onClose: called once the card is back in its sleeve.
 */
export default function LiftedCard({ lift, showValues, onClose }) {
  const cardRef = useRef(null);
  const backRef = useRef(null);
  const [box] = useState(() => finalBox(lift.el.getBoundingClientRect()));
  const [settled, setSettled] = useState(false);
  const busy = useRef(true);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // The pocket's place on screen as transforms of the final box: in the sleeve, and slid out beside it.
  const poses = () => {
    const r = lift.el.getBoundingClientRect();
    const s = r.width / box.w;
    const x = r.left - box.x, y = r.top - box.y;
    return { inSleeve: tf(x, y, s), out: tf(x + lift.dir * r.width * 1.06, y - r.height * 0.04, s * 1.04) };
  };

  useLayoutEffect(() => {
    const card = cardRef.current;
    const { inSleeve, out } = poses();
    card.style.transform = inSleeve;
    if (reduce) {
      card.style.transform = tf(0, 0, 1);
      backRef.current.style.opacity = "1";
      busy.current = false; setSettled(true);
      return;
    }
    (async () => {
      await card.animate([{ transform: inSleeve, boxShadow: "0 0 0 rgba(0,0,0,0)" }, { transform: out, boxShadow: "0 10px 24px rgba(0,0,0,0.5)" }],
        { duration: SLIDE_MS, easing: "cubic-bezier(0.3, 0.0, 0.2, 1)", fill: "forwards" }).finished;
      backRef.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FLY_MS, fill: "forwards" });
      const mid = tf(0, 0, 1, 0, 0);
      await card.animate([
        { transform: out },
        { transform: out.replace(/rotateY\([^)]*\) rotateZ\([^)]*\)/, `rotateY(${-lift.dir * 22}deg) rotateZ(${-lift.dir * 5}deg)`), offset: 0.45 },
        { transform: mid },
      ], { duration: FLY_MS, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "forwards" }).finished;
      card.style.transform = mid;
      card.getAnimations().forEach((a) => a.cancel());
      busy.current = false; setSettled(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = async () => {
    if (busy.current) return;
    busy.current = true; setSettled(false);
    const card = cardRef.current;
    if (!reduce) {
      const { inSleeve, out } = poses(); // the page may have scrolled since it came out
      backRef.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FLY_MS, fill: "forwards" });
      await card.animate([
        { transform: tf(0, 0, 1) },
        { transform: tf(0, 0, 1).replace("rotateY(0deg) rotateZ(0deg)", `rotateY(${lift.dir * 20}deg) rotateZ(${-lift.dir * 4}deg)`), offset: 0.5 },
        { transform: out },
      ], { duration: FLY_MS, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" }).finished;
      await card.animate([{ transform: out }, { transform: inSleeve }], { duration: SLIDE_MS, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" }).finished;
    }
    onClose();
  };

  // Esc puts it back; the page underneath doesn't scroll while it's out.
  useEffect(() => {
    const key = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", key);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = was; };
  });

  const r = lift.slot.show;
  const missing = lift.slot.missing;
  const copies = lift.slot.rows;
  return createPortal(
    <div className="lift-layer" role="dialog" aria-modal="true" aria-label={r.name}>
      <div ref={backRef} className="lift-back" style={{ opacity: 0 }} onClick={close} />
      <div ref={cardRef} className="lift-card" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} onClick={close}>
        <CardThumb item={{ ...r, image: big(r.image), ...(missing ? { kind: "raw", sealedPromo: false } : {}) }} width={Math.round(box.w)} />
      </div>
      <div className={`lift-caption ${settled ? "on" : ""}`} style={{ top: box.y + box.h + 14 }}>
        <b className="lift-name">{r.name.replace(/\s*\(.*\)$/, "")}</b>
        <span className="small muted">{[r.setName, r.number ? `#${r.number}` : null].filter(Boolean).join(" · ")}</span>
        <div className="lift-copies">
          {missing ? (
            <span className="lift-copy"><span className="muted">Not owned</span>{showValues && r.value != null && <b>{money(r.value)} <small className="muted">Near Mint</small></b>}</span>
          ) : copies.map((c) => (
            <span key={c.id} className="lift-copy">
              {c.cell?.graded ? <span className="grade-pill"><b>{c.cell.main}</b>{c.cell.sub && <i>{c.cell.sub}</i>}</span> : <span>{c.cell?.main}</span>}
              {c.quantity > 1 && <span className="muted">×{c.quantity}</span>}
              {showValues && c.value != null && <b>{money(c.value)}</b>}
              {showValues && c.change30 != null && <span className={`sale-chg ${c.change30 > 0 ? "up" : c.change30 < 0 ? "down" : ""}`}>{c.change30 > 0 ? "▲" : c.change30 < 0 ? "▼" : "•"} {pct(c.change30)}</span>}
            </span>
          ))}
        </div>
        <div className="lift-links">
          <a href={r.links.ebaySold} target="_blank" rel="noopener noreferrer sponsored">eBay sold ↗</a>
          {r.links.tcgplayer && <a href={r.links.tcgplayer} target="_blank" rel="noopener noreferrer">TCGplayer ↗</a>}
          {copies.filter((c) => c.links?.cert).map((c) => <a key={c.id} href={c.links.cert} target="_blank" rel="noopener noreferrer">{c.grader} cert ↗</a>)}
          <button type="button" className="btn sm" onClick={close}>Put it back</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
