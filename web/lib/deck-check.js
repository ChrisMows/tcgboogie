// Check a deck (app/app/decks/check): read a pasted list, check it's legal in Standard, work out its opening-hand odds,
// and compare it with the decks winning tournaments. Pure functions: the card facts, top lists and prices are passed
// in (lib/meta.js reads them), so this file has no database or network code and can be tested on its own.

export const DECK_SIZE = 60;
const HAND = 7;
const PRIZES = 6;
const BASIC_ENERGY = /^(basic\s+)?(\{[a-z]\}|grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
const isBasicEnergy = (name) => BASIC_ENERGY.test(String(name).trim());
const ENERGY_LETTER = { G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", Y: "Fairy" };

/**
 * A list as Pokémon TCG Live (and Limitless) export it:
 *   Pokémon: 12
 *   4 Dreepy TWM 128
 *   Trainer: 36 ...  Energy: 12 ...  "6 Basic {P} Energy SVE 5"
 * Section headings say which part a card is in; lines without a set code still count (matched by name only).
 * Returns { cards: [{ count, name, set, number, part }], skipped: [lines it couldn't read] }.
 */
export function parseList(text) {
  const cards = [];
  const skipped = [];
  let part = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^(pok[eé]mon|trainers?|energy|energies)\s*(?:[:(-]\s*\d*\)?)?\s*$/i);
    if (head) { part = /^pok/i.test(head[1]) ? "pokemon" : /^train/i.test(head[1]) ? "trainer" : "energy"; continue; }
    if (/^(total cards|total)\b/i.test(line)) continue;
    const m = line.match(/^(\d{1,2})x?\s+(.+?)(?:\s+([A-Z][A-Z0-9-]{1,5})\s+([A-Z]{0,3}\d{1,3}[a-z]?))?$/);
    if (!m) { skipped.push(line); continue; }
    let name = m[2].trim().replace(/\s+/g, " ");
    name = name.replace(/^basic\s+\{([a-z])\}\s+energy$/i, (_, l) => `${ENERGY_LETTER[l.toUpperCase()] || l} Energy`);
    cards.push({ count: Number(m[1]), name, set: m[3] || "", number: m[4] ? m[4].replace(/^0+(?=\w)/, "") : "", part });
  }
  return { cards, skipped };
}

/** A parsed list in the shape tournament lists use: { pokemon: [], trainer: [], energy: [] }. Unsorted cards go by their facts. */
export function toDecklist(cards, facts = new Map()) {
  const out = { pokemon: [], trainer: [], energy: [] };
  for (const c of cards) {
    const f = facts.get(factKey(c));
    const part = c.part || (f?.category === "Pokemon" ? "pokemon" : f?.category === "Energy" || isBasicEnergy(c.name) ? "energy" : "trainer");
    out[part].push({ count: c.count, set: c.set, number: c.number, name: c.name });
  }
  return out;
}
export const factKey = (c) => `${c.set}|${String(c.number).replace(/^0+(?=\w)/, "")}`;
const allCards = (d) => [...(d.pokemon || []), ...(d.trainer || []), ...(d.energy || [])];

/**
 * Standard legality. facts: Map "SET|number" -> { category, stage, legalStandard, aceSpec, regulationMark }. legalNames:
 * lowercased names with a legal print (lib/meta.js legalNames), so older prints of reprinted cards aren't flagged.
 * Returns { ok, problems: [{ level: "bad" | "warn", text }] }. Unknown cards are a warning, not a failure.
 */
