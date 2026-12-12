import "server-only";
import { gradeName, itemLabel, marketValue, nmPrice, unitValue } from "@/lib/collection";
import { cardSearchQuery, ebaySearch } from "@/lib/ebay-link";
import { getSetCards } from "@/lib/catalog";
import { toppsSetByName, toppsSetCards } from "@/lib/topps";
import { tcgSetByName } from "@/lib/tcg-games";
import { gradeWords } from "@/components/CardThumb";

// The binder view (components/SaleBinder.js): a member's copies as binder pockets with a details table below. Used by
// the binder page (app/app/collection/binders/[id]) and by shared "for sale" links (lib/collection-share.js). A row is
// one copy (or a card from the set the member doesn't own: missing); a slot is one pocket.

// Where a grader lets anyone look a cert number up (others show the number only).
const CERT_LOOKUP = {
  PSA: (n) => `https://www.psacard.com/cert/${encodeURIComponent(n)}`,
  CGC: (n) => `https://www.cgccards.com/certlookup/${encodeURIComponent(n)}/`,
};

/** "PSA 10" + "GEM MT", "Holofoil · NM", "Sealed promo", "Sealed": the Grade / Condition column. */
function gradeCell(it) {
  if (it.kind === "graded") return { main: gradeName(it.grader, it.grade), sub: gradeWords(it.grader, it.grade) || null, graded: true };
  if (it.kind === "sealed") return { main: "Sealed", sub: null };
  if (it.sealedPromo) return { main: "Sealed promo", sub: it.printing || null };
  return { main: itemLabel(it), sub: null };
}

/**
 * One copy as a binder row. p: its product (slim) or undefined; changes: its per-range price changes, or null.
 * The value is today's market price when there is one, else the copy's saved value (own: the member's own value).
 */
export function binderRow(it, p, changes) {
  const mv = p ? marketValue(p, it) : null;
  const value = mv ?? unitValue(it);
  const sealedProduct = it.kind === "sealed" || it.productType === "sealed";
  const grade = it.kind === "graded" ? ` ${it.grader} ${it.grade}` : "";
  const query = sealedProduct ? it.name : `${cardSearchQuery({ name: it.name, number: it.number || " ", setName: it.setName, language: p?.language })}${grade}`.trim();
  const cert = it.kind === "graded" && it.certNumber ? String(it.certNumber) : null;
  return {
    id: it.id, productId: it.productId, name: it.name, setName: it.setName || null, number: it.number || null, image: it.image || p?.image || null,
    kind: it.kind, productType: it.productType, printing: it.printing || null, condition: it.condition || null,
    grader: it.grader || null, grade: it.grade || null, certNumber: cert, sealedPromo: Boolean(it.sealedPromo),
    quantity: it.quantity, value, own: mv === null && it.customValue != null && it.unitValue == null,
    change30: changes?.[30] ?? null, cell: gradeCell(it),
    links: {
      ebaySold: ebaySearch(query, { sold: true, sealed: sealedProduct, source: "binder" }),
      tcgplayer: it.tcgplayerUrl || p?.tcgplayerUrl || null,
      cert: cert && CERT_LOOKUP[it.grader] ? CERT_LOOKUP[it.grader](cert) : null,
    },
  };
}

/** A card from the set the member doesn't own: an empty pocket (its art greyed) and a muted table row. */
function missingRow(c) {
  return {
    id: `m-${c.id}`, productId: c.id, name: c.name, setName: c.setName || null, number: c.number || null, image: c.image || null,
    kind: "raw", productType: "card", quantity: 0, value: nmPrice(c), change30: null, missing: true,
    cell: { main: "Not owned", sub: null }, links: { ebaySold: ebaySearch(cardSearchQuery({ name: c.name, number: c.number || " ", setName: c.setName }), { sold: true, source: "binder" }), tcgplayer: c.tcgplayerUrl || null, cert: null },
  };
}

