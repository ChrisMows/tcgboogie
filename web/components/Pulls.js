"use client";

import LockedErr from "@/components/LockedErr";
import { bringIntoView } from "@/lib/bring-into-view";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import ShareLink from "@/components/ShareLink";
import { useToast } from "@/components/Toast";
import { searchCatalog } from "@/app/app/collection/actions";
import { MIN_SEARCH, narrowResults } from "@/lib/search-narrow";
import {
  addPullAction, changePullQuantity, pullSetCards, collectPullAction, collectPullsAction, createOpeningAction, removePullAction, searchOpenedProduct, shareOpening, updateOpeningAction,
} from "@/app/app/pulls/actions";
import { cardMoney, money, nmPrice } from "@/lib/collection";
import { setLabel } from "@/lib/sets";

// Pulls (app/app/pulls): the opening form, the card search that adds pulls, the pulled cards and the share switch.

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const priceOf = (p) => (p.type === "sealed" ? p.prices?.market : nmPrice(p));

/** Search the catalog as you type (the same search as Add cards, with its limits), a few answers kept per visit. */
function useCatalogSearch(q, search = searchCatalog) {
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [searching, setSearching] = useState(false);
  const seq = useRef(0);
  const answers = useRef(new Map());
  const last = useRef(null); // the last answer, for narrowing while the member keeps typing (lib/search-narrow.js)
  useEffect(() => {
    const term = q.trim();
    if (term.length < MIN_SEARCH) { setResults(null); setError(null); setSearching(false); return; }
    const n = ++seq.current;
    const narrowed = narrowResults(last.current, term);
    if (narrowed) { setSearching(false); setError(null); setResults(narrowed); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      const key = term.toLowerCase();
      const res = answers.current.get(key) || await search(term).catch(() => ({ ok: false, error: "The search didn't answer. Please try again." }));
      if (res.ok) answers.current.set(key, res);
      if (n !== seq.current) return;
      last.current = res.ok ? { term, results: res.results } : null;
      setSearching(false);
      if (!res.ok) { setResults([]); setError(res.error); return; }
      setError(null);
      setResults(res.results);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  return { results, error, searching };
}

/**
 * The opening's details. "What did you open?" is one field: search the catalog's sealed products and pick one (its
 * name becomes the opening's name, and the kind of product is worked out from it), or type a name for something the
 * catalog doesn't have. Then the date and notes.
 */
export function OpeningForm({ opening = null, onDone }) {
  const [state, act, pending] = useActionState(opening ? updateOpeningAction : createOpeningAction, null);
  const [sealed, setSealed] = useState(opening?.sealedProductId ? { id: opening.sealedProductId, name: opening.sealedName || opening.title, image: opening.sealedImage } : null);
  // Typed in by hand (not in the catalog): the opening's own name.
  const [typed, setTyped] = useState(opening && !opening.sealedProductId ? opening.title : null);
  const [q, setQ] = useState("");
  const { results, error, searching } = useCatalogSearch(sealed || typed !== null ? "" : q, searchOpenedProduct);
  const sealedResults = (results || []).filter((p) => p.type === "sealed");
  const title = sealed ? sealed.name : typed || "";
  useEffect(() => { if (state?.ok) onDone?.(); }, [state, onDone]);
  const reset = () => { setSealed(null); setTyped(null); setQ(""); };

  return (
    <form action={act} className="pull-form">
      {opening && <input type="hidden" name="id" value={opening.id} />}
      <input type="hidden" name="sealedProductId" value={sealed?.id || ""} />
      <input type="hidden" name="sealedName" value={sealed?.name || ""} />
      <input type="hidden" name="sealedImage" value={sealed?.image || ""} />
      {typed === null && <input type="hidden" name="title" value={title.slice(0, 120)} />}

      <div className="pull-field">
        <span>What did you open?</span>
        {sealed ? (
          <div className="pull-sealed">
            <span className="pull-sealed-pic"><CardThumb item={{ image: sealed.image, name: sealed.name, type: "sealed" }} width={64} /></span>
            <b>{sealed.name}</b>
            <button type="button" className="btn ghost sm" onClick={reset}>Change</button>
          </div>
        ) : typed !== null ? (
          <div className="pull-typed">
            <input type="text" name="title" required maxLength={120} value={typed} onChange={(e) => setTyped(e.target.value)}
              placeholder="3 booster packs of Surging Sparks" aria-label="What did you open?" autoFocus={!opening} />
            <button type="button" className="link-btn small" onClick={reset}>Search the catalog instead</button>
          </div>
        ) : (
          <div className="pull-sealed-find">
            <div className="search-box">
              <span aria-hidden="true">⌕</span>
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sealed products, like “Celebrations UPC”"
                aria-label="Search sealed products" autoFocus={!opening} />
              {searching && <span className="small muted">Searching…</span>}
              {q && <button type="button" className="search-clear" onClick={() => setQ("")} aria-label="Clear search">✕</button>}
            </div>
            {error && <p className="hint">{error}</p>}
            {results && !searching && !error && !sealedResults.length && <p className="hint">No sealed products match. Try the set name, or “Elite Trainer Box”.</p>}
            {sealedResults.length > 0 && (
              <ul className="pull-sealed-list">
                {sealedResults.slice(0, 8).map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => { setSealed({ id: p.id, name: p.name, image: p.image }); setQ(""); }}>
                      <span className="pull-sealed-pic"><CardThumb item={p} width={56} /></span>
                      <span><b>{p.name}</b><span className="small muted">{p.setName}{priceOf(p) ? ` · ${money(priceOf(p))}` : ""}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="link-btn small pull-type-own" onClick={() => setTyped(q.trim().slice(0, 120))}>
              Not in the catalog, or opened loose packs? Type it in
            </button>
          </div>
        )}
      </div>

      <label className="pull-field pull-date">
        <span>Opened on</span>
        <input type="date" name="openedOn" required defaultValue={opening?.openedOn || today()} max={today()} />
      </label>

      <label className="pull-field">
        <span>Notes <span className="muted">(optional)</span></span>
        <textarea name="notes" rows={2} maxLength={1000} defaultValue={opening?.notes || ""} placeholder="Where you bought it, who you opened it with…" />
      </label>
      <LockedErr msg={state?.error} className="notice bad" />
      <div className="pull-form-acts">
        <button className="btn primary" disabled={pending || !title.trim()}>{pending ? "Saving…" : opening ? "Save changes" : "Next: add your pulls"}</button>
        {onDone && <button type="button" className="btn ghost" onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

/** The opening's header with an Edit button that swaps in the form. */
export function OpeningDetails({ opening, children }) {
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  if (editing) return <div className="panel"><OpeningForm opening={opening} onDone={() => { setEditing(false); router.refresh(); }} /></div>;
  return (
    <div className="pull-head-row">
      {children}
      <button type="button" className="btn sm" onClick={() => setEditing(true)}>Edit details</button>
    </div>
  );
}

// A card's number without leading zeros or the set total ("004/102" -> "4").
const numHead = (n) => String(n || "").split("/")[0].replace(/^0+(?=\w)/, "").toLowerCase();
const PAGE_SIZE = 12;

/**
 * The set's cards that match what's typed (every word in the name, number or rarity; a bare number matches the card
 * number), best matches first. Nothing typed: the most valuable cards first, the likely hits.
 */
function filterSet(cards, q) {
  const words = q.toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, "")).filter(Boolean);
  if (!words.length) return [...cards].sort((a, b) => (b.value || 0) - (a.value || 0));
  const scored = [];
  for (const c of cards) {
    const head = numHead(c.number);
    const hay = `${c.name} ${c.number || ""} ${c.rarity || ""}`.toLowerCase();
    let score = 0;
    const ok = words.every((w) => {
      if (/^\d+$/.test(w)) { const n = w.replace(/^0+(?=\d)/, ""); if (head === n) { score += 3; return true; } if (head.startsWith(n)) { score += 1; return true; } return false; }
      if (hay.includes(w)) { score += c.name.toLowerCase().startsWith(w) ? 2 : 1; return true; }
      return false;
    });
    if (ok) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score || (b.c.value || 0) - (a.c.value || 0)).map((x) => x.c);
}

/**
 * Add the cards pulled: tap a card to add it to the opening (tap again for another copy). An opening of a sealed
 * product searches only that product's set (and its subsets), loaded once and filtered here as the member types;
 * "Search every set" switches to the full catalog search, as does an opening typed in by hand.
 */
export function PullAdder({ sessionId, isDemo, startOpen = false, sealed = false }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [toCollection, setToCollection] = useState(false);
  const EMPTY = { sets: [], cards: [], promoSet: null, promoCards: [], promoIds: [] };
  const [set, setSet] = useState(sealed ? { status: "loading", ...EMPTY } : { status: "none", ...EMPTY });
  const [everySet, setEverySet] = useState(false);
  const [allPromos, setAllPromos] = useState(false); // the whole promo set, to find a promo nobody has logged from this product
  const promoIds = new Set(set.promoIds);
  const shownPromos = allPromos ? set.promoCards : set.promoCards.filter((c) => promoIds.has(c.id));
  const knownPromos = set.promoCards.filter((c) => promoIds.has(c.id));
  const scoped = set.status === "ready" && !everySet;
  // The catalog search runs only when not searching the set (and not while the set is still loading).
  const { results, error, searching } = useCatalogSearch(scoped || set.status === "loading" ? "" : q);
  const [busy, setBusy] = useState(null);
  const [, start] = useTransition();
  const [toast, show] = useToast();
  const [shown, setShown] = useState(PAGE_SIZE);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!sealed) return;
    let live = true;
    pullSetCards(sessionId).then((r) => {
      if (!live) return;
      setSet(r.cards?.length ? { status: "ready", ...EMPTY, ...r, promoCards: r.promoCards || [], promoIds: r.promoIds || [] } : { status: "none", ...EMPTY });
    }).catch(() => { if (live) setSet({ status: "none", ...EMPTY }); });
    return () => { live = false; };
  }, [sessionId, sealed]);
  useEffect(() => setShown(PAGE_SIZE), [results, q, everySet]);

  // "Another promo?" / "Find it in …": with no search typed, the promos lead the list, so the one they're after is on screen.
  const list = scoped
    ? (allPromos && !q.trim() ? [...filterSet(shownPromos, ""), ...filterSet(set.cards, "")] : filterSet([...set.cards, ...shownPromos], q.trim()))
    : (results || []).filter((p) => p.type !== "sealed");
  const setNames = set.sets.map((n) => setLabel(n).name);
  const scopeLabel = setNames.length > 1 ? `${setNames[0]} (and ${setNames.slice(1).join(", ")})` : setNames[0];

  const add = (p) => {
    setBusy(p.id);
    start(async () => {
      const res = await addPullAction(sessionId, p.id, { language: p.language || "english", toCollection });
      setBusy(null);
      if (!res.ok) return show(res.error, null, "bad");
      show(`Pulled ${p.name.replace(/\s*\(.*\)$/, "")}${res.added ? " · added to your collection" : ""}`);
      // A promo logged from this product now counts as one of its promos.
      if (set.promoSet && p.setName === set.promoSet && !promoIds.has(p.id)) {
        setSet((s) => ({ ...s, promoIds: [...s.promoIds, p.id] }));
        setAllPromos(false);
      }
      router.refresh();
    });
  };

  return (
    <div className="pull-adder">
      <div className="search-box">
        <span aria-hidden="true">⌕</span>
        <input ref={inputRef} type="text" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={startOpen}
          placeholder={scoped ? "Card name or number, like “Umbreon” or “215”" : "Search a card you pulled: name + number"} aria-label="Search cards you pulled" />
        {(searching || set.status === "loading") && <span className="small muted">{set.status === "loading" ? "Loading the set…" : "Searching…"}</span>}
        {q && <button type="button" className="search-clear" onClick={() => { setQ(""); inputRef.current?.focus(); }} aria-label="Clear search">✕</button>}
      </div>
      {set.status === "ready" && (
        <p className="pull-scope small">
          {scoped
            ? <>Searching <b>{scopeLabel}</b> only ({set.cards.length} cards). <button type="button" className="link-btn" onClick={() => setEverySet(true)}>Search every set</button></>
            : <>Searching every set. <button type="button" className="link-btn" onClick={() => setEverySet(false)}>Only {setNames[0]}</button></>}
        </p>
      )}
      {scoped && set.promoSet && (
        <p className="pull-scope small">
          {allPromos ? (
            <>Showing every card in <b>{setLabel(set.promoSet).name}</b>. Tap the promo that came in your product. <button type="button" className="link-btn" onClick={() => setAllPromos(false)}>Hide them</button></>
          ) : knownPromos.length ? (
            <>Promos in this product: <b>{knownPromos.map((c) => c.name.replace(/\s*\(.*\)$/, "")).join(", ")}</b>. <button type="button" className="link-btn" onClick={() => setAllPromos(true)}>Another promo?</button></>
          ) : (
            <>Came with a promo card? <button type="button" className="link-btn" onClick={() => setAllPromos(true)}>Find it in {setLabel(set.promoSet).name}</button></>
          )}
        </p>
      )}
      <label className="pull-collect-toggle">
        <input type="checkbox" checked={toCollection} onChange={(e) => setToCollection(e.target.checked)} />
        <span>Also add each card to my collection (Near Mint)</span>
      </label>
      {isDemo && !q && !scoped && <p className="hint">Preview catalog (a few sample cards): try “Charizard”, “151”, “Umbreon” or “Base Set”.</p>}
      {!scoped && error && <p className="hint">{error}</p>}
      {scoped && q.trim() && !list.length && (
        <p className="hint">No card in this set matches “{q.trim()}”. <button type="button" className="link-btn" onClick={() => setEverySet(true)}>Search every set</button></p>
      )}
      {scoped && !q.trim() && list.length > 0 && <p className="small muted pull-top-note">The set&apos;s most valuable cards first. Type a name or number to find any card.</p>}
      {list.length > 0 && (scoped || q.trim().length >= 2) && (
        <>
          <ul className="result-grid pull-results">
            {list.slice(0, shown).map((p) => {
              const price = p.value !== undefined ? p.value : priceOf(p);
              return (
                <li key={`${p.id}:${p.language || "english"}`} className="result-tile">
                  <button type="button" className="result-tile-main" onClick={() => add(p)} disabled={busy === p.id} title="Add to this opening">
                    <span className="result-tile-art"><CardThumb item={p} width={150} /></span>
                    <b className="result-tile-name">{p.name}</b>
                    <span className="small muted result-tile-set">
                      {[scoped && p.setName === set.sets[0] ? null : setLabel(p.setName || "").name, p.number, p.rarity].filter(Boolean).join(" · ")}
                    </span>
                    <span className="result-price">{p.memberAdded ? <span className="small muted">No price data</span> : money(price)}</span>
                  </button>
                  <button type="button" className="btn sm primary" disabled={busy === p.id} onClick={() => add(p)}>{busy === p.id ? "Adding…" : "+ Pulled it"}</button>
                </li>
              );
            })}
          </ul>
          {list.length > shown && <button type="button" className="btn ghost sm result-more" onClick={() => setShown((n) => n + PAGE_SIZE)}>Show more ({list.length - shown})</button>}
        </>
      )}
      {toast}
    </div>
  );
}

/**
 * The cards pulled, biggest value first: quantity, add to collection, remove. Nothing goes in the collection unless the
 * member asks: one card ("+ Collection"), every card not there yet ("Add all"), or the ones they tick ("Select cards").
 */
export function PulledCards({ cards }) {
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const outside = cards.filter((c) => !c.inCollection);
  const copies = (list) => list.reduce((n, c) => n + c.quantity, 0);
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stopPicking = () => { setPicking(false); setPicked(new Set()); };
  const addMany = (list) => {
    if (!list.length) return;
    run(async () => {
      const res = await collectPullsAction(list.map((c) => c.id));
      stopPicking();
      if (res.failed) return { ok: false, error: `${res.added} added; ${res.failed} didn't add. Please try those again in a minute.` };
      return res;
    }, `Added ${copies(list)} card${copies(list) === 1 ? "" : "s"} to your collection`);
  };
  const router = useRouter();
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const run = (fn, done) => start(async () => {
    const res = await fn();
    if (res && res.ok === false && res.error) show(res.error, null, "bad");
    else if (done) show(done);
    router.refresh();
  });
  if (!cards.length) return <p className="muted pull-empty">No cards yet. Search above and tap each hit you pulled.</p>;
  const chosen = outside.filter((c) => picked.has(c.id));
  return (
    <>
      {outside.length > 0 && (
        <div className={`pull-collect-bar${picking ? " picking" : ""}`}>
          {picking ? (
            <>
              <span className="small">{chosen.length ? `${chosen.length} selected` : "Tick the cards to add to your collection."}</span>
              <span className="pull-collect-btns">
                <button type="button" className="btn sm" disabled={pending} onClick={() => setPicked(new Set(chosen.length === outside.length ? [] : outside.map((c) => c.id)))}>
                  {chosen.length === outside.length ? "Clear" : "Select all"}
                </button>
                <button type="button" className="btn sm primary" disabled={pending || !chosen.length} onClick={() => addMany(chosen)}>
                  {pending ? "Adding…" : `Add selected${chosen.length ? ` (${copies(chosen)})` : ""}`}
                </button>
                <button type="button" className="link-btn small" disabled={pending} onClick={stopPicking}>Cancel</button>
              </span>
            </>
          ) : (
            <>
              <span className="small muted">{outside.length === cards.length ? "None of these are in your collection." : `${outside.length} not in your collection yet.`}</span>
              <span className="pull-collect-btns">
                <button type="button" className="btn sm" disabled={pending}
                  onClick={() => { if (confirm(`Add ${copies(outside)} card${copies(outside) === 1 ? "" : "s"} to your collection as raw Near Mint?`)) addMany(outside); }}>
                  Add all to collection
                </button>
                <button type="button" className="btn sm" disabled={pending} onClick={() => setPicking(true)}>Select cards</button>
              </span>
            </>
          )}
        </div>
      )}
      <ul className="pull-cards">
        {cards.map((c) => (
          <li key={c.id} className={`pull-card${picking && !c.inCollection ? " picking" : ""}${picked.has(c.id) && !c.inCollection ? " picked" : ""}`}
            onClick={picking && !c.inCollection ? (e) => { if (!e.target.closest("a, button, input")) toggle(c.id); } : undefined}>
            {picking && !c.inCollection && (
              <input type="checkbox" className="pull-pick" aria-label={`Select ${c.name}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
            )}
            <a href={`/app/cards/${c.productId}`} className="pull-card-art"><CardThumb item={c} width={120} /></a>
            <div className="pull-card-info">
              <b>{c.name}</b>
              <span className="small muted">{c.setName}{c.number ? ` · ${c.number}` : ""}</span>
              {c.rarity && <span className="small muted">{c.rarity}</span>}
              <span className="pull-card-value">{c.unitValue ? cardMoney(c.unitValue) : "—"}{c.quantity > 1 && c.unitValue ? <span className="small muted"> × {c.quantity}</span> : null}</span>
            </div>
            <div className="pull-card-acts">
              <span className="pull-qty">
                <button type="button" aria-label="One fewer" disabled={pending || c.quantity <= 1} onClick={() => run(() => changePullQuantity(c.id, -1))}>−</button>
                <span>{c.quantity}</span>
                <button type="button" aria-label="One more" disabled={pending || c.quantity >= 99} onClick={() => run(() => changePullQuantity(c.id, 1))}>+</button>
              </span>
              {c.inCollection
                ? <span className="small muted">✓ In collection</span>
                : <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => collectPullAction(c.id), "Added to your collection")}>+ Collection</button>}
              <button type="button" className="link-btn small pull-remove" disabled={pending}
                onClick={() => { if (confirm(`Take ${c.name} out of this opening?`)) run(() => removePullAction(c.id)); }}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {toast}
    </>
  );
}

/** Share this opening: off by default; on makes a link anyone can open, off stops that link working. */
export function OpeningShare({ id, url: startUrl }) {
  const [url, setUrl] = useState(startUrl);
  const [err, setErr] = useState(null);
  const [pending, start] = useTransition();
  const toggle = (on) => start(async () => {
    if (!on && !confirm("Turn sharing off? The link you sent will stop working.")) return;
    const res = await shareOpening(id, on);
    setErr(res.error || null);
    if (!res.error) setUrl(res.url);
  });
  return (
    <div className="panel pull-share">
      <div className="pull-share-head">
        <div>
          <b>Share this opening</b>
          <p className="small muted">{url ? "Anyone with this link can see these pulls (not the rest of your account)." : "Send friends a link that shows every card you pulled."}</p>
        </div>
        <button type="button" className={`btn sm${url ? "" : " primary"}`} disabled={pending} onClick={() => toggle(!url)}>{url ? "Stop sharing" : "Get a link"}</button>
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      {url && <ShareLink url={url} title="My pulls on TCG Boogie" label="Link to this opening" />}
    </div>
  );
}

/** Delete the opening, after a confirm. */
export function DeleteOpening({ id, action }) {
  return (
    <form action={action} className="pull-delete" onSubmit={(e) => { if (!confirm("Delete this opening and its list of pulls? This can't be undone.")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button className="btn danger sm">Delete this opening</button>
      <span className="small muted">Cards you added to your collection stay there.</span>
    </form>
  );
}

/**
 * "Add a card you pulled" as a section that folds away: open while the opening has no cards (or was just made),
 * closed once there are some, so the list of pulls isn't under a long grid of search results. Folding keeps the
 * search and the loaded set (it's only hidden).
 */
export function PullAdderPanel({ startOpen, ...props }) {
  const [open, setOpen] = useState(startOpen);
  const box = useRef(null);
  // Opened: show the search box, cursor in it (where there's a keyboard). Folded with Done adding: land on the panel's
  // header, just above Your pulls, not wherever the page ends up once the grid of results is gone.
  const fold = (next) => {
    setOpen(next);
    bringIntoView(box, next ? { focus: window.matchMedia?.("(pointer: fine)").matches ? "input" : false } : { block: "start" });
  };
  return (
    <section className={`panel pull-add-panel${open ? " open" : ""}`} ref={box}>
      <button type="button" className="pull-add-toggle" aria-expanded={open} onClick={() => fold(!open)}>
        <h2>Add a card you pulled</h2>
        <span className="pull-add-chev" aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <div hidden={!open}>
        <PullAdder {...props} startOpen={startOpen && open} />
        <button type="button" className="btn sm pull-add-done" onClick={() => fold(false)}>Done adding</button>
      </div>
    </section>
  );
}

/** The Pulls list's order: a select that changes ?sort= (kept in the link, so Back returns to the same order). */
export function OpeningsSort({ value }) {
  const router = useRouter();
  const path = usePathname();
  return (
    <label className="pull-sort">
      <span className="sr-only">Sort openings</span>
      <select value={value} onChange={(e) => router.replace(e.target.value === "newest" ? path : `${path}?sort=${e.target.value}`, { scroll: false })}>
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="value">Highest total value</option>
        <option value="best">Best single card</option>
        <option value="cards">Most cards</option>
        <option value="name">Name A to Z</option>
      </select>
    </label>
  );
}