export function checkLegal(decklist, facts = new Map(), legalNames = new Set()) {
  const problems = [];
  const cards = allCards(decklist);
  const total = cards.reduce((s, c) => s + c.count, 0);
  if (total !== DECK_SIZE) problems.push({ level: "bad", text: `The deck has ${total} cards. A Standard deck has exactly ${DECK_SIZE}.` });
  const byName = new Map();
  for (const c of cards) if (!isBasicEnergy(c.name)) byName.set(c.name.toLowerCase(), { name: c.name, n: (byName.get(c.name.toLowerCase())?.n || 0) + c.count });
  for (const { name, n } of byName.values()) if (n > 4) problems.push({ level: "bad", text: `${n} copies of ${name}. You can play at most 4 cards with the same name (Basic Energy aside).` });
  const ace = cards.filter((c) => facts.get(factKey(c))?.aceSpec);
  const aceCount = ace.reduce((s, c) => s + c.count, 0);
  if (aceCount > 1) problems.push({ level: "bad", text: `${aceCount} ACE SPEC cards (${ace.map((c) => c.name).join(", ")}). A deck can have only 1.` });
  const mons = decklist.pokemon || [];
  const known = mons.filter((c) => facts.get(factKey(c))?.stage);
  const basics = mons.filter((c) => facts.get(factKey(c))?.stage === "Basic");
  if (!mons.length) problems.push({ level: "bad", text: "There are no Pokémon. A deck needs at least one Basic Pokémon." });
  else if (known.length === mons.length && !basics.length) problems.push({ level: "bad", text: "There are no Basic Pokémon. A deck needs at least one." });
  for (const c of cards) {
    const f = facts.get(factKey(c));
    if (f?.legalStandard !== false || isBasicEnergy(c.name)) continue;
    const reprinted = legalNames.has(c.name.toLowerCase());
    const isMon = (decklist.pokemon || []).includes(c);
    if (reprinted && !isMon) continue; // an older print of a Trainer or Energy with a legal reprint is fine
    if (reprinted) problems.push({ level: "warn", text: `This print of ${c.name} (${c.set} ${c.number}) has rotated, but a newer print is legal. It's fine if its attacks and Ability match the newer one.` });
    else problems.push({ level: "bad", text: `${c.name} (${c.set} ${c.number}) isn't legal in Standard${f.regulationMark ? ` (regulation mark ${f.regulationMark})` : ""}.` });
  }
  const unknown = cards.filter((c) => !isBasicEnergy(c.name) && (!c.set || !facts.get(factKey(c))?.category));
  if (unknown.length) problems.push({ level: "warn", text: `We couldn't check ${unknown.length === 1 ? unknown[0].name : `${unknown.length} cards`} (${unknown.length === 1 ? "no set code we know" : unknown.slice(0, 4).map((c) => c.name).join(", ") + (unknown.length > 4 ? "…" : "")}): their legality isn't confirmed.` });
  return { ok: !problems.some((p) => p.level === "bad"), total, problems };
}

// Hypergeometric odds: choose(n, k) for the small numbers a 60-card deck needs.
function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}
/** Chance that `draw` cards from a `deck`-card deck include at least one of `copies` copies. */
export const atLeastOne = (copies, draw, deck = DECK_SIZE) => 1 - choose(deck - copies, draw) / choose(deck, draw);
/** Chance that all `copies` copies are among the 6 Prize cards. */
export const allPrized = (copies, deck = DECK_SIZE) => choose(PRIZES, copies) / choose(deck, copies);

/**
 * Opening odds: mulligan chance (no Basic Pokémon in 7), and for each line the chance to see one in the first 8
 * cards (opening hand plus the first draw), plus the risk that every copy of a 1- or 2-of is prized.
 */
export function openingOdds(decklist, facts = new Map()) {
  const basics = (decklist.pokemon || []).filter((c) => facts.get(factKey(c))?.stage === "Basic").reduce((s, c) => s + c.count, 0);
  const lines = new Map();
  for (const c of allCards(decklist)) {
    if (isBasicEnergy(c.name)) continue;
    const k = c.name.toLowerCase();
    lines.set(k, { name: c.name, count: (lines.get(k)?.count || 0) + c.count });
  }
  const byLine = [...lines.values()];
  return {
    basics,
    mulligan: basics ? choose(DECK_SIZE - basics, HAND) / choose(DECK_SIZE, HAND) : null,
    seen: byLine.filter((l) => l.count >= 2).sort((a, b) => b.count - a.count).slice(0, 10).map((l) => ({ ...l, chance: atLeastOne(l.count, HAND + 1) })),
    prized: byLine.filter((l) => l.count <= 2).sort((a, b) => a.count - b.count).slice(0, 8).map((l) => ({ ...l, chance: allPrized(l.count) })),
  };
}

/** How alike two lists are: copies shared card-for-card (by name), out of 60. */
export function similarity(a, b) {
  const counts = (d) => {
    const m = new Map();
    for (const c of allCards(d)) m.set(c.name.toLowerCase(), (m.get(c.name.toLowerCase()) || 0) + c.count);
    return m;
  };
  const x = counts(a), y = counts(b);
  let shared = 0;
  for (const [k, n] of x) shared += Math.min(n, y.get(k) || 0);
  return shared / DECK_SIZE;
}