// The pocket's copy when a card has several: a slab first, then a sealed promo, then the most valuable.
const rank = (r) => (r.kind === "graded" ? 2 : r.sealedPromo ? 1 : 0);
const best = (rows) => [...rows].sort((a, b) => rank(b) - rank(a) || (b.value ?? 0) - (a.value ?? 0))[0];

/** An ordinary binder's pockets: one copy each, most valuable first. */
export function copySlots(rows) {
  return [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name))
    .map((r) => ({ key: String(r.id), show: r, rows: [r] }));
}

/**
 * Any game's set, by its full name: { game: "pokemon" | "topps" | "tcg" } or null for a name that isn't a set.
 * Topps and the TCGCSV games (Star Wars, Lorcana) come with the code or a free daily copy; Pokémon is checked by the
 * caller against listSets (lib/catalog.js).
 */
export async function setKind(setName) {
  if (toppsSetByName(setName)) return "topps";
  if (await tcgSetByName(setName).catch(() => null)) return "tcg";
  return "pokemon";
}

/** A set's cards in number order, from whichever game it belongs to (sealed products left out). */
async function setCardList(setName, savedOnly) {
  if (toppsSetByName(setName)) return toppsSetCards(setName);
  const tcg = await tcgSetByName(setName).catch(() => null);
  if (tcg) return (await tcg.game.setCards(setName)) || null;
  return getSetCards(setName, { savedOnly });
}

const numKey = (c) => { const n = String(c.number || "").split("/")[0]; const d = parseInt(n.replace(/\D/g, ""), 10); return [n.replace(/\d/g, ""), Number.isFinite(d) ? d : 1e9]; };
const byNumber = (a, b) => { const [pa, na] = numKey(a), [pb, nb] = numKey(b); return pa.localeCompare(pb) || na - nb; };
const sealedRow = (r) => r.kind === "sealed" || r.productType === "sealed";

/**
 * A set binder's pockets: sealed products the member owns from the set first, then every card in the set in number
 * order, the member's copies of it in its pocket (the best one shows, the count on its badge) and an empty pocket for
 * each card they don't have. Copies from the set that the set list doesn't include (a card added since) come after.
 * Works for every game (Pokémon, Topps, Star Wars, Lorcana). savedOnly: no price-service credits (shared pages).
 * Returns { slots, have, total, toComplete } or null when the set didn't load.
 */
export async function setSlots(setName, rows, { savedOnly = false } = {}) {
  const cards = (await setCardList(setName, savedOnly).catch(() => null))?.filter((c) => (c.type || "card") !== "sealed");
  if (!cards?.length) return null;
  cards.sort(byNumber);
  const mine = new Map();
  for (const r of rows) mine.set(r.productId, [...(mine.get(r.productId) || []), r]);
  const pocket = (id, copies) => ({ key: id, show: { ...best(copies), quantity: copies.reduce((n, r) => n + r.quantity, 0) }, rows: copies });
  // Sealed first, most valuable first (they don't count toward the set's completion).
  const sealedSlots = [...mine].filter(([, copies]) => copies.every(sealedRow))
    .map(([id, copies]) => { mine.delete(id); return pocket(id, copies); })
    .sort((a, b) => (b.show.value ?? 0) - (a.show.value ?? 0));
  const cardSlots = cards.map((c) => {
    const copies = mine.get(c.id);
    mine.delete(c.id);
    if (!copies) { const r = missingRow(c); return { key: c.id, show: r, rows: [r], missing: true }; }
    return pocket(c.id, copies);
  });
  for (const [id, copies] of mine) cardSlots.push(pocket(id, copies));
  const missing = cardSlots.filter((s) => s.missing);
  return { slots: [...sealedSlots, ...cardSlots], have: cardSlots.length - missing.length, total: cardSlots.length,
    toComplete: missing.reduce((v, s) => v + (s.show.value ?? 0), 0) };
}

/** The copies a set binder holds: everything owned from that set, sealed products included. */
export function inSet(items, setName) {
  return items.filter((it) => it.list === "owned" && it.setName === setName);
}
