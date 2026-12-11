"use client";

import { revealCard } from "@/lib/reveal";
import { bringIntoView } from "@/lib/bring-into-view";
import { PHOTO_TIP, runningLow } from "@/lib/quota-tips";
import CardRequest from "@/components/CardRequest";
import { SuggestIdea } from "@/components/IdeaBox";
import { shrinkImage } from "@/lib/shrink-image";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import ItemForm from "@/components/ItemForm";
import { useToast } from "@/components/Toast";
import { addItem, cardFromLink, productDetails, quickAdd, searchByPhoto, searchCatalog } from "@/app/app/collection/actions";
import { MIN_SEARCH, narrowResults } from "@/lib/search-narrow";
import { reportSaleAction } from "@/app/app/cards/[id]/actions";
import { money, nmPrice, pickPrinting, printingInSearch, printingShort } from "@/lib/collection";

/**
 * Search-as-you-type to add cards and sealed products. Quick "+" adds a Near Mint copy; picking a result opens details.
 * A card that comes in more than one printing shows each on its tile with its price (Normal $0.75 / Reverse Holo
 * $31.06): the one tapped sets the tile's price, what + Add adds, and the form's printing. "corphish reverse" starts the
 * tiles on the Reverse Holo.
 */
const PAGE = 8; // search results per page (big pictures, so you can tell versions apart)

// An eBay listing or TCGplayer product link in the search bar, with or without words around it (the eBay app's share text).
const CARD_LINK = /(?:https?:\/\/)?(?:[\w-]+\.)*(?:ebay\.[a-z.]{2,8}\/itm\/(?:[^/\s]+\/)?\d{9,14}|ebay\.us\/\S+|tcgplayer\.com\/(?:[a-z-]+\/)?product\/\d{3,9})\S*/i;
const cardLinkIn = (text) => {
  const m = String(text || "").match(CARD_LINK)?.[0];
  return m ? (/^https?:/i.test(m) ? m : `https://${m}`) : null;
};

