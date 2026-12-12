"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import ItemForm from "@/components/ItemForm";
import { bringIntoView } from "@/lib/bring-into-view";
import { useToast } from "@/components/Toast";
import {
  changeQuantity, editItem, moveItemsToCollection, moveToCollection, removeItem, removeItems, setItemsBinder, setItemsGrading, watchProduct,
} from "@/app/app/collection/actions";
import { GRADING_BINDER, KINDS, SORTS, canGrade, isOwnValue, itemLabel, itemMove, money, pct, unitValue } from "@/lib/collection";
import { rangeLabel, useChartRange } from "@/lib/chart-range";
import { rarityCodes } from "@/lib/rarity";

const short = (name) => name.replace(/\s*\(.*\)$/, "");

/** A card's price change over the range picked on the value chart (lib/chart-range.js), e.g. "▲ 2.1% 7D". */
const changeFor = (it, range) => (it.changes ? it.changes[range ?? 0] ?? null : range === 7 ? it.change7 : null);
function Change({ it }) {
  const range = useChartRange();
  const v = changeFor(it, range);
  if (v === null || v === undefined || range === 1) return null; // on 1D, DayChange already says it
  const flat = Math.abs(v) < 0.005;
  return (
    <span className={`chg ${flat ? "" : v > 0 ? "up" : "down"}`} title={`Price change, ${rangeLabel(range) === "All" ? "all the history we have" : `last ${rangeLabel(range)}`}`}>
      {flat ? "•" : v > 0 ? "▲" : "▼"} {pct(Math.abs(v)).replace("+", "")} <span className="chg-range">{rangeLabel(range)}</span>
    </span>
  );
}

/** A line's move over the last day in dollars and percent, e.g. "▼ $180.00 (-17.1%) 1D": whatever range the chart is on. */
function DayChange({ it, quantity }) {
  const m = itemMove(it, 1, quantity);
  if (!m) return null;
  const flat = Math.abs(m.dollars) < 0.005;
  return (
    <div className={`chg-day sensitive ${flat ? "" : m.dollars > 0 ? "up" : "down"}`} title="Price change over the last day">
      {flat ? "•" : m.dollars > 0 ? "▲" : "▼"} {money(Math.abs(m.dollars))} ({pct(m.pct)}) <span className="chg-range">1D</span>
    </div>
  );
}

const PEEK_KEY = "tcg-stack-peek";
/** Two cards fanned behind each other: the badge is a stack you can open. */
const StackIcon = () => (
  <svg className="stack-icon" viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="1.5" width="8" height="11" rx="1.5" /><path d="M3 4.5v9a1.5 1.5 0 0 0 1.5 1.5H10" />
  </svg>
);

/**
 * The ×3 badge on a grid tile: the tile shows one card's value, and tapping the badge (or hovering it) slides it open to
 * what the whole stack is worth, "×3 = $45.00". Outside the tile's link, so the tap doesn't open the card page.
 */
