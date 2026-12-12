"use client";

import { useEffect, useRef, useState } from "react";
import { pregradeStatus, startPregrade } from "@/app/app/pregrade/actions";

// Pre-grade (lib/pregrade.js): the front and back of one card, each with an optional tilted shot for the surface
// (2 to 4 photos), then the grade. Photos are shrunk in the browser before upload (long edge 3000 px, JPEG).
const SLOTS = {
  front: { label: "Front", hint: "Straight on" },
  back: { label: "Back", hint: "Straight on" },
  frontAngle: { label: "Front, tilted", hint: "Tilt it so the light shows scratches" },
  backAngle: { label: "Back, tilted", hint: "Tilt it so the light shows scratches" },
};
const NAMES = [[9.5, "Gem Mint"], [9, "Mint"], [8, "Near Mint–Mint"], [7, "Near Mint"], [6, "Excellent–Mint"], [5, "Excellent"], [4, "Very Good–Excellent"], [3, "Very Good"], [2, "Good"], [0, "Poor"]];
const nameFor = (g) => NAMES.find(([min]) => g >= min)[1];
const tone = (g) => (g >= 9 ? "good" : g >= 7 ? "ok" : "bad");
const STEPS = ["Measuring centering", "Checking each corner", "Checking the edges", "Examining the surface", "Working out the grade"];

async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
  } catch { return file; }
}

function Slot({ k, photo, onPick, onClear, small }) {
  const ref = useRef(null);
  const s = SLOTS[k];
  return (
    <div className={`pg-slot${small ? " small" : ""}${photo ? " has" : ""}`}>
      <button type="button" className="pg-shot" onClick={() => ref.current?.click()} aria-label={photo ? `Retake ${s.label.toLowerCase()}` : `Add ${s.label.toLowerCase()} photo`}>
        {photo ? <img src={photo.url} alt="" /> : <span className="pg-shot-empty"><span className="pg-plus" aria-hidden="true">+</span><b>{s.label}</b><span>{s.hint}</span></span>}
      </button>
      {photo && <button type="button" className="pg-clear" onClick={onClear} aria-label={`Remove ${s.label.toLowerCase()} photo`}>×</button>}
      <input ref={ref} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
    </div>
  );
}

function Photo({ p, side, centering, defects, active }) {
  if (!p) return null;
  const marks = defects.map((d, i) => ({ ...d, n: i + 1 })).filter((d) => d.photo === side);
  const tick = Math.max(p.width, p.height) * 0.012;
  return (
    <svg className="pg-photo" viewBox={`0 0 ${p.width} ${p.height}`} role="img" aria-label={`${side} photo with findings marked`}>
      <image href={p.src} width={p.width} height={p.height} />
      {(centering?.points || []).map((pt, i) => pt.axis === "x" ? (
        <g key={i} className="pg-tick"><line x1={pt.outer} x2={pt.inner} y1={pt.at} y2={pt.at} /></g>
      ) : (
        <g key={i} className="pg-tick"><line y1={pt.outer} y2={pt.inner} x1={pt.at} x2={pt.at} /></g>
      ))}
      {marks.map((d) => (
        <g key={d.n} className={`pg-pin ${d.severity}${active === d.n ? " on" : ""}`}>
          <circle cx={d.x} cy={d.y} r={tick * 2.2} />
          <text x={d.x} y={d.y} dy="0.35em" fontSize={tick * 2.4}>{d.n}</text>
        </g>
      ))}
    </svg>
  );
}