/** The top decks most like this list, best first: [{ archetype, name, similarity }]. featured: Map archetype -> { decklist }. */
export function closestDecks(decklist, archetypes, featured, limit = 3) {
  return archetypes
    .map((a) => ({ archetype: a.archetype, name: a.name, similarity: featured.get(a.archetype)?.decklist ? similarity(decklist, featured.get(a.archetype).decklist) : 0 }))
    .filter((a) => a.similarity > 0)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

/**
 * Against an archetype's core cards (lib/meta.js coreCards): staples it's missing (in 60%+ of winning lists) and its
 * own unusual picks (in under 15% of them, or none).
 */
export function compareWithCore(decklist, core) {
  const mine = new Map();
  for (const c of allCards(decklist)) mine.set(c.name.toLowerCase(), (mine.get(c.name.toLowerCase()) || 0) + c.count);
  const coreBy = new Map(core.map((c) => [c.name.toLowerCase(), c]));
  return {
    missing: core.filter((c) => c.inclusion >= 0.6 && !mine.has(c.name.toLowerCase())).slice(0, 10),
    fewer: core.filter((c) => c.inclusion >= 0.6 && mine.has(c.name.toLowerCase()) && mine.get(c.name.toLowerCase()) < c.usual)
      .map((c) => ({ ...c, mine: mine.get(c.name.toLowerCase()) })).slice(0, 10),
    unusual: [...mine.keys()].filter((k) => !isBasicEnergy(k) && (coreBy.get(k)?.inclusion ?? 0) < 0.15)
      .map((k) => ({ name: allCards(decklist).find((c) => c.name.toLowerCase() === k).name, inclusion: coreBy.get(k)?.inclusion ?? 0 })).slice(0, 10),
  };
}

/**
 * What the cards a member is missing would cost. match: lib/meta.js matchList result. prices: { exact: Map "SET|n" ->
 * price, byName: Map lowercased name -> { price } } (Trainers and Energy: the cheapest print with that name).
 */
/** One copy's price: Pokémon by set and number, Trainers and Energy by the cheapest print with the name. */
export const priceOf = (c, prices) => c.part === "pokemon" ? prices.exact.get(factKey(c)) ?? null
  : prices.byName.get(c.name.toLowerCase())?.price ?? prices.exact.get(factKey(c)) ?? null;

export function costToFinish(match, prices) {
  let total = 0, unpriced = 0;
  const cards = [];
  for (const c of match.cards) {
    const need = c.count - c.have;
    if (need <= 0) continue;
    const each = priceOf(c, prices);
    if (each === null) unpriced += need; else total += each * need;
    cards.push({ ...c, need, each });
  }
  return { total: Math.round(total * 100) / 100, unpriced, cards: cards.sort((a, b) => (b.each ?? 0) * b.need - (a.each ?? 0) * a.need) };
}

/**
 * Swaps that use cards the member already owns: for each flex card they'd have to buy (a Trainer or Energy that under
 * 60% of this deck's winning lists play), a card they own that 15%+ of those lists play instead, of the same kind
 * (Supporter for Supporter, Item for Item...; facts: Map "SET|n" -> { trainerType }). Pokémon and staples are left alone.
 * ownedQty: Map lowercased name -> copies owned. Most money saved first.
 */
export function suggestSwaps(match, core, ownedQty, prices, facts = new Map(), limit = 6) {
  const inList = new Set(match.cards.map((c) => c.name.toLowerCase()));
  const coreBy = new Map(core.map((c) => [`${c.part}|${c.name.toLowerCase()}`, c]));
  const kind = (c) => facts.get(factKey(c))?.trainerType || null;
  const needs = match.cards
    .filter((c) => c.part !== "pokemon" && c.have < c.count && !isBasicEnergy(c.name))
    .map((c) => ({ ...c, need: c.count - c.have, each: priceOf(c, prices), inclusion: coreBy.get(`${c.part}|${c.name.toLowerCase()}`)?.inclusion ?? 0 }))
    .filter((c) => c.inclusion < 0.6)
    .sort((a, b) => (b.each ?? 0) * b.need - (a.each ?? 0) * a.need);
  const options = core.filter((o) => o.part !== "pokemon" && !inList.has(o.name.toLowerCase()) && o.inclusion >= 0.15 && !isBasicEnergy(o.name));
  const used = new Set();
  const out = [];
  for (const c of needs) {
    const o = options.find((x) => x.part === c.part && !used.has(x.name) && (ownedQty.get(x.name.toLowerCase()) || 0) >= c.need
      && (!kind(c) || !kind(x) || kind(c) === kind(x)));
    if (!o) continue;
    used.add(o.name);
    out.push({
      out: { name: c.name, set: c.set, number: c.number, need: c.need, each: c.each, inclusion: c.inclusion },
      in: { name: o.name, set: o.set, number: o.number, inclusion: o.inclusion, owned: ownedQty.get(o.name.toLowerCase()) },
      saves: Math.round((c.each ?? 0) * c.need * 100) / 100,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** A list as text Pokémon TCG Live imports (Import deck), with section totals. */
export function toPtcgl(decklist) {
  const lines = [];
  for (const [part, label] of [["pokemon", "Pokémon"], ["trainer", "Trainer"], ["energy", "Energy"]]) {
    const cards = decklist?.[part] || [];
    if (!cards.length) continue;
    if (lines.length) lines.push("");
    lines.push(`${label}: ${cards.reduce((n, c) => n + c.count, 0)}`);
    for (const c of cards) lines.push(`${c.count} ${c.name}${c.set ? ` ${c.set} ${c.number}` : ""}`);
  }
  return lines.join("\n");
}
