"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import CardThumb from "@/components/CardThumb";
import LiftedCard from "@/components/LiftedCard";
import { money, pct } from "@/lib/collection";

const PER_PAGE = 9; // a standard 9-pocket binder page
const FLIP_MS = 650;

/** "Copy link" with a label (the shared page's header). */
export function CopyLink({ text, className = "btn sm" }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { window.prompt("Copy this link:", text); return; }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  return (
    <button type="button" className={className} onClick={copy}>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
      </svg>
      {done ? "Copied ✓" : "Copy link"}
    </button>
  );
}

/**
 * One page: 9 pockets, a card in each (slabs, sealed promos and sealed product drawn as they are, all the same size),
 * then empty sleeves. A set binder's missing cards sit in their pockets greyed out, like the set page.
 */
function Page({ slots, side, onPick, picked, out }) {
  const pockets = Array.from({ length: PER_PAGE }, (_, i) => slots?.[i] || null);
  return (
    <div className={`bb-page ${side || ""}`}>
      {pockets.map((slot, i) => {
        if (!slot) return <span key={`e${i}`} className="bb-pocket empty" aria-hidden="true" />;
        const r = slot.show;
        return (
          <button key={slot.key} type="button" className={`bb-pocket ${slot.missing ? "missing" : ""} ${picked === slot.key ? "picked" : ""} ${out === slot.key ? "out" : ""}`}
            onClick={(e) => onPick?.(slot, e.currentTarget, side)}
            title={`${r.name}${slot.missing ? " · not owned" : r.cell?.main ? ` · ${r.cell.main}` : ""}`} aria-label={`${r.name}, ${slot.missing ? "not owned" : r.cell?.main || ""}. Show its details`}>
            <span className="bb-fit"><CardThumb item={slot.missing ? { ...r, kind: "raw", sealedPromo: false } : r} width={150} /></span>
            {r.quantity > 1 && <span className="qty-badge">×{r.quantity}</span>}
            {slot.missing && r.number && r.image && <span className="bb-missing-num">#{String(r.number).split("/")[0].replace(/^0+(?=\d)/, "")}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A shared collection as a binder you flip through (two 9-pocket pages side by side, one on phones), with the details
 * table below: the cards on the open pages, or all of them. Tap a card to find it in the table. Arrows, the keyboard
 * and swipes turn the pages; "Jump to page" goes straight there.
 */
export default function SaleBinder({ slots, showValues, owner = false }) {
  const pages = useMemo(() => {
    const out = [];
    for (let i = 0; i < slots.length; i += PER_PAGE) out.push(slots.slice(i, i + PER_PAGE));
    return out.length ? out : [[]];
  }, [slots]);
  const rows = useMemo(() => slots.flatMap((sl) => sl.rows), [slots]);
  const hasMissing = slots.some((sl) => sl.missing);
  const [hideMissing, setHideMissing] = useState(false);
  const [twoUp, setTwoUp] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 860px)");
    const on = () => setTwoUp(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const per = twoUp ? 2 : 1; // pages open at once
  const spreads = Math.max(1, Math.ceil(pages.length / per));
  const [spread, setSpread] = useState(0);
  const [flip, setFlip] = useState(null); // { dir, to } while a page turns
  const [picked, setPicked] = useState(null);
  const [scope, setScope] = useState("spread");
  const [q, setQ] = useState("");
  const [jump, setJump] = useState("1");
  const timer = useRef(null);
  useEffect(() => { setSpread((s) => Math.min(s, spreads - 1)); }, [spreads]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const first = spread * per; // the first open page
  const go = (to) => {
    const target = Math.max(0, Math.min(spreads - 1, to));
    if (target === spread || flip) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || Math.abs(target - spread) > 1) { setSpread(target); setJump(String(target * per + 1)); return; }
    setFlip({ dir: target > spread ? "next" : "prev", to: target });
    timer.current = setTimeout(() => { setSpread(target); setFlip(null); setJump(String(target * per + 1)); }, FLIP_MS);
  };

  // Keyboard (not while typing) and swipes turn the pages.
  useEffect(() => {
    const key = (e) => {
      if (lift || /input|textarea|select/i.test(e.target?.tagName || "")) return;
      if (e.key === "ArrowRight") go(spread + 1);
      if (e.key === "ArrowLeft") go(spread - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const touch = useRef(null);
  const onTouchStart = (e) => { touch.current = e.touches[0].clientX; };
  const onTouchEnd = (e) => {
    if (touch.current === null) return;
    const dx = e.changedTouches[0].clientX - touch.current;
    touch.current = null;
    if (Math.abs(dx) > 50) go(spread + (dx < 0 ? 1 : -1));
  };

  // What each side shows during a turn: the pages underneath are the destination's, the turning leaf carries the old
  // page on its front and the new one on its back.
  const pageAt = (i) => pages[i] || [];
  const to = flip ? flip.to * per : first;
  let left; let right; let leaf = null;
  if (twoUp) {
    left = pageAt(flip?.dir === "prev" ? to : first);
    right = pageAt(flip?.dir === "next" ? to + 1 : first + 1);
    if (flip?.dir === "next") leaf = { cls: "next", front: pageAt(first + 1), back: pageAt(to), frontSide: "right", backSide: "left" };
    if (flip?.dir === "prev") leaf = { cls: "prev", front: pageAt(first), back: pageAt(to + 1), frontSide: "left", backSide: "right" };
  } else {
    left = pageAt(flip ? to : first);
    if (flip) leaf = { cls: `single ${flip.dir}`, front: pageAt(first), back: null, frontSide: "", backSide: "" };
  }
  const lastPage = Math.min(pages.length, first + per);
  const pageLabel = per === 2 && lastPage > first + 1 ? `Pages ${first + 1}–${lastPage}` : `Page ${first + 1}`;

  // Tapping a card pulls it out of its sleeve to look at it up close (components/LiftedCard.js) and highlights it in
  // the table. Side-loading pages open toward the spine, so it slides out that way.
  const [lift, setLift] = useState(null);
  const onPick = (slot, pocket, side) => {
    setPicked(slot.key);
    setScope("spread");
    if (lift || flip) return;
    const el = pocket?.querySelector(".bb-fit > *");
    if (!el) return;
    setLift({ slot, el, dir: twoUp && side === "left" ? 1 : -1 });
  };
  const pickedIds = new Set((slots.find((sl) => sl.key === picked)?.rows || []).map((r) => r.id));

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const tableRows = (scope === "spread" ? pages.slice(first, first + per).flat().flatMap((sl) => sl.rows)
    : rows.filter((r) => words.every((w) => `${r.name} ${r.setName || ""} ${r.number || ""} ${r.cell?.main || ""}`.toLowerCase().includes(w))))
    .filter((r) => !(hideMissing && r.missing));

  const csv = () => {
    const esc = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const head = ["Card", "Set", "Number", "Grade / condition", "Cert", "Qty", ...(showValues ? ["Market value each", "30-day change"] : [])];
    const lines = rows.filter((r) => !r.missing).map((r) => [r.name, r.setName, r.number, [r.cell?.main, r.cell?.sub].filter(Boolean).join(" "), r.certNumber, r.quantity,
      ...(showValues ? [r.value ?? "", r.change30 === null ? "" : `${(r.change30 * 100).toFixed(1)}%`] : [])].map(esc).join(","));
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "collection.csv" });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <>
      <div className="bb-stage">
        <button type="button" className="bb-arrow prev" aria-label="Previous pages" disabled={spread === 0} onClick={() => go(spread - 1)}>‹</button>
        <div className={`bb-book ${twoUp ? "two" : "one"}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} aria-label={`${pageLabel} of ${pages.length}`}>
          <Page slots={left} side="left" onPick={onPick} picked={picked} out={lift?.slot.key} />
          {twoUp && <span className="bb-spine" aria-hidden="true" />}
          {twoUp && <Page slots={right} side="right" onPick={onPick} picked={picked} out={lift?.slot.key} />}
          {leaf && (
            <div className={`bb-leaf ${leaf.cls}`} style={{ animationDuration: `${FLIP_MS}ms` }} aria-hidden="true">
              <div className="bb-leaf-face front"><Page slots={leaf.front} side={leaf.frontSide} /></div>
              <div className="bb-leaf-face back">{leaf.back ? <Page slots={leaf.back} side={leaf.backSide} /> : <div className="bb-page blank" />}</div>
            </div>
          )}
        </div>
        <button type="button" className="bb-arrow next" aria-label="Next pages" disabled={spread >= spreads - 1} onClick={() => go(spread + 1)}>›</button>
      </div>

      {lift && <LiftedCard key={lift.slot.key} lift={lift} showValues={showValues} onClose={() => setLift(null)} />}
      <div className="bb-nav">
        <span>{pageLabel} of {pages.length}</span>
        <form className="bb-jump" onSubmit={(e) => { e.preventDefault(); const n = Math.round(Number(jump)); if (n >= 1) go(Math.floor((Math.min(n, pages.length) - 1) / per)); }}>
          <label htmlFor="bb-jump">Jump to page</label>
          <input id="bb-jump" type="number" min="1" max={pages.length} inputMode="numeric" value={jump} onChange={(e) => setJump(e.target.value)} />
          <button type="submit" className="btn sm" aria-label="Go to page">→</button>
        </form>
      </div>

      <section className="sale-table-wrap">
        <div className="sale-table-head">
          <h2>{scope === "spread" ? "Cards on these pages" : "All cards"}</h2>
          <div className="sale-table-tools">
            {hasMissing && (
              <label className="check small sale-hide-missing"><input type="checkbox" checked={hideMissing} onChange={(e) => setHideMissing(e.target.checked)} /> Hide missing</label>
            )}
            {scope === "all" && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, set or grade" aria-label="Search the cards" />}
            <div className="seg" role="group" aria-label="Which cards">
              <button type="button" className={scope === "spread" ? "on" : ""} onClick={() => setScope("spread")}>{twoUp ? "Current spread" : "This page"}</button>
              <button type="button" className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>All cards</button>
            </div>
            <button type="button" className="btn sm" onClick={csv} title="Download every card as a spreadsheet">⬇ CSV</button>
          </div>
        </div>
        <div className="sale-table" role="table" aria-label="Card details">
          <div className="sale-tr sale-th" role="row">
            <span role="columnheader">Card</span><span role="columnheader">Set</span><span role="columnheader">Card no.</span>
            <span role="columnheader">Grade / Condition</span><span role="columnheader">Qty</span>
            {showValues && <><span role="columnheader">Market value</span><span role="columnheader">30D change</span></>}
            <span role="columnheader">Check it</span>
          </div>
          {tableRows.map((r) => (
            <div key={r.id} id={`sale-row-${r.id}`} className={`sale-tr ${pickedIds.has(r.id) ? "picked" : ""} ${r.missing ? "missing" : ""} ${showValues ? "" : "no-values"}`} role="row">
              <span className="sale-card" role="cell"><CardThumb item={r.missing ? { ...r, kind: "raw" } : r} width={34} />
                {owner && !r.missing ? <Link href={`/app/cards/${encodeURIComponent(r.productId)}`}><b>{r.name.replace(/\s*\(.*\)$/, "")}</b></Link> : <b>{r.name.replace(/\s*\(.*\)$/, "")}</b>}</span>
              <span role="cell" data-label="Set">{r.setName || "—"}</span>
              <span role="cell" data-label="Card no.">{r.number || "—"}</span>
              <span role="cell" data-label="Grade / Condition">
                {r.cell?.graded ? <span className="grade-pill"><b>{r.cell.main}</b>{r.cell.sub && <i>{r.cell.sub}</i>}</span> : <>{r.cell?.main}{r.cell?.sub ? <span className="muted"> · {r.cell.sub}</span> : null}</>}
                {r.certNumber && <span className="small muted sale-cert">Cert {r.certNumber}</span>}
              </span>
              <span role="cell" data-label="Qty">{r.missing ? "—" : r.quantity}</span>
              {showValues && (
                <>
                  <span role="cell" data-label="Market value" className={`sale-value ${r.own ? "own-value" : ""}`} title={r.own ? "The seller's own value: no market price for this one" : undefined}>
                    {money(r.value)}{r.own && <small> seller&apos;s value</small>}
                  </span>
                  <span role="cell" data-label="30D change" className={`sale-chg ${r.change30 > 0 ? "up" : r.change30 < 0 ? "down" : ""}`}>
                    {r.change30 === null ? "—" : `${r.change30 > 0 ? "▲" : r.change30 < 0 ? "▼" : "•"} ${pct(r.change30)}`}
                  </span>
                </>
              )}
              <span role="cell" data-label="Check it" className="sale-checks">
                <a href={r.links.ebaySold} target="_blank" rel="noopener noreferrer sponsored" title="Recent eBay sales of this card">eBay sold ↗</a>
                {r.links.tcgplayer && <a href={r.links.tcgplayer} target="_blank" rel="noopener noreferrer" title="This card on TCGplayer">TCGplayer ↗</a>}
                {r.links.cert && <a href={r.links.cert} target="_blank" rel="noopener noreferrer" title={`Look up this ${r.grader} cert`}>Cert ↗</a>}
              </span>
            </div>
          ))}
          {!tableRows.length && <div className="sale-tr empty">No cards match.</div>}
        </div>
      </section>
    </>
  );
}
