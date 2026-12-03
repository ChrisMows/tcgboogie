import Link from "next/link";

// Pieces shared by the Decks pages (app/app/decks).

export const pctText = (v, digits = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(digits)}%`);

/** A thin bar for a deck's share of the meta, scaled to the most played deck. */
export function ShareBar({ share, max }) {
  return <span className="deck-share" aria-hidden="true"><span style={{ width: `${Math.max(3, (share / (max || 1)) * 100)}%` }} /></span>;
}

/** Where the data comes from, and how fresh it is. */
export function DecksCredit({ status }) {
  const at = status?.latest ? new Date(status.latest) : null;
  return (
    <p className="deck-credit muted">
      Tournament results and lists from <a href="https://play.limitlesstcg.com" target="_blank" rel="noopener noreferrer">Limitless TCG</a> online
      events (Standard, 32+ players). Card pictures from <a href="https://tcgdex.dev" target="_blank" rel="noopener noreferrer">TCGdex</a>.
      {at && <> Last updated {at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}.</>}
    </p>
  );
}

/** Shown when an admin has switched Decks off for the member's plan (Admin → Features). */
export function DecksOff() {
  return (
    <>
      <div className="page-head"><div><h1>Decks</h1><p>Top tournament decks and how much of each you own.</p></div></div>
      <div className="panel empty-state">
        <h2>🔒 Decks isn&apos;t part of your plan</h2>
        <Link href="/app/premium?from=decks" className="btn primary">See plans</Link>
      </div>
    </>
  );
}