function Result({ r, onAgain }) {
  const [side, setSide] = useState("front");
  const [active, setActive] = useState(null);
  const sides = ["front", "frontAngle", "back", "backAngle"].filter((k) => r.photos[k]);
  const subs = [["centering", "Centering"], ["corners", "Corners"], ["edges", "Edges"], ["surface", "Surface"]];
  const cen = (c) => (c ? `${c.lr[0]}/${c.lr[1]} left–right · ${c.tb[0]}/${c.tb[1]} top–bottom` : "Couldn't measure");
  return (
    <div className="pg-result">
      <div className="panel pg-score">
        <div className={`pg-grade ${tone(r.grade)}`}>
          <b>{r.grade.toFixed(1)}</b>
          <span>{nameFor(r.grade)}</span>
        </div>
        <div className="pg-score-side">
          {r.cardName && <div className="pg-card-name">{r.cardName}</div>}
          <ul className="pg-subs">
            {subs.map(([k, label]) => (
              <li key={k}>
                <span>{label}</span>
                <span className="pg-bar"><i className={tone(r.subgrades[k] ?? 0)} style={{ width: `${((r.subgrades[k] ?? 0) / 10) * 100}%` }} /></span>
                <b>{r.subgrades[k] == null ? "–" : r.subgrades[k].toFixed(1)}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {r.summary && <p className="pg-summary">{r.summary}</p>}

      <div className="panel pg-centering">
        <h3>Centering</h3>
        <dl>
          <dt>Front</dt><dd>{cen(r.centering.front)}{r.centering.front && !r.centering.front.measured ? " (estimated)" : ""}</dd>
          <dt>Back</dt><dd>{cen(r.centering.back)}{r.centering.back && !r.centering.back.measured ? " (estimated)" : ""}</dd>
        </dl>
      </div>

      <div className="panel pg-evidence">
        <div className="seg pg-side-seg" role="tablist">
          {sides.map((k) => <button key={k} type="button" role="tab" aria-selected={side === k} className={side === k ? "on" : ""} onClick={() => setSide(k)}>{SLOTS[k].label}</button>)}
        </div>
        <Photo p={r.photos[side]} side={side} centering={side === "front" || side === "back" ? r.centering[side] : null} defects={r.defects} active={active} />
        {r.defects.length ? (
          <ol className="pg-defects">
            {r.defects.map((d, i) => (
              <li key={i} className={active === i + 1 ? "on" : ""}>
                <button type="button" onClick={() => { setActive(i + 1); if (d.photo) setSide(d.photo); }}>
                  <span className={`pg-dot ${d.severity}`}>{i + 1}</span>
                  <span><b>{d.where}</b> · {d.kind} ({d.severity}). {d.note}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : <p className="muted small">No defects found in these photos.</p>}
      </div>

      <p className="small muted pg-fine">
        An estimate from your photos, not a grade from PSA, CGC or BGS. Photo quality: {r.photoQuality}.
        {r.slabbed ? " This card is already slabbed; scratches on the plastic were ignored." : ""}
        {r.left != null ? ` ${r.left} pre-grade${r.left === 1 ? "" : "s"} left this month.` : ""}
      </p>
      <button type="button" className="btn primary" onClick={onAgain}>Grade another card</button>
    </div>
  );
}

export default function PreGrade({ ready, left }) {
  const [photos, setPhotos] = useState({});
  const [angles, setAngles] = useState({ front: false, back: false });
  const [phase, setPhase] = useState("pick"); // pick | running | done
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [step, setStep] = useState(0);
  const job = useRef(null);

  useEffect(() => () => Object.values(photos).forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "running") return;
    const tick = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 14000);
    let stop = false;
    const poll = async () => {
      if (stop) return;
      const s = await pregradeStatus(job.current).catch(() => null);
      if (stop) return;
      if (s && s.status !== "running") {
        if (s.result?.ok) { setResult(s.result); setPhase("done"); window.scrollTo({ top: 0, behavior: "smooth" }); }
        else { setError(s.result?.error || "Something went wrong. Try again."); setPhase("pick"); }
        return;
      }
      setTimeout(poll, 4000);
    };
    setTimeout(poll, 5000);
    return () => { stop = true; clearInterval(tick); };
  }, [phase]);

  const pick = (k) => async (file) => {
    const blob = await shrink(file);
    setPhotos((p) => { if (p[k]) URL.revokeObjectURL(p[k].url); return { ...p, [k]: { blob, url: URL.createObjectURL(blob) } }; });
    setError("");
  };
  const clear = (k) => () => setPhotos((p) => { if (p[k]) URL.revokeObjectURL(p[k].url); const n = { ...p }; delete n[k]; return n; });
  const toggleAngle = (side) => {
    if (angles[side]) clear(`${side}Angle`)();
    setAngles((a) => ({ ...a, [side]: !a[side] }));
  };

  const go = async () => {
    setError("");
    const fd = new FormData();
    for (const [k, p] of Object.entries(photos)) fd.append(k, p.blob, `${k}.jpg`);
    setPhase("running"); setStep(0);
    const r = await startPregrade(fd).catch(() => ({ ok: false, error: "Couldn't send the photos. Check your connection and try again." }));
    if (!r.ok) { setError(r.error); setPhase("pick"); return; }
    job.current = r.id;
  };

  const again = () => { Object.values(photos).forEach((p) => URL.revokeObjectURL(p.url)); setPhotos({}); setAngles({ front: false, back: false }); setResult(null); setPhase("pick"); };

  if (phase === "done" && result) return <Result r={result} onAgain={again} />;
  if (phase === "running") {
    return (
      <div className="panel pg-running" aria-live="polite">
        <div className="pg-spinner" aria-hidden="true" />
        <b>{STEPS[step]}…</b>
        <p className="muted small">This takes a minute or two. You can keep this page open while you wait.</p>
      </div>
    );
  }
  const ok = photos.front && photos.back;
  return (
    <div className="pg-pick">
      <p className="pg-tip">Lay the card flat on a plain, dark surface. Fill the frame with it, in good light, without glare.</p>
      <div className="pg-sides">
        {["front", "back"].map((side) => (
          <div key={side} className="pg-side">
            <Slot k={side} photo={photos[side]} onPick={pick(side)} onClear={clear(side)} />
            {angles[side] ? (
              <Slot k={`${side}Angle`} photo={photos[`${side}Angle`]} onPick={pick(`${side}Angle`)} onClear={() => toggleAngle(side)} small />
            ) : (
              <button type="button" className="pg-add-angle" onClick={() => toggleAngle(side)}>+ Tilted shot <span>(optional)</span></button>
            )}
          </div>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="btn primary pg-go" disabled={!ok || !ready} onClick={go}>Grade my card</button>
      <p className="small muted pg-left">
        {!ready ? "Pre-grade isn't switched on here yet." : left != null ? `${left} left this month.` : ""}
      </p>
    </div>
  );
}
