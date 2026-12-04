import { money } from "@/lib/collection";

// The facts at the top of a set's page (public and the collection's): when it came out, how many cards it has (the
// main set and the secret rares past the printed total) and which kinds of sealed product it has, as small icons lit
// up when the set has that kind and greyed out when it doesn't. Server component; plain data in, no lookups.

const I = { width: 26, height: 26, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
const ICONS = {
  pack: <svg {...I}><path d="M7 3h10l-1 2 1 2v10l-1 2 1 2H7l1-2-1-2V7l1-2z" /><path d="M10 10.5l2-1.5 2 1.5-.8 2.5h-2.4z" /></svg>,
  box: <svg {...I}><path d="M3 8l9-4 9 4v9l-9 4-9-4z" /><path d="M3 8l9 4 9-4M12 12v9" /></svg>,
  etb: <svg {...I}><rect x="4" y="9" width="16" height="11" rx="1" /><path d="M3 5.5h18V9H3z" /><path d="M10 14.5h4" /></svg>,
  bundle: <svg {...I}><rect x="4" y="13" width="16" height="7" rx="1" /><rect x="6" y="8" width="12" height="5" rx="1" /><rect x="8" y="4" width="8" height="4" rx="1" /></svg>,
  blister: <svg {...I}><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="3" r="1" /><rect x="8" y="8" width="8" height="10" rx="2" /></svg>,
  tin: <svg {...I}><ellipse cx="12" cy="6" rx="7" ry="2.5" /><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" /><path d="M5 9c0 1.4 3.1 2.5 7 2.5S19 10.4 19 9" /></svg>,
  collection: <svg {...I}><rect x="3" y="9" width="18" height="11" rx="1" /><path d="M3 9l2-4h14l2 4" /><path d="M12 11.5l1.2 2.4 2.6.3-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.3z" /></svg>,
  battle: <svg {...I}><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></svg>,
  deck: <svg {...I}><rect x="7" y="4" width="12" height="16" rx="1.5" /><path d="M5 6.5v12A1.5 1.5 0 0 0 6.5 20" /><path d="M3 9v9.5A1.5 1.5 0 0 0 4.5 20" /></svg>,
  upc: <svg {...I}><path d="M6 4h12l3 5-9 11L3 9z" /><path d="M3 9h18M9 4l3 5 3-5M12 9v11" /></svg>,
  spc: <svg {...I}><path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /><path d="M12 8.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z" /></svg>,
  gift: <svg {...I}><rect x="3" y="9" width="18" height="11" rx="1" /><path d="M3 9h18M12 9v11" /><path d="M12 9c-2-4-6-4-6-2s4 2 6 2c2 0 6 0 6-2s-4-2-6 2" /></svg>,
};

// Kinds of product, matched on the product's name, first match wins (a blister before a pack: "Booster 3 Pack"). "only": which games list the kind.
const KINDS = [
  { key: "etb", label: "Elite Trainer Box", icon: "etb", re: /elite trainer box/i, only: "pokemon" },
  { key: "box", label: "Booster Box", icon: "box", re: /booster (box|display)(?! case)/i },
  { key: "bundle", label: "Booster Bundle", icon: "bundle", re: /bundle/i, only: "pokemon" },
  { key: "blister", label: "Blister", icon: "blister", re: /blister|checklane|\b3[- ]?pack|\b2[- ]?pack|single pack/i, only: "pokemon" },
  { key: "pack", label: "Booster Pack", icon: "pack", re: /booster pack|sleeved booster|\bpack$/i },
  { key: "battle", label: "Build & Battle", icon: "battle", re: /build (&|and) battle|prerelease/i },
  { key: "tin", label: "Tin", icon: "tin", re: /\btins?\b/i, only: "pokemon" },
  { key: "spc", label: "Super-Premium", icon: "spc", re: /super[- ]?premium/i, only: "pokemon" },
  { key: "upc", label: "Ultra-Premium", icon: "upc", re: /ultra[- ]?premium/i, only: "pokemon" },
  { key: "collection", label: "Collection", icon: "collection", re: /collection|premium|box\b/i, only: "pokemon" },
  { key: "deck", label: "Decks", icon: "deck", re: /starter|\bdecks?\b/i },
  { key: "gift", label: "Gift Box / Trove", icon: "gift", re: /gift|trove|collector/i, only: "tcg" },
];

const isMulti = (name) => /\b(case|display case)\b/i.test(name); // a case of boxes isn't its own kind

/** Which kinds of sealed product the set has: [{ key, label, icon, count, from }] for every kind the game uses. */
export function productKinds(sealed, game = "pokemon") {
  const kinds = KINDS.filter((k) => !k.only || k.only === game).map((k) => ({ ...k, count: 0, from: null }));
  for (const p of sealed || []) {
    if (isMulti(p.name)) continue;
    const k = kinds.find((x) => x.re.test(p.name));
    if (!k) continue;
    k.count++;
    const price = p.prices?.market;
    if (Number.isFinite(price) && price > 0 && (k.from == null || price < k.from)) k.from = price;
  }
  return kinds;
}

/**
 * Card counts from the cards' numbers: the main set (each number up to the printed total once), secret rares (each number
 * past it once: "199/165") and the rest, other versions of those numbers (Poké Ball and Master Ball patterns, stamps) or
 * cards with no printed total (Star Wars Hyperspace "315"). The printed total is the most common number after the slash.
 */
export function cardCounts(cards, set) {
  const list = cards || [];
  const nums = list.map((c) => String(c.number || "").match(/^\D*?(\d+)\s*\/\s*\D*?(\d+)/));
  const withTotal = nums.filter(Boolean);
  if (withTotal.length >= Math.min(10, list.length / 2)) { // enough cards print the total ("1/272"; Hyperspace "315" doesn't)
    const tally = new Map();
    for (const m of withTotal) tally.set(Number(m[2]), (tally.get(Number(m[2])) || 0) + 1);
    const printed = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const inSet = new Set();
    const past = new Set();
    nums.forEach((m) => { if (m && Number(m[2]) === printed) (Number(m[1]) <= printed ? inSet : past).add(Number(m[1])); });
    const main = inSet.size, secret = past.size;
    return { total: list.length, main, secret, other: list.length - main - secret, printed };
  }
  const total = list.length || set?.total || null;
  const printed = set?.printedTotal || null;
  if (!total) return null;
  return { total, main: printed && printed <= total ? printed : total, secret: printed && total > printed ? total - printed : 0, other: 0, printed };
}

const fmtDate = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
function ago(d) {
  const days = Math.round((Date.now() - new Date(`${String(d).slice(0, 10)}T12:00:00`).getTime()) / 86400000);
  if (days < 0) return days > -2 ? "out tomorrow" : days > -60 ? `out in ${-days} days` : `out in ${Math.round(-days / 30)} months`;
  if (days < 2) return "out today";
  if (days < 60) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

/**
 * set: { releaseDate, total, printedTotal }; cards: the set's cards (or null when not loaded); sealed: its sealed
 * products (or null); game: "pokemon" or "tcg" (Star Wars, Lorcana); otherLabel: what the other versions are called
 * (Pokémon: variants; Star Wars, Lorcana: special versions); sealedHref: where the product icons go (the sealed list further down).
 */
export default function SetFacts({ set, cards, sealed, game = "pokemon", otherLabel = "Variants", sealedHref = "#sealed" }) {
  const counts = cardCounts(cards, set);
  const kinds = sealed ? productKinds(sealed, game) : null;
  const released = set?.releaseDate ? String(set.releaseDate).slice(0, 10) : null;
  if (!released && !counts && !kinds) return null;
  return (
    <section className="set-facts" aria-label="About this set">
      {released && (
        <div className="set-fact">
          <span className="set-fact-label">{new Date(`${released}T12:00:00`) > new Date() ? "Releases" : "Released"}</span>
          <b>{fmtDate(released)}</b>
          <span className="muted small">{ago(released)}</span>
        </div>
      )}
      {counts && (
        <div className="set-fact">
          <span className="set-fact-label">Cards</span>
          <b>{counts.total}</b>
          <span className="set-fact-split">
            <span><i className="dot main" />{counts.main} main set</span>
            {counts.secret > 0 && <span><i className="dot secret" />{counts.secret} secret {counts.secret === 1 ? "rare" : "rares"}</span>}
            {counts.other > 0 && <span title="Other versions of the set's numbers: Poké Ball and Master Ball patterns, stamps, Hyperspace and Showcase..."><i className="dot other" />{counts.other} {otherLabel.toLowerCase()}</span>}
          </span>
          {counts.secret + counts.other > 0 && (
            <span className="set-fact-bar" aria-hidden="true">
              <i className="main" style={{ width: `${(counts.main / counts.total) * 100}%` }} />
              <i className="secret" style={{ width: `${(counts.secret / counts.total) * 100}%` }} />
              <i className="other" style={{ width: `${(counts.other / counts.total) * 100}%` }} />
            </span>
          )}
        </div>
      )}
      {kinds && (
        <div className="set-fact set-fact-products">
          <span className="set-fact-label">Sealed products</span>
          <ul className="set-kinds">
            {kinds.map((k) => (
              <li key={k.key} className={k.count ? "on" : "off"}
                title={k.count ? `${k.label}: ${k.count} ${k.count === 1 ? "product" : "products"}${k.from ? `, from ${money(k.from)}` : ""}` : `No ${k.label} for this set`}>
                {k.count ? <a href={sealedHref}>{ICONS[k.icon]}<span>{k.label}</span></a> : <>{ICONS[k.icon]}<span>{k.label}</span></>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