function StackBadge({ it, peek }) {
  const [open, setOpen] = useState(false);
  const v = unitValue(it);
  const total = v !== null ? money(v * it.quantity) : null;
  // Once per device, the first stack's badge opens by itself for a moment, so members learn the total is in there.
  useEffect(() => {
    if (!peek || !total) return undefined;
    try { if (localStorage.getItem(PEEK_KEY)) return undefined; } catch { return undefined; }
    // Remembered when it opens (not before), so a re-run of this effect can't use up the one peek.
    const t1 = setTimeout(() => { setOpen(true); try { localStorage.setItem(PEEK_KEY, "1"); } catch {} }, 900);
    const t2 = setTimeout(() => setOpen(false), 4200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [peek, total]);
  return (
    <button type="button" className={`qty-badge stack-badge ${open ? "open" : ""}`} onClick={() => total && setOpen((o) => !o)}
      aria-expanded={total ? open : undefined} aria-label={total ? `${it.quantity} copies, worth ${total} together` : `${it.quantity} copies`}
      title={total ? `All ${it.quantity} together` : undefined}>
      <StackIcon />×{it.quantity}{total && <span className="stack-total sensitive"> = {total}</span>}
      {total && <span className="stack-caret" aria-hidden="true">›</span>}
    </button>
  );
}

/** A small lime slab on a tile marked "Selected for grading" (the card page's grading icon, components/GradingButton.js). */
const GradingMark = () => (
  <span className="grading-mark" title={`In your ${GRADING_BINDER.name} binder`} aria-label={`In your ${GRADING_BINDER.name} binder`} role="img">
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="2.5" width="14" height="19" rx="2" /><path d="M5 7.5h14" /><path d="m9 13.5 2 2 4-4" />
    </svg>
  </span>
);

function WatchButton({ item, watched, onWatch, pending }) {
  return watched ? (
    <Link href="/app/watches" className="btn sm" title="You have a price alert for this card">🔔 Alert set</Link>
  ) : (
    <button type="button" className="btn sm" disabled={pending} onClick={() => onWatch(item)}
      title={item.list === "owned" ? "Alert me when it's worth 15% more (time to sell)" : "Alert me when the price drops"}>
      🔔 {item.list === "owned" ? "Sell alert" : "Price alert"}
    </button>
  );
}

export default function CollectionView({ items, binders, products, watched: watchedIds, tab, isDemo, initialBinder = "all", hideBinder = false, empty = null, gradeTable = null, viewKey = "tcg-coll-view", defaultView = "grid", searchLabel = null }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [binder, setBinder] = useState(initialBinder);
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("value");
  const [view, setView] = useState(defaultView);
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const [watched, setWatched] = useState(new Set(watchedIds));
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const wishlist = tab === "wishlist";
  const range = useChartRange(); // the value chart's range: the % changes and the Change sort follow it

  useEffect(() => {
    try { const v = localStorage.getItem(viewKey); if (v === "list" || v === "grid") setView(v); } catch {}
  }, []);
  const pickView = (v) => { setView(v); try { localStorage.setItem(viewKey, v); } catch {} };
  // The ⋯ menu on a grade table row (gradeTable): which row's is open. Closes on a click anywhere else or Esc.
  const [menu, setMenu] = useState(null);
  // An Edit form or a ⋯ menu just opened under a row: show all of it, clear of the header and the phone tab bar.
  useEffect(() => { if (editing) bringIntoView(document.querySelector(`[data-edit="${editing}"]`)); }, [editing]);
  useEffect(() => { if (menu) bringIntoView(document.querySelector(".gs-menu-pop")); }, [menu]);
  useEffect(() => {
    if (menu === null) return undefined;
    const close = (e) => { if (e.type === "keydown" ? e.key === "Escape" : !e.target.closest?.(".gs-menu")) setMenu(null); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    // Name, set, number, condition or grade, and rarity: its name ("special illustration") or code ("sir", "rr").
    const matches = (it) => {
      const rarity = products[it.productId]?.rarity || "";
      const text = `${it.name} ${it.setName} ${it.number || ""} ${itemLabel(it)} ${rarity}`.toLowerCase();
      const codes = rarityCodes(rarity);
      return words.every((w) => text.includes(w) || codes.includes(w));
    };
    const list = items.filter((it) =>
      (binder === "all" || (binder === GRADING_BINDER.id ? it.forGrading : binder === "none" ? !it.binderId : it.binderId === Number(binder)))
      && (kind === "all" || it.kind === kind)
      && matches(it));
    // Value sorts by what the view shows: one card's value on grid tiles, the whole line's value in the list.
    const total = (it) => (unitValue(it) ?? 0) * (view === "list" && !wishlist ? it.quantity : 1);
    const gain = (it) => (it.purchasePrice !== null && it.purchasePrice !== undefined && unitValue(it) !== null ? (unitValue(it) - it.purchasePrice) * it.quantity : -Infinity);
    const by = {
      value: (a, b) => total(b) - total(a),
      gain: (a, b) => gain(b) - gain(a),
      change: (a, b) => (changeFor(b, range) ?? -Infinity) - (changeFor(a, range) ?? -Infinity),
      name: (a, b) => a.name.localeCompare(b.name),
      added: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
    };
    return [...list].sort(by[sort] || by.value);
  }, [items, products, q, binder, kind, sort, range, view, wishlist]);

  const firstStack = wishlist ? null : shown.find((it) => it.quantity > 1)?.id;
  const act = (fn, msg) => start(async () => { const r = await fn(); if (r?.ok === false && r.error) show(r.error, null, "bad"); else if (msg) show(msg); router.refresh(); });

  function watch(it) {
    start(async () => {
      // Cards you own: tell me when to sell. Wishlist cards: tell me when to buy.
      const selling = it.list === "owned";
      const r = await watchProduct(it.productId, selling ? { mode: "above" } : {});
      if (!r.ok) return show(r.error, r.limit ? { href: "/app/premium", label: "See Premium" } : null, "bad");
      setWatched((s) => new Set(s).add(it.productId));
      show(r.already ? "You already have an alert for this one."
        : `${selling ? "Selling" : "Buying"} alert set for ${short(it.name)} · at ${money(r.target)} or ${selling ? "more" : "less"}`,
        { href: "/app/watches", label: "Adjust" });
      router.refresh();
    });
  }

  function save(id, input) {
    start(async () => {
      const r = await editItem(id, input);
      if (!r.ok) return setErrors(r.errors || {});
      setErrors({}); setEditing(null); show("Saved.");
      router.refresh();
    });
  }

  // ---------- select mode: press and hold any card (~0.5 s, finger or mouse) to pick several, then act on them all ----------
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [panel, setPanel] = useState(null); // null | "binder" | "delete"
  const [newBinder, setNewBinder] = useState("");
  const press = useRef({ timer: null, x: 0, y: 0, fired: false });
  const chosen = shown.filter((it) => sel.has(it.id)); // only what's on screen now (filters may hide some picked earlier)
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const enterSelect = (id) => {
    setSelecting(true); setEditing(null); setPanel(null);
    if (id !== undefined) setSel((s) => new Set(s).add(id));
  };
  const leaveSelect = () => { setSelecting(false); setSel(new Set()); setPanel(null); setNewBinder(""); };
  useEffect(() => {
    if (!selecting) return undefined;
    document.body.classList.add("coll-selecting"); // the floating Boogie Bot button steps aside for the bar
    const onKey = (e) => { if (e.key === "Escape") leaveSelect(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.classList.remove("coll-selecting"); };
  }, [selecting]);
  useEffect(() => () => clearTimeout(press.current.timer), []);

  const stopPress = () => { const p = press.current; if (p.timer) { clearTimeout(p.timer); p.timer = null; } };
  const firePress = (id) => {
    stopPress(); press.current.fired = true;
    try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(15); } catch {} // a little buzz on phones
    enterSelect(id);
  };
  /** Handlers for one card's wrapper: a long press starts select mode; in select mode a tap toggles instead of opening the card. */
  const pressProps = (it) => ({
    onPointerDown: (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const p = press.current;
      stopPress(); p.fired = false; p.x = e.clientX; p.y = e.clientY;
      p.timer = setTimeout(() => firePress(it.id), 500);
    },
    onPointerMove: (e) => { const p = press.current; if (p.timer && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) stopPress(); },
    onPointerUp: stopPress, onPointerCancel: stopPress, onPointerLeave: stopPress,
    // The phone's own long-press menu (link preview, "open in new tab"): never while holding a card or picking cards.
    onContextMenu: (e) => {
      if (press.current.timer) { e.preventDefault(); firePress(it.id); } else if (press.current.fired || selecting) e.preventDefault();
    },
    onDragStart: (e) => e.preventDefault(),
    onClickCapture: (e) => {
      if (press.current.fired) { press.current.fired = false; e.preventDefault(); e.stopPropagation(); return; } // the click that ends a long press
      if (selecting) { e.preventDefault(); e.stopPropagation(); toggle(it.id); }
    },
  });
  const check = (it) => selecting && <span className={`sel-check ${sel.has(it.id) ? "on" : ""}`} aria-hidden="true">{sel.has(it.id) ? "✓" : ""}</span>;

  const bulk = (fn, msg) => start(async () => {
    const r = await fn();
    if (r?.ok === false) return show(r.error || "That didn't work. Please try again.", null, "bad");
    show(msg(r)); leaveSelect(); router.refresh();
  });
  const cards = (n) => `${n} card${n === 1 ? "" : "s"}`;
  const ids = chosen.map((it) => it.id);
  const doDelete = () => bulk(() => removeItems(ids), (r) => `Removed ${cards(r.count)}${wishlist ? " from your wishlist" : ""}.`);
  const doBinder = (binderId) => bulk(() => setItemsBinder(ids, { binderId }), (r) => (r.name ? `Moved ${cards(r.count)} to ${r.name}.` : `Took ${cards(r.count)} out of their binder.`));
  const doNewBinder = (e) => { e.preventDefault(); if (newBinder.trim()) bulk(() => setItemsBinder(ids, { newName: newBinder }), (r) => `Made ${r.name} and moved ${cards(r.count)} into it.`); };
  const gradable = chosen.filter(canGrade);
  const allGrading = gradable.length > 0 && gradable.every((it) => it.forGrading);
  const doGrading = () => bulk(() => setItemsGrading(gradable.map((it) => it.id), !allGrading),
    (r) => (r.on ? `Selected ${cards(r.count)} for grading.` : `Took ${cards(r.count)} out of ${GRADING_BINDER.name}.`));
  const doGot = () => bulk(() => moveItemsToCollection(ids), (r) => `${cards(r.count)} moved to your collection 🎉`);

  const binderName = (id) => binders.find((b) => b.id === id)?.name;

  return (
    <>
      <div className="coll-toolbar">
        <div className="search-box small">
          <span aria-hidden="true">⌕</span>
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchLabel || (wishlist ? "Search your wishlist" : "Search: name, set, number or rarity (SIR, RR…)")} aria-label="Search" />
          {q && (
            <button type="button" className="search-clear" title="Clear" aria-label="Clear search"
              onClick={(e) => { setQ(""); e.currentTarget.parentElement.querySelector("input")?.focus(); }}>✕</button>
          )}
        </div>
        {!wishlist && !hideBinder && (
          <select value={binder} onChange={(e) => setBinder(e.target.value)} aria-label="Binder">
            <option value="all">All binders</option>
            <option value={GRADING_BINDER.id}>{GRADING_BINDER.name}</option>
            {binders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="none">Not in a binder</option>
          </select>
        )}
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="all">Raw, graded & sealed</option>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v} only</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          {Object.entries(SORTS).filter(([k]) => !wishlist || k !== "gain").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {shown.length > 0 && (
          <button type="button" className={`btn sm sel-toggle ${selecting ? "on" : ""}`} onClick={() => (selecting ? leaveSelect() : enterSelect())}
            title="Pick several cards (or press and hold any card)" aria-pressed={selecting}>☑ Select</button>
        )}
        <div className="seg" role="group" aria-label="View">
          <button type="button" className={view === "grid" ? "on" : ""} onClick={() => pickView("grid")} aria-label="Grid view">▦</button>
          <button type="button" className={view === "list" ? "on" : ""} onClick={() => pickView("list")} aria-label="List view">☰</button>
        </div>
      </div>

      {shown.some(isOwnValue) && (
        <p className="small muted own-value-key"><span className="own-value-tag">✎ Your value</span> Amber values are ones you typed in yourself, used until we have a market price.</p>
      )}
      {shown.length === 0 ? (
        <div className="panel empty-state">
          {items.length === 0 && empty ? empty : items.length === 0 ? (
            wishlist ? <>Your wishlist is empty. Tap ♡ on any card in a set, or on a card&apos;s page, to add it.</>
              : <>Nothing here yet. Use <b>Add cards</b> above, or <Link href="/app/collection/sets">browse a set</Link> and tap the cards you own.</>
          ) : binder === GRADING_BINDER.id && !items.some((it) => it.forGrading) ? (
            <>No cards selected for grading yet. Press and hold a card (or tap <b>☑ Select</b>), pick the ones to grade and tap <b>✓ For grading</b>, or tap the slab icon at the top of a card&apos;s page.</>
          ) : "No cards match these filters."}
        </div>
      ) : view === "grid" ? (
        <div className="tile-grid">
          {/* firstStack: the first tile with more than one copy, whose badge peeks open once to show it can (StackBadge) */}
          {shown.map((it) => (
            <div className={`tile coll-press ${selecting ? "selecting" : ""} ${sel.has(it.id) ? "picked" : ""} ${!wishlist && it.forGrading ? "for-grading" : ""}`} key={it.id} {...pressProps(it)}
              aria-selected={selecting ? sel.has(it.id) : undefined}>
              {check(it)}
              {!wishlist && it.quantity > 1 && <StackBadge it={it} peek={it.id === firstStack} />}
              <Link href={`/app/cards/${it.productId}`} className="tile-link">
                <div className="tile-art">
                  <CardThumb item={it} width={150} />
                  {wishlist && it.quantity > 1 && <span className="qty-badge">×{it.quantity}</span>}
                </div>
                <div className="tile-name" title={it.name}>{short(it.name)}</div>
                <div className="tile-meta">{it.setName}{it.number ? ` · ${it.number.split("/")[0]}` : ""}</div>
                <div className="tile-foot">
                  <span className="chip-mini">{itemLabel(it)}</span>
                  {!wishlist && it.forGrading && <GradingMark />}
                </div>
                <div className={`tile-value ${isOwnValue(it) ? "own-value" : ""}`} title={isOwnValue(it) ? "You typed this value in; it isn't a market price" : undefined}>
                  {money(unitValue(it))}
                  <Change it={it} />
                  {isOwnValue(it) && <span className="own-value-tag">✎ Your value</span>}
                </div>
                <DayChange it={it} quantity={1} />
              </Link>
              {wishlist && !selecting && (
                <div className="tile-actions">
                  <button type="button" className="btn sm primary" disabled={pending} onClick={() => act(() => moveToCollection(it.id), `${short(it.name)} moved to your collection 🎉`)}>Got it</button>
                  {watched.has(it.productId) ? <Link href="/app/watches" className="btn sm" title="Watching price">🔔</Link>
                    : <button type="button" className="btn sm" disabled={pending} onClick={() => watch(it)} title="Set a price alert">🔔</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : gradeTable ? (
        // The Selected for Grading binder's list: each card's value today against the grader picked above, a 9 and its
        // 10s (components/GradingBinder.js). Red: worth less at that grade than today; lime: more.
        <div className="gs-table" role="table" aria-label="Selected cards" style={{ "--gs-cols": gradeTable.grades.length + 1 }}>
          <div className="gs-row gs-head" role="row">
            <span role="columnheader">Card</span><span role="columnheader">Qty</span><span role="columnheader">Current value</span>
            {gradeTable.grades.map((g) => <span key={g.key} role="columnheader">{g.name}</span>)}
            <span aria-hidden="true" />
          </div>
          {shown.map((it) => {
            const v = unitValue(it);
            const prices = gradeTable.prices[it.id] || {};
            return (
              <div className={`gs-row coll-press ${selecting ? "selecting" : ""} ${sel.has(it.id) ? "picked" : ""} ${menu === it.id ? "menu-open" : ""}`} key={it.id} role="row" {...pressProps(it)}
                aria-selected={selecting ? sel.has(it.id) : undefined}>
                {check(it)}
                <div className="gs-card" role="cell">
                  <Link href={`/app/cards/${it.productId}`} className="gs-thumb"><CardThumb item={it} width={52} /></Link>
                  <div className="gs-card-text">
                    <Link href={`/app/cards/${it.productId}`} className="item-name">{short(it.name)}{it.number ? ` – ${it.number}` : ""}</Link>
                    <span className="small muted gs-set">{it.setName}</span>
                    <span className="chip-mini">{itemLabel(it)}</span>
                  </div>
                </div>
                <span className="gs-cell" role="cell" data-label="Qty">{it.quantity}</span>
                <span className={`gs-cell sensitive ${isOwnValue(it) ? "own-value" : ""}`} role="cell" data-label="Current value">{money(v)}</span>
                {gradeTable.grades.map((g) => {
                  const p = prices[g.key];
                  const cls = p === null || p === undefined ? "muted" : v === null ? "" : p > v + 0.5 ? "up" : p < v - 0.5 ? "down" : "";
                  return <span key={g.key} className={`gs-cell sensitive ${cls}`} role="cell" data-label={g.name} title={p == null ? `No recent ${g.name} sales` : undefined}>{p == null ? "—" : money(p, 0)}</span>;
                })}
                <div className="gs-menu" role="cell">
                  <button type="button" className="gs-menu-btn" aria-label={`More for ${short(it.name)}`} aria-expanded={menu === it.id} aria-haspopup="menu"
                    onClick={() => setMenu(menu === it.id ? null : it.id)}>
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                  </button>
                  {menu === it.id && (
                    <div className="gs-menu-pop" role="menu">
                      <Link role="menuitem" href={`/app/cards/${it.productId}`}>Open card</Link>
                      <button type="button" role="menuitem" onClick={() => { setMenu(null); setErrors({}); setEditing(it.id); }}>Edit</button>
                      {watched.has(it.productId) ? <Link role="menuitem" href="/app/watches">🔔 Alert set</Link>
                        : <button type="button" role="menuitem" disabled={pending} onClick={() => { setMenu(null); watch(it); }}>🔔 Sell alert</button>}
                      <button type="button" role="menuitem" disabled={pending} onClick={() => { setMenu(null); act(() => setItemsGrading([it.id], false), `${short(it.name)} taken out of ${GRADING_BINDER.name}.`); }}>✕ Not for grading</button>
                      <button type="button" role="menuitem" className="danger-link" disabled={pending}
                        onClick={() => { setMenu(null); if (window.confirm(`Remove ${short(it.name)} from your collection?`)) act(() => removeItem(it.id), "Removed."); }}>Remove from collection</button>
                    </div>
                  )}
                </div>
                {editing === it.id && (
                  <div className="item-edit gs-edit" data-edit={it.id}>
                    {products[it.productId] ? (
                      <ItemForm product={products[it.productId]} initial={it} binders={binders} allowList={false} submitLabel="Save changes" onSubmit={(input) => save(it.id, input)} pending={pending} errors={errors} />
                    ) : <p className="muted small">Prices for this card are still loading. Try again in a moment.</p>}
                    <button type="button" className="btn sm" onClick={() => setEditing(null)}>Close</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="item-list">
          {shown.map((it) => {
            const v = unitValue(it);
            const paid = it.purchasePrice;
            const gain = v !== null && paid !== null && paid !== undefined ? (v - paid) * it.quantity : null;
            return (
              <div className={`item-row coll-press ${selecting ? "selecting" : ""} ${sel.has(it.id) ? "picked" : ""} ${!wishlist && it.forGrading ? "for-grading" : ""}`} key={it.id} {...pressProps(it)}
                aria-selected={selecting ? sel.has(it.id) : undefined}>
                {check(it)}
                <div className="item-main">
                  <Link href={`/app/cards/${it.productId}`}><CardThumb item={it} width={48} /></Link>
                  <div className="item-text">
                    <Link href={`/app/cards/${it.productId}`} className="item-name">{short(it.name)}</Link>
                    <div className="small muted">
                      {it.setName}{it.number ? ` · ${it.number}` : ""} · <span className="chip-mini">{itemLabel(it)}</span>
                      {it.binderId && binderName(it.binderId) ? <> · {binderName(it.binderId)}</> : null}
                      {it.forGrading ? <> · <span className="grade-tag">For grading</span></> : null}

                    </div>
                  </div>
                </div>
                {!wishlist && (
                  <div className="stepper sm" aria-label="Quantity">
                    <button type="button" disabled={pending} onClick={() => (it.quantity > 1 || window.confirm(`Remove ${short(it.name)} from your collection?`)) && act(() => changeQuantity(it.id, -1))} aria-label="One fewer">−</button>
                    <span>{it.quantity}</span>
                    <button type="button" disabled={pending} onClick={() => act(() => changeQuantity(it.id, 1))} aria-label="One more">+</button>
                  </div>
                )}
                <div className={`item-value ${isOwnValue(it) ? "own-value" : ""}`} title={isOwnValue(it) ? "You typed this value in; it isn't a market price" : undefined}>
                  <b>{money(v !== null ? v * (wishlist ? 1 : it.quantity) : null)}</b>
                  {isOwnValue(it) && <span className="own-value-tag">✎ Your value</span>}
                  <DayChange it={it} quantity={wishlist ? 1 : it.quantity} />
                  <div className="small muted">{!wishlist && it.quantity > 1 && v !== null ? `${money(v)} each · ` : ""}<Change it={it} /></div>
                </div>
                {!wishlist && (
                  <div className={`item-gain ${gain === null ? "muted" : gain >= 0 ? "up" : "down"}`}>
                    {gain === null ? <span className="small">No cost</span> : <>{gain >= 0 ? "+" : ""}{money(gain)}<div className="small">{paid ? pct((v - paid) / paid) : ""}</div></>}
                  </div>
                )}
                <div className="item-actions">
                  {wishlist && <button type="button" className="btn sm primary" disabled={pending} onClick={() => act(() => moveToCollection(it.id), `${short(it.name)} moved to your collection 🎉`)}>Got it</button>}
                  <WatchButton item={it} watched={watched.has(it.productId)} onWatch={watch} pending={pending} />
                  {!wishlist && <button type="button" className="btn sm" data-tour="item-edit" onClick={() => { setErrors({}); setEditing(editing === it.id ? null : it.id); }}>{editing === it.id ? "Close" : "Edit"}</button>}
                  <button type="button" className="btn sm danger" disabled={pending} aria-label={`Remove ${it.name}`}
                    onClick={() => window.confirm(`Remove ${short(it.name)}${wishlist ? " from your wishlist" : " from your collection"}?`) && act(() => removeItem(it.id), "Removed.")}>✕</button>
                </div>
                {editing === it.id && (
                  <div className="item-edit" data-edit={it.id}>
                    {products[it.productId] ? (
                      <ItemForm product={products[it.productId]} initial={it} binders={binders} allowList={false} submitLabel="Save changes" onSubmit={(input) => save(it.id, input)} pending={pending} errors={errors} />
                    ) : <p className="muted small">Prices for this card are still loading. Try again in a moment.</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {selecting && (
        <>
          <div className="sel-spacer" aria-hidden="true" />
          <div className="sel-bar" role="toolbar" aria-label="Selected cards">
            {panel === "delete" ? (
              <div className="sel-row">
                <span className="sel-ask">Remove {cards(chosen.length)} from your {wishlist ? "wishlist" : "collection"}? This can&apos;t be undone.</span>
                <div className="sel-btns">
                  <button type="button" className="btn sm danger" disabled={pending} onClick={doDelete}>Delete</button>
                  <button type="button" className="btn sm" disabled={pending} onClick={() => setPanel(null)}>Keep</button>
                </div>
              </div>
            ) : (
              <>
                <div className="sel-row">
                  <b className="sel-count">{chosen.length} selected</b>
                  <div className="sel-btns">
                    <button type="button" className="link-btn small" disabled={chosen.length === shown.length} onClick={() => setSel(new Set(shown.map((it) => it.id)))}>Select all</button>
                    <button type="button" className="link-btn small" disabled={!chosen.length} onClick={() => { setSel(new Set()); setPanel(null); }}>Clear</button>
                    <button type="button" className="btn sm" onClick={leaveSelect} aria-label="Cancel select mode">Cancel</button>
                  </div>
                </div>
                <div className="sel-row sel-acts">
                  {wishlist ? (
                    <button type="button" className="btn sm primary" disabled={pending || !chosen.length} onClick={doGot}>Got {chosen.length === 1 ? "it" : "them"}</button>
                  ) : (
                    <>
                      <button type="button" className={`btn sm ${panel === "binder" ? "on" : ""}`} disabled={pending || !chosen.length} onClick={() => setPanel(panel === "binder" ? null : "binder")} aria-expanded={panel === "binder"}>▤ Add to binder</button>
                      <button type="button" className="btn sm" disabled={pending || !gradable.length} onClick={doGrading}>{allGrading ? "✕ Not for grading" : "✓ For grading"}</button>
                    </>
                  )}
                  <button type="button" className="btn sm danger" disabled={pending || !chosen.length} onClick={() => setPanel("delete")}>🗑 Delete</button>
                </div>
                {panel === "binder" && chosen.length > 0 && (
                  <div className="sel-panel">
                    {binders.length > 0 && (
                      <div className="sel-binders">
                        {binders.map((b) => <button key={b.id} type="button" className="btn sm" disabled={pending} onClick={() => doBinder(b.id)}>{b.name}</button>)}
                        {chosen.some((it) => it.binderId) && <button type="button" className="btn sm" disabled={pending} onClick={() => doBinder(null)}>Not in a binder</button>}
                      </div>
                    )}
                    <form className="sel-new" onSubmit={doNewBinder}>
                      <input type="text" value={newBinder} autoFocus={!binders.length} onChange={(e) => setNewBinder(e.target.value)} maxLength={40} placeholder="New binder name" aria-label="New binder name" />
                      <button type="submit" className="btn sm primary" disabled={pending || !newBinder.trim()}>Make binder</button>
                    </form>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
      {isDemo && <p className="hint" style={{ marginTop: 14 }}>Demo collection with sample prices. Changes last until the preview server restarts.</p>}
      {toast}
    </>
  );
}
