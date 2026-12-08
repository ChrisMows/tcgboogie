"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { bringIntoView } from "@/lib/bring-into-view";
import { checkDeck, removeDeck, saveDeck, saveDeckAsNew } from "@/app/app/decks/actions";
import { toPtcgl } from "@/lib/deck-check";

const pct = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(d)}%`);
const usd = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const PARTS = [["pokemon", "Pokémon"], ["trainer", "Trainer"], ["energy", "Energy"]];
const EXAMPLE = `Pokémon: 4
4 Mega Kangaskhan ex MEG 104
Trainer: 4
4 Boss's Orders MEG 114
Energy: 1
6 Basic {G} Energy MEE 9`;

/** Check a deck (app/app/decks/check): paste a list, see if it's legal, its odds, how it compares and what it costs. */
export default function DeckCheck({ initial = null }) {
  const [res, act, pending] = useActionState(checkDeck, initial);
  // The verdict renders under the tall list box: bring it up after a check (not on the first load of a saved deck).
  const out = useRef(null);
  const first = useRef(res);
  useEffect(() => { if (res && res !== first.current && !res.error) bringIntoView(out, { block: "start" }); }, [res]);
  return (
    <>
      <form id="deck-check-form" action={act} className="panel deck-check-form">
        <label htmlFor="deck-list"><b>Paste a deck list</b> <span className="muted">from Pokémon TCG Live (Export), Limitless or any list with one card per line</span></label>
        <textarea id="deck-list" name="list" rows={12} defaultValue={res?.text || ""} placeholder={EXAMPLE} spellCheck={false} />
        <div className="deck-check-actions">
          <button type="submit" className="btn primary" disabled={pending}>{pending ? "Checking…" : "Check deck"}</button>
          {res?.error && <span className="deck-check-error" role="alert">{res.error}</span>}
        </div>
      </form>
      <div ref={out} />
      {res && !res.error && <SaveBar res={res} />}
      {res && !res.error && <Result res={res} />}
    </>
  );
}

/** Save the checked list (new or over the saved deck it came from), copy it for Pokémon TCG Live, or delete it. */
function SaveBar({ res }) {
  const [saved, save, saving] = useActionState(saveDeck, null);
  const [savedNew, saveNew, savingNew] = useActionState(saveDeckAsNew, null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(toPtcgl(res.decklist)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the list is in the box above */ }
  };
  return (
    <div className="panel deck-save">
      {/* Part of the list form (form="deck-check-form"), so saving takes the list as it is in the box now. */}
      <div className="deck-save-form">
        <input type="hidden" form="deck-check-form" name="archetype" value={res.closest?.[0]?.similarity >= 0.25 ? res.closest[0].archetype : ""} />
        {res.deckId && <input type="hidden" form="deck-check-form" name="id" value={res.deckId} />}
        <label htmlFor="deck-name" className="sr-only">Deck name</label>
        <input id="deck-name" type="text" form="deck-check-form" name="name" maxLength={60} defaultValue={res.deckName || (res.closest?.[0]?.similarity >= 0.5 ? res.closest[0].name : "")} placeholder="Name this deck" />
        <button type="submit" form="deck-check-form" formAction={save} className="btn primary" disabled={saving}>{res.deckId ? "Save changes" : "Save to My decks"}</button>
        {res.deckId && <button type="submit" form="deck-check-form" formAction={saveNew} className="btn" disabled={savingNew}>Save as a new deck</button>}
      </div>
      <div className="deck-save-more">
        <button type="button" className="btn" onClick={copy}>{copied ? "✓ Copied" : "Copy for Pokémon TCG Live"}</button>
        {res.deckId && (
          <form action={removeDeck} onSubmit={(e) => { if (!confirm("Delete this deck from My decks?")) e.preventDefault(); }}>
            <input type="hidden" name="id" value={res.deckId} />
            <button type="submit" className="btn danger">Delete deck</button>
          </form>
        )}
      </div>
      {(saved?.error || savedNew?.error) && <p className="deck-check-error" role="alert">{saved?.error || savedNew?.error}</p>}
    </div>
  );
}

function Result({ res }) {
  const { legal, odds, closest, compare, own, cost, cards } = res;
  const bad = legal.problems.filter((p) => p.level === "bad");
  const warn = legal.problems.filter((p) => p.level === "warn");
  return (
    <div className="deck-check-result">
      <section className={`panel deck-verdict ${legal.ok ? "ok" : "bad"}`}>
        <h2 className="deck-h2">{legal.ok ? "✓ Legal in Standard" : "✗ Not legal in Standard yet"}</h2>
        <p className="muted">{legal.total} cards{res.skipped?.length ? ` · ${res.skipped.length} line${res.skipped.length > 1 ? "s" : ""} we couldn't read: ${res.skipped.slice(0, 3).join(" / ")}` : ""}</p>
        {[...bad, ...warn].length > 0 && <ul className="deck-problems">{[...bad, ...warn].map((p, i) => <li key={i} className={p.level}>{p.text}</li>)}</ul>}
      </section>

      <div className="stat-row deck-stats">
        <div className="stat"><b>{odds.mulligan === null ? "—" : pct(odds.mulligan, 1)}</b><span>chance of a mulligan ({odds.basics} Basic Pokémon)</span></div>
        <div className="stat"><b>{own.have} / {own.total}</b><span>cards you own</span></div>
        <div className="stat"><b>{usd(cost.total)}</b><span>to finish it{cost.unpriced ? ` (+${cost.unpriced} unpriced)` : ""}</span></div>
        <div className="stat"><b>{usd(res.listValue)}</b><span>for the whole list</span></div>
      </div>

      <section className="panel">
        <h2 className="deck-h2">Closest top decks</h2>
        {closest.length ? (
          <ul className="deck-closest">
            {closest.map((c) => (
              <li key={c.archetype}><Link href={`/app/decks/${encodeURIComponent(c.archetype)}`}>{c.name}</Link> <span className="muted">· {pct(c.similarity)} the same cards as its best recent list</span></li>
            ))}
          </ul>
        ) : <p className="muted">It doesn&apos;t look like any deck winning tournaments right now.</p>}
        {compare && (
          <div className="deck-compare">
            {compare.missing.length > 0 && (
              <div><h3>Staples of {compare.name} you don&apos;t play</h3>
                <ul>{compare.missing.map((c) => <li key={c.name}><b>{c.name}</b> <span className="muted">· in {pct(c.inclusion)} of winning lists, usually {c.usual}</span></li>)}</ul></div>
            )}
            {compare.fewer.length > 0 && (
              <div><h3>Fewer copies than usual</h3>
                <ul>{compare.fewer.map((c) => <li key={c.name}><b>{c.name}</b> <span className="muted">· you play {c.mine}, most play {c.usual}</span></li>)}</ul></div>
            )}
            {compare.unusual.length > 0 && (
              <div><h3>Your own picks</h3>
                <ul>{compare.unusual.map((c) => <li key={c.name}><b>{c.name}</b> <span className="muted">· {c.inclusion ? `in ${pct(c.inclusion)} of winning lists` : "no winning list plays it"}</span></li>)}</ul></div>
            )}
          </div>
        )}
      </section>

      {res.swaps?.length > 0 && (
        <section className="panel">
          <h2 className="deck-h2">Swaps from your collection</h2>
          <p className="muted">Flex cards you&apos;d have to buy, and cards you already own that other winning {res.compare?.name || ""} lists play instead.</p>
          <ul className="deck-swaps">
            {res.swaps.map((w) => (
              <li key={w.out.name}>
                <span className="deck-swap-out"><b>{w.out.need}× {w.out.name}</b><span className="muted">{w.out.inclusion ? `in ${pct(w.out.inclusion)} of lists` : "rarely played"}{w.out.each != null ? ` · ${usd(w.out.each)} each` : ""}</span></span>
                <span className="deck-swap-arrow" aria-label="swap for">→</span>
                <span className="deck-swap-in"><b>{w.out.need}× {w.in.name}</b><span className="muted">you own {w.in.owned} · in {pct(w.in.inclusion)} of lists</span></span>
                {w.saves > 0 && <b className="deck-swap-save">saves {usd(w.saves)}</b>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2 className="deck-h2">Opening odds</h2>
        <p className="muted">The chance to see at least one copy in your first 8 cards (opening hand plus your first draw).</p>
        <ul className="deck-odds">
          {odds.seen.map((l) => <li key={l.name}><span>{l.count}× {l.name}</span><span className="deck-odds-bar"><span style={{ width: pct(l.chance) }} /></span><b>{pct(l.chance)}</b></li>)}
        </ul>
        {odds.prized.length > 0 && (
          <>
            <h3 className="deck-h3">Prize risk</h3>
            <p className="muted">The chance every copy ends up in your Prize cards.</p>
            <ul className="deck-prized">{odds.prized.map((l) => <li key={l.name}>{l.count}× {l.name} <b>{pct(l.chance, 1)}</b></li>)}</ul>
          </>
        )}
      </section>

      <section className="panel">
        <h2 className="deck-h2">Your cards</h2>
        {PARTS.map(([part, label]) => {
          const list = cards.filter((c) => c.part === part);
          if (!list.length) return null;
          return (
            <div key={part} className="deck-part">
              <h3>{label} <span className="muted">{list.reduce((s, c) => s + c.count, 0)}</span></h3>
              <ul className="deck-cards">
                {list.map((c, i) => {
                  const state = c.have >= c.count ? "have" : c.have + c.other >= c.count ? "other" : "need";
                  const price = cost.cards.find((x) => x.name === c.name && x.set === c.set && x.number === c.number);
                  return (
                    <li key={`${c.name}-${i}`} className={`deck-card ${state}`}>
                      <span className="deck-card-art">{c.image ? <img src={`${c.image}/low.webp`} alt="" loading="lazy" /> : null}<b className="deck-count">{c.count}</b></span>
                      <span className="deck-card-text">
                        <b>{c.name}</b>
                        <span className="muted">{c.set} {c.number}</span>
                        <span className="deck-card-own">
                          {state === "have" ? "✓ You have them" : `Need ${c.count - c.have}${c.other ? ` (+${c.other} other version)` : ""}${price?.each != null ? ` · ${usd(price.each)} each` : ""}`}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        <p className="muted deck-note">Prices are TCGplayer market prices for the cheapest printing (Trainers and Energy: any print with the same name), updated daily.</p>
      </section>
    </div>
  );
}