export default function AddCards({ binders, owned = {}, isDemo, autoFocus = false, onClose, photoSearch = false, photoQuota = null }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [picked, setPicked] = useState(null);
  // This month's search-by-picture allowance (Free): { limit, left }; null limit = unlimited.
  const [photoLeft, setPhotoLeft] = useState(photoQuota?.limit == null ? null : photoQuota.left);
  const photoOut = photoLeft === 0;
  // Search results don't carry graded sales: show the form at once, then fill in the card's full details.
  const pick = (p, printing = null) => {
    setPicked({ ...p, detailsLoading: p.type === "card", printing });
    bringIntoView(pickedRef, { block: "start" }); // the results give way to its form: start at the top of it
    if (p.type !== "card") return;
    productDetails(p.id, p.language).then((full) => {
      setPicked((cur) => (cur?.id === p.id ? { ...cur, ...(full || {}), detailsLoading: false } : cur));
    });
  };
  const [errors, setErrors] = useState({});
  // What a pasted link came back with: { status, message, saleNeedsDate, link, product }.
  const [linkNote, setLinkNote] = useState(null);
  const [soldOn, setSoldOn] = useState("");
  const [counts, setCounts] = useState(owned);
  // The printing tapped on each card's tile, by card ID (else the one the search asked for, else the card's main one).
  const [tilePrinting, setTilePrinting] = useState({});
  const wanted = printingInSearch(q).want;
  const printingOf = (p) => {
    const printings = p.type === "card" ? Object.keys(p.prices || {}) : [];
    if (printings.length < 2) return null;
    const tapped = tilePrinting[p.id];
    return printings.includes(tapped) ? tapped : pickPrinting(printings, wanted) || printings[0];
  };
  const [searching, setSearching] = useState(false);
  const [shown, setShown] = useState(PAGE); // results show a page at a time, with big pictures
  // Search by picture: the photo's preview, what we read but couldn't find, and whether it's being read.
  const [photo, setPhoto] = useState(null); // { url, unread: [{ name, number, language }] }
  const [reading, setReading] = useState(false);
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const pickedRef = useRef(null);
  // Opened from "Add cards" (the page loads with it below the total): bring the search box up to the top.
  useEffect(() => {
    if (autoFocus) bringIntoView({ current: boxRef.current?.closest(".panel") || boxRef.current }, { block: "start", delay: 150 }); // with its heading
  }, [autoFocus]);
  // ✕ in the search bar, and after every add: an empty bar, ready for the next card (focused again where there's a
  // keyboard, but not on a phone, where it would pop the keyboard up over the pack opening).
  const clearSearch = (refocus = true) => {
    setQ(""); setResults(null); setError(null); setShown(PAGE); setLinkNote(null); setTilePrinting({});
    if (refocus && window.matchMedia?.("(pointer: fine)").matches) inputRef.current?.focus();
  };
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const seq = useRef(0);
  // Answers already fetched this visit (5 minutes): typing a search again, or backspacing to it, reuses them instead
  // of asking the server, so adding many cards quickly doesn't run into the search limit.
  const answers = useRef(new Map());
  const last = useRef(null); // the last answer from the server, { term, results }, for narrowing (lib/search-narrow.js)

  useEffect(() => {
    const term = q.trim();
    setLinkNote(null);
    if (term.length < MIN_SEARCH) { if (!photo) { setResults(null); setError(null); } return; }
    setPhoto(null);
    const n = ++seq.current;
    const link = cardLinkIn(term);
    // Still typing the same search ("chariz" -> "charizard"): narrow what's shown instead of searching again.
    const narrowed = link ? null : narrowResults(last.current, term);
    if (narrowed) { setSearching(false); setError(null); setResults(narrowed); setShown(PAGE); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      if (link) {
        const res = await cardFromLink(link).catch(() => ({ status: "declined", message: "We couldn't read that link. Please try again." }));
        if (n !== seq.current) return;
        setSearching(false); setResults(null); setError(null); setErrors({}); setSoldOn("");
        setLinkNote({ ...res, link });
        if (res.product) pick(res.product);
        return;
      }
      const key = term.toLowerCase();
      const kept = answers.current.get(key);
      const res = kept && Date.now() - kept.at < 5 * 60 * 1000 ? kept.res : await searchCatalog(term);
      if (res.ok) {
        answers.current.set(key, { res, at: Date.now() });
        if (answers.current.size > 200) answers.current.delete(answers.current.keys().next().value);
      }
      if (n !== seq.current) return; // a newer search is on its way
      setSearching(false);
      if (!res.ok) { last.current = null; setResults([]); setError(res.error); return; }
      last.current = { term, results: res.results };
      setError(null);
      setResults(res.results);
      setShown(PAGE);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  // Search by picture: read the photo, then show the cards found as the search results.
  async function onPhoto(file) {
    if (!file) return;
    setQ(""); setPicked(null); setError(null); setShown(PAGE);
    setPhoto({ url: URL.createObjectURL(file), unread: [] });
    setResults(null);
    setReading(true);
    const fd = new FormData();
    fd.append("photo", await shrinkImage(file));
    const res = await searchByPhoto(fd).catch(() => ({ ok: false, error: "We couldn't read that photo. Please try again." }));
    setReading(false);
    if (typeof res.left === "number") setPhotoLeft(res.left);
    if (!res.ok) { setResults([]); setError(res.error); return; }
    setResults(res.results);
    setPhoto((p) => p && { ...p, unread: res.unread || [] });
    if (!res.results.length) setError("We read the card but couldn't find it in our catalog. Request it below and we'll add it.");
  }
  const clearPhoto = () => { setPhoto(null); setResults(null); setError(null); };

  // A sold eBay listing with no end date in eBay's data: the member gives the date, then the sale comes in.
  function addLinkSale(e) {
    e.preventDefault();
    start(async () => {
      const r = await reportSaleAction(linkNote.product.id, linkNote.product.language, linkNote.link, soldOn).catch(() => ({ ok: false, needDate: true, message: "That didn't save. Please try again." }));
      setLinkNote((n) => n && { ...n, message: r.message, status: r.ok ? "added" : n.status, saleNeedsDate: Boolean(r.needDate) });
    });
  }

  function quick(p) {
    const printing = printingOf(p);
    start(async () => {
      const res = await quickAdd(p.id, "owned", printing);
      if (!res.ok) return show(res.error, null, "bad");
      revealCard(res.reveal);
      setCounts((c) => ({ ...c, [p.id]: (c[p.id] || 0) + 1 }));
      clearSearch();
      show(`Added ${p.name.replace(/\s*\(.*\)$/, "")}${p.type === "card" ? ` (${printing && printing !== Object.keys(p.prices || {})[0] ? `${printingShort(printing)}, ` : ""}Near Mint)` : ""}`, { href: `/app/cards/${p.id}`, label: "Open card" });
      router.refresh();
    });
  }

  function submit(input) {
    start(async () => {
      const res = await addItem(picked.id, input);
      if (!res.ok) return setErrors(res.errors || {});
      setErrors({});
      revealCard(res.reveal);
      if (input.list === "owned") setCounts((c) => ({ ...c, [picked.id]: (c[picked.id] || 0) + Number(input.quantity || 1) }));
      show(input.list === "wishlist" ? `${picked.name} is on your wishlist` : `Added to your collection${res.value ? ` · worth ${money(res.value * (input.quantity || 1))}` : ""}${res.fromWishlist ? " · taken off your wishlist" : ""}`,
        { href: `/app/cards/${picked.id}`, label: "Open card" });
      setPicked(null);
      clearSearch();
      router.refresh();
    });
  }

  return (
    <div className="add-cards" ref={boxRef}>
      <div className="search-box">
        <span aria-hidden="true">⌕</span>
        <input ref={inputRef} type="text" enterKeyHint="search" value={q} autoFocus={autoFocus} onChange={(e) => { setQ(e.target.value); setPicked(null); }}
          placeholder="Card name + number, or an eBay or TCGplayer link" aria-label="Search cards to add" data-tour="add-search" />
        {searching && <span className="small muted">{cardLinkIn(q) ? "Reading link…" : "Searching…"}</span>}
        {q && <button type="button" className="search-clear" onClick={() => clearSearch()} aria-label="Clear search" title="Clear">✕</button>}
        {photoSearch === true && photoOut ? (
          <Link href="/app/premium?from=photo-search" className="photo-search-btn"
            title={photoQuota.lifetime ? `You've used your ${photoQuota.limit} free picture searches. Search by picture continues on Premium.`
              : `You've used this month's ${photoQuota.limit} picture searches.${photoQuota.canUpgrade ? " More with Premium." : " They reset on the 1st."}`}
            aria-label={photoQuota.lifetime ? "Search by picture (free photos used up)" : "Search by picture (used up this month)"}>📷</Link>
        ) : photoSearch === true ? (
          <>
            <button type="button" className="photo-search-btn" onClick={() => fileRef.current?.click()} disabled={reading}
              title="Search by picture: take a photo or upload one" aria-label="Search by picture">📷</button>
            {/* No capture attribute: phones offer "Take photo" or the photo library; desktops get a file picker. */}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        ) : photoSearch === "locked" ? (
          <Link href="/app/premium?from=photo-search" className="photo-search-btn" title="Search by picture is part of Premium" aria-label="Search by picture (Premium)">📷</Link>
        ) : null}
        {onClose && <button type="button" className="btn ghost sm" onClick={onClose}>Done</button>}
      </div>
      {photoSearch === true && photoLeft !== null && (
        <div className="hint">
          📷 Search by picture: {photoOut ? (photoQuota.lifetime
            ? <>you&apos;ve used all {photoQuota.limit} free photos. <Link href="/app/premium?from=photo-search">Keep using it with Premium</Link></>
            : <>you&apos;ve used all {photoQuota.limit} this month (they reset on the 1st).{photoQuota.canUpgrade && <> <Link href="/app/premium?from=photo-search">More with Premium</Link></>}</>)
            : <>{photoLeft} of {photoQuota.limit} {photoQuota.lifetime ? "free photos left (after that, it's part of Premium)" : "left this month"}{runningLow({ limit: photoQuota.limit, left: photoLeft }) ? `. ${PHOTO_TIP}` : ""}</>}
        </div>
      )}
      {isDemo && !q && !photo && <div className="hint">Preview catalog (a few sample cards): try “Charizard”, “151”, “Umbreon”, “Base Set”, or “Elite Trainer Box”.</div>}
      {photo && (
        <div className="photo-search">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.url} alt="Your photo" />
          <span className="small">{reading ? "Reading your photo…" : results?.length ? `Found ${results.length} card${results.length === 1 ? "" : "s"} in your photo` : "Your photo"}</span>
          <button type="button" className="link-btn small" onClick={clearPhoto}>Clear</button>
        </div>
      )}
      {error && <div className="hint">{error}</div>}
      {linkNote?.message && <div className={`notice ${linkNote.status === "declined" ? "bad" : linkNote.status === "pending" ? "" : "good"}`} style={{ margin: "8px 0 0" }}>{linkNote.message}</div>}
      {linkNote?.saleNeedsDate && (
        <form className="link-sale" onSubmit={addLinkSale}>
          <label className="small" htmlFor="link-sold-on">This listing sold. To add its sale too, enter the date eBay shows next to “Sold”.</label>
          <div className="row" style={{ gap: 8 }}>
            <input id="link-sold-on" type="date" required value={soldOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSoldOn(e.target.value)} />
            <button className="btn sm" style={{ flex: "none" }} disabled={pending}>Add sale</button>
          </div>
        </form>
      )}
      {q.trim().length >= MIN_SEARCH && !searching && !cardLinkIn(q) && <CardRequest query={q} />}
      {q.trim().length >= MIN_SEARCH && !searching && results && results.length === 0 && !photo && (
        <SuggestIdea source="search" className="link-btn small idea-inline" label="Looking for something else, like a feature or another game? Tell us →"
          prompt={`You searched for "${q.trim().slice(0, 60)}". What were you hoping to find or do?`} context={{ search: q.trim() }} />
      )}
      {photo && !reading && photo.unread.slice(0, 3).map((c, i) => (
        <CardRequest key={i} query={`${c.name}${c.number ? ` ${c.number}` : ""}${c.language === "japanese" ? " Japanese" : ""}`}
          label={`Can’t find ${c.name}${c.number ? ` ${c.number}` : ""}? Request it →`} />
      ))}

      {picked ? (
        <div className="picked" ref={pickedRef}>
          <div className="picked-head">
            <CardThumb item={picked.printing && picked.printingImages?.[picked.printing] ? { ...picked, image: picked.printingImages[picked.printing] } : picked} width={72} />
            <div className="picked-info">
              <b>{picked.name}</b>
              <div className="small muted">{picked.setName}{picked.number ? ` · ${picked.number}` : ""}{picked.language === "japanese" ? " · Japanese" : ""}</div>
              <Link href={`/app/cards/${picked.id}`} className="small">Open card page →</Link>
            </div>
            <button type="button" className="btn ghost sm" onClick={() => setPicked(null)}>← Back to results</button>
          </div>
          <ItemForm key={`${picked.id}:${picked.printing || ""}`} product={picked} initial={picked.printing ? { printing: picked.printing } : undefined}
            binders={binders} onSubmit={submit} pending={pending} errors={errors} />
        </div>
      ) : results && results.length > 0 && (
        <>
          <ul className="result-grid">
            {(wanted ? [...results].sort((a, b) => Boolean(pickPrinting(Object.keys(b.prices || {}), wanted)) - Boolean(pickPrinting(Object.keys(a.prices || {}), wanted))) : results)
              .slice(0, shown).map((p) => {
              const printings = p.type === "card" ? Object.keys(p.prices || {}) : [];
              const printing = printingOf(p);
              const main = printing === null || printing === printings[0];
              const price = p.type === "sealed" ? p.prices?.market : printing ? p.prices?.[printing]?.["Near Mint"]?.market ?? null : nmPrice(p);
              return (
                <li key={`${p.id}:${p.language || "english"}`} className="result-tile">
                  <button type="button" className="result-tile-main" onClick={() => { setErrors({}); pick(p, printing); }} title="Choose condition, grade and more">
                    <span className="result-tile-art">
                      <CardThumb item={printing && p.printingImages?.[printing] ? { ...p, image: p.printingImages[printing] } : p} width={150} />
                      {counts[p.id] ? <span className="badge accent result-owned">You own {counts[p.id]}</span> : null}
                      {!main && <span className="result-printing-tag">{printingShort(printing)}</span>}
                    </span>
                    <b className="result-tile-name">{p.name}</b>
                    <span className="small muted result-tile-set">
                      {p.setName}{p.number ? ` · ${p.number}` : ""}{p.type === "sealed" ? " · Sealed" : ""}{p.language && p.language !== "english" ? ` · ${p.language[0].toUpperCase()}${p.language.slice(1)}` : ""}
                    </span>
                    <span className="result-price">{p.memberAdded ? <span className="small muted">No price data</span> : money(price)}</span>
                  </button>
                  {printing && (
                    <div className="result-printings" role="radiogroup" aria-label={`Printing of ${p.name}`}>
                      {printings.map((x) => {
                        const nm = p.prices?.[x]?.["Near Mint"]?.market;
                        return (
                          <button key={x} type="button" role="radio" aria-checked={printing === x} className={`chip ${printing === x ? "on" : ""}`} title={x}
                            onClick={() => setTilePrinting((t) => ({ ...t, [p.id]: x }))}>
                            {printingShort(x)}{nm != null ? <span className="chip-price"> {money(nm)}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <button type="button" className="btn sm primary" disabled={pending} onClick={() => quick(p)}
                    title={p.type === "card" ? `Add one Near Mint${main ? "" : ` ${printingShort(printing)}`} copy` : "Add one"}>+ Add</button>
                </li>
              );
            })}
          </ul>
          {results.length > shown && (
            <button type="button" className="btn ghost sm result-more" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({results.length - shown})
            </button>
          )}
        </>
      )}
      {toast}
    </div>
  );
}
