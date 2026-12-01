"use client";

import { useEffect, useRef, useState } from "react";
import CardThumb from "@/components/CardThumb";
import { CardBack, SlabBack } from "@/components/CardBack";

// TCGplayer's square product pictures come in bigger sizes: the viewer asks for the 1000px one.
const big = (src) => String(src || "").replace(/_(in_\d+x\d+|\d+w)\.jpg$/, "_in_1000x1000.jpg");

/**
 * Tap a card's picture to hold it: the card fills the screen and turns in 3D. Drag (or swipe) to spin it with momentum,
 * flip it over to see the back, and on phones tilt the phone to tilt the card. A glare and a holo sheen follow the
 * angle. When you let go it settles face up (or face down, if you left it mostly flipped).
 */
export default function CardViewer3D({ image, name, slab = null, back = "ours", children }) {
  const [open, setOpen] = useState(false);
  const [rot, setRot] = useState({ x: 0, y: 0 });
  // The raw card's box takes the picture's own proportions, so the whole card shows, border and all.
  const [ratio, setRatio] = useState(null);
  const s = useRef({ x: 0, y: 0, vx: 0, vy: 0, drag: null, tilt: { x: 0, y: 0 }, raf: 0, last: 0 });

  // The physics loop: momentum while spinning, then a spring back to face up or face down, plus the phone's tilt.
  useEffect(() => {
    if (!open) return;
    const st = s.current;
    st.x = -8; st.y = -24; st.vx = 0; st.vy = 140; // a little spin as it opens
    st.last = performance.now();
    const frame = (now) => {
      // Small fixed steps for the time that really passed, so a slow phone or a dropped frame never runs in slow motion.
      let left = Math.min(0.12, (now - st.last) / 1000); st.last = now;
      while (left > 0 && !st.drag) {
        const dt = Math.min(1 / 240, left); left -= dt;
        st.y += st.vy * dt; st.x += st.vx * dt;
        st.vy *= Math.pow(0.08, dt); st.vx *= Math.pow(0.08, dt); // momentum fades
        if (Math.abs(st.vy) < 60 && Math.abs(st.vx) < 60) {
          const restY = Math.round(st.y / 180) * 180; // face up or face down, whichever is nearer
          st.vy += (restY - st.y) * 30 * dt - st.vy * 7 * dt;
          st.vx += (0 - st.x) * 30 * dt - st.vx * 7 * dt;
        }
      }
      setRot({ x: st.x + st.tilt.x, y: st.y + st.tilt.y });
      st.raf = requestAnimationFrame(frame);
    };
    st.raf = requestAnimationFrame(frame);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { cancelAnimationFrame(st.raf); window.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [open]);

  // Phones: tilt the phone, tilt the card (a gentle amount, on top of any spin).
  useEffect(() => {
    if (!open) return;
    const st = s.current;
    let base = null;
    const onTilt = (e) => {
      if (e.beta == null || e.gamma == null) return;
      base ||= { b: e.beta, g: e.gamma };
      st.tilt = { x: Math.max(-25, Math.min(25, -(e.beta - base.b) * 0.6)), y: Math.max(-25, Math.min(25, (e.gamma - base.g) * 0.8)) };
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => { window.removeEventListener("deviceorientation", onTilt); st.tilt = { x: 0, y: 0 }; };
  }, [open]);

  const openViewer = async () => {
    // iPhones ask permission for motion before the page can read the tilt; asked from this tap.
    try { if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch { /* no tilt, drag still works */ }
    setOpen(true);
  };

  const onDown = (e) => {
    const st = s.current;
    st.drag = { x: e.clientX, y: e.clientY, sx: st.x, sy: st.y, t: performance.now(), lx: e.clientX, ly: e.clientY, moved: false };
    st.vx = 0; st.vy = 0;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    const st = s.current, d = st.drag;
    if (!d) return;
    const now = performance.now(), dt = Math.max(1, now - d.t) / 1000;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
    st.y = d.sy + (e.clientX - d.x) * 0.6;
    st.x = Math.max(-60, Math.min(60, d.sx - (e.clientY - d.y) * 0.4));
    st.vy = 0.8 * ((e.clientX - d.lx) * 0.6) / dt + 0.2 * st.vy;
    st.vx = 0.8 * (-(e.clientY - d.ly) * 0.4) / dt + 0.2 * st.vx;
    d.t = now; d.lx = e.clientX; d.ly = e.clientY;
  };
  const onUp = () => { s.current.drag = null; };

  // Light and holo follow the angle: which way the card faces sets where the glare sits.
  const ny = ((rot.y % 360) + 540) % 360 - 180; // -180..180
  const facing = Math.abs(ny) <= 90;
  const gx = 50 + (facing ? ny : ny > 0 ? ny - 180 : ny + 180) * 1.1;
  const gy = 50 - rot.x * 1.4;
  const shine = Math.min(1, (Math.abs(facing ? ny : 180 - Math.abs(ny)) + Math.abs(rot.x)) / 40);

  return (
    <>
      <button type="button" className="cv-open" onClick={openViewer} aria-label={`Hold ${name} in 3D`} title="Tap to hold the card in 3D">
        {children}
        <span className="cv-hint" aria-hidden="true">3D</span>
      </button>
      {open && (
        <div className="cv-backdrop" role="dialog" aria-label={`${name}, in 3D`} onPointerDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <button type="button" className="cv-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          <div className="cv-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <div className={`cv-card ${slab ? "cv-slab" : ""}`} style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`, ...(!slab && ratio ? { aspectRatio: ratio } : null) }}>
              <div className="cv-face cv-front">
                {/* A slab: the same slab drawing as everywhere else, full size, with the card's big picture inside. */}
                {slab ? <CardThumb item={{ ...slab, image: big(slab.image || image) }} width="100%" />
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img src={big(image)} alt={name} draggable={false}
                      onLoad={(e) => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w && h) setRatio(w / h); }}
                      onError={(e) => { if (e.currentTarget.src !== image) e.currentTarget.src = image; }} />}
                <span className="cv-holo" style={{ backgroundPosition: `${gx}% ${gy}%`, opacity: 0.18 + shine * 0.45 }} />
                <span className="cv-glare" style={{ background: `radial-gradient(circle at ${gx}% ${gy}%, rgba(255,255,255,0.55), rgba(255,255,255,0) 55%)`, opacity: 0.35 + shine * 0.4 }} />
              </div>
              {/* The back: the slab turned over (label back, cert, the card back through the case), or the card back for its game. */}
              <div className="cv-face cv-back">{slab ? <SlabBack item={slab} back={back} /> : <CardBack back={back} />}</div>
            </div>
          </div>
          <p className="cv-tip">Drag to spin it{typeof window !== "undefined" && "ontouchstart" in window ? ", tilt your phone" : ""} · tap outside to close</p>
        </div>
      )}
    </>
  );
}
