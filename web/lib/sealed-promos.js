// Which promo cards a sealed product comes with, read from TCGplayer's product description ("1 foil promo card
// featuring Umbreon ex", "a promotional card of Togetic") and matched to the cards in the era's promo set. No server or
// database here (lib/sealed-contents.js fetches and saves): plain functions, checked against real listings.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", eacute: "é" };

/** The description as plain lines: tags out, entities decoded, one line per bullet. */
export function descriptionLines(html) {
  return String(html || "")
    .replace(/<br\s*\/?>|<\/(p|li|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|[a-z]+);/gi, (m, e) => (e[0] === "#" ? String.fromCharCode(Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/\uFFFD/g, "é")
    .split(/\n|\u2022|\u00B7/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const PC = /pok[eé]mon center/i;

/**
 * The Pokémon named as promo cards: "1 foil promo card featuring Pikachu" -> Pikachu; "3 foil promo cards featuring
 * Pikachu, Eevee, and Snorlax" -> three; "a promotional card of Togetic" -> Togetic. pc: the line says it's the
 * Pokémon Center version ("Eevee with a Pokémon Center logo"). Lines that name no card ("1 of 4 unique foil promo
 * cards") give nothing.
 */
export function promoNames(html) {
  const out = [];
  for (const line of descriptionLines(html)) {
    if (/code card/i.test(line)) continue;
    const m = line.match(/promo(?:tional)?\s+cards?\s+(?:featuring|of|with)\s+(.+?)(?:\.(?:\s|$)|;|$)/i);
    if (!m) continue;
    const pc = PC.test(line);
    const names = m[1].replace(/\s+with an?\s+.*$/i, "").split(/\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/i)
      .map((n) => n.replace(/^(a|an|the)\s+/i, "").replace(/\s*\(.*$/, "").trim()).filter((n) => n && n.length <= 40);
    for (const name of names) if (!out.some((o) => o.name === name && o.pc === pc)) out.push({ name, pc });
  }
  // "Eevee" and "Eevee with a Pokémon Center logo" in one listing: it's the Pokémon Center version.
  return out.filter((o) => o.pc || !out.some((x) => x.pc && x.name === o.name));
}

const base = (name) => String(name || "").split(" - ")[0].replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
const num = (p) => Number(String(p.number || "").match(/\d+/)?.[0]) || null; // "093" -> 93, "SWSH276" -> 276
const tagOf = (p) => (String(p.name).match(/\(([^)]*)\)\s*$/)?.[1] || "").toLowerCase();
const SPECIAL = /staff|winner|prerelease|pre-release|league|championship/;

/**
 * The promo set's cards that match the names: for each name, the cards called that (or that plus a suffix like
 * "ex"), the product's own tagged ones first ("Umbreon ex - 110 (30th Celebration)"). Staff, Winner and other special
 * stamps are left out; Pokémon Center versions only when the listing says so. When a name still matches several
 * cards: for an Elite Trainer Box, the one that also has a Pokémon Center version (the ETB promo); then the one
 * numbered nearest the product's other promos (TCGplayer numbers them together), then the one listed nearest the
 * product, then the lower number.
 * promos: [{ id, name, number }]; setName: the product's set label ("30th Celebration"); sealedId, productName: the product.
 */
export function matchPromos(names, promos, { setName = "", sealedId = null, productName = "" } = {}) {
  const tag = String(setName || "").toLowerCase();
  const tagged = (p) => tag && tagOf(p) === tag;
  const etb = /elite trainer box/i.test(productName);
  const hasPcTwin = (p) => promos.some((q) => q !== p && base(q.name) === base(p.name) && num(q) === num(p) && PC.test(tagOf(q)));
  const picks = names.map(({ name, pc }) => {
    const want = name.toLowerCase();
    const exact = promos.filter((p) => base(p.name) === want);
    const loose = promos.filter((p) => base(p.name).startsWith(`${want} `));
    // The product's own tagged promos win ("Pikachu" -> "Pikachu ex - 109 (30th Celebration)", not an older Pikachu).
    const own = [...exact, ...loose].filter(tagged);
    if (own.length) return own;
    let hits = exact.length ? exact : loose;
    hits = hits.filter((p) => !SPECIAL.test(tagOf(p)));
    const pcHits = hits.filter((p) => PC.test(tagOf(p)));
    hits = pc && pcHits.length ? pcHits : hits.filter((p) => !PC.test(tagOf(p)) && !/exclusive/.test(tagOf(p)));
    if (etb && hits.length > 1) { const twins = hits.filter(hasPcTwin); if (twins.length) hits = twins; }
    return hits;
  });
  const anchors = picks.filter((h) => h.length === 1).map((h) => num(h[0])).filter(Boolean);
  const chosen = new Set();
  for (const hits of picks) {
    if (hits.length <= 1) { hits.forEach((p) => chosen.add(p.id)); continue; }
    const dist = (p) => (anchors.length && num(p) ? Math.min(...anchors.map((a) => Math.abs(a - num(p))))
      : sealedId && /^\d+$/.test(String(p.id)) ? Math.abs(Number(p.id) - Number(sealedId)) : 0);
    const best = Math.min(...hits.map(dist));
    // Still a tie: a product's promos are numbered as a run, so the lower number (listed just before its partner) wins.
    const tied = hits.filter((p) => dist(p) === best);
    const low = Math.min(...tied.map((p) => num(p) ?? Infinity));
    (Number.isFinite(low) ? tied.filter((p) => num(p) === low) : tied).forEach((p) => chosen.add(p.id));
  }
  return [...chosen];
}
