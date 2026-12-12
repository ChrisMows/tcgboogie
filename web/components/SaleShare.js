"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { shareForSale, stopSaleShare } from "@/app/app/collection/actions";
import { money } from "@/lib/collection";

/**
 * "For sale" link settings for the whole collection (binderId null) or one binder: switch the private link on, set an
 * asking price (a fixed amount or a percent of market), a note for the buyer and whether per-card values show, then
 * copy or open the link. Switching it off stops the link at once; switching it on again makes a new one.
 * share: the saved row, or null when it's off. value: today's market value of what the link shows.
 */
export default function SaleShare({ binderId = null, name, share, value, onClose }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState(share?.askingPct ? "pct" : share?.askingPrice ? "fixed" : "none");
  const [price, setPrice] = useState(share?.askingPrice ?? "");
  const [pct, setPct] = useState(share?.askingPct ?? 85);
  const [title, setTitle] = useState(share?.title || "");
  const [note, setNote] = useState(share?.note || "");
  const [showValues, setShowValues] = useState(share ? share.showValues !== false : true);
  const [origin, setOrigin] = useState("https://tcgboogie.com");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = share ? `${origin}/binder/${share.token}` : null;

  const input = () => ({ title, note, showValues, askingMode: mode === "pct" ? "pct" : "fixed", askingPrice: mode === "fixed" ? price : "", askingPct: mode === "pct" ? pct : "" });
  const save = () => start(async () => {
    setError("");
    const r = await shareForSale(binderId, input());
    if (!r?.ok) { setError(r?.error || "That didn't save. Please try again."); return; }
    router.refresh();
  });
  const stop = () => share && window.confirm("Turn this link off? Anyone who has it won't be able to open it any more.") && start(async () => {
    await stopSaleShare(share.id);
    router.refresh();
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the link is on screen to copy by hand */ }
  };
  const pctValue = Number(pct) > 0 ? Math.round(value * Number(pct)) / 100 : null;

  return (
    <div className="sale-share" role="dialog" aria-label={`Share ${name} for sale`}>
      <div className="sale-share-head">
        <div>
          <b>Share {name} for sale</b>
          <p className="small muted">A private link a buyer can flip through like a binder, with every card&apos;s value and where it comes from. Never what you paid, your notes or your email.</p>
        </div>
        {onClose && <button type="button" className="own-pop-close" aria-label="Close" onClick={onClose}>✕</button>}
      </div>

      {share && (
        <div className="sale-share-link">
          <input type="text" readOnly value={url} aria-label="Sale link" onFocus={(e) => e.target.select()} />
          <button type="button" className="btn sm primary" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
          <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">View</a>
        </div>
      )}
      {share && <p className="small muted">{share.views ? `Opened ${share.views} time${share.views === 1 ? "" : "s"} by others.` : "Nobody has opened it yet."}</p>}

      <div className="form-grid sale-share-form">
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="field" htmlFor={`sale-title-${binderId ?? "all"}`}>Heading buyers see</label>
          <input id={`sale-title-${binderId ?? "all"}`} type="text" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={name} />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          <span className="field">Asking price</span>
          <div className="seg" role="group" aria-label="Asking price">
            <button type="button" className={mode === "none" ? "on" : ""} onClick={() => setMode("none")}>None</button>
            <button type="button" className={mode === "fixed" ? "on" : ""} onClick={() => setMode("fixed")}>Fixed price</button>
            <button type="button" className={mode === "pct" ? "on" : ""} onClick={() => setMode("pct")}>% of market</button>
          </div>
        </div>
        {mode === "fixed" && (
          <div>
            <label className="field" htmlFor={`sale-price-${binderId ?? "all"}`}>Price for everything</label>
            <input id={`sale-price-${binderId ?? "all"}`} type="number" min="0" step="0.01" inputMode="decimal" placeholder="$" value={price} onChange={(e) => setPrice(e.target.value)} />
            <span className="hint">Market value today: {money(value)}</span>
          </div>
        )}
        {mode === "pct" && (
          <div>
            <label className="field" htmlFor={`sale-pct-${binderId ?? "all"}`}>Percent of market</label>
            <input id={`sale-pct-${binderId ?? "all"}`} type="number" min="1" max="200" step="1" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} />
            <span className="hint">{pctValue !== null ? `${money(pctValue)} today, and it follows the market.` : ""}</span>
          </div>
        )}
        <div style={{ gridColumn: "1 / -1" }}>
          <label className="field" htmlFor={`sale-note-${binderId ?? "all"}`}>Note for the buyer</label>
          <textarea id={`sale-note-${binderId ?? "all"}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Prices firm. Local pickup or shipped insured." />
        </div>
        <label className="check" style={{ gridColumn: "1 / -1" }}>
          <input type="checkbox" checked={showValues} onChange={(e) => setShowValues(e.target.checked)} />
          <span>Show each card&apos;s market value</span>
        </label>
      </div>

      {error && <p className="err">{error}</p>}
      <div className="sale-share-actions">
        {share && <button type="button" className="btn sm danger" disabled={pending} onClick={stop}>Turn link off</button>}
        <button type="button" className="btn sm primary" disabled={pending} onClick={save}>{share ? "Save changes" : "Create link"}</button>
      </div>
    </div>
  );
}
