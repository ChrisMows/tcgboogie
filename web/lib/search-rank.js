// Where Star Wars: Unlimited and Lorcana cards (lib/tcgcsv.js) go among the Pokémon results of a search. Plain
// functions (no server, no database), shared by the search itself (lib/card-requests.js) and the check that runs after
// every daily import (lib/tcgcsv.js), so the check tests the same ranking members get.
//
// Dec 2026: a Star Wars card typed out with its name and number ("asajj ventress 1/272") could be missing, because
// other games only came first when the search named one of a hard-coded list of sets, and otherwise only showed when
// Pokémon found fewer than 4 cards. The Pokémon price service matches loosely, so it nearly always finds 4. Now every
// result is scored on how well it matches what was typed, and a better match wins whatever its game.

const STOP = new Set(["card", "cards", "the", "of", "a", "and", "star", "wars", "swu", "unlimited", "disney", "lorcana", "pokemon",
  "foil", "holo", "normal", "english", "eng", "tcg", "japanese", "japan", "jp", "jpn"]);

// Words that name a kind of product, not which one: a near match must match some other word too.
export const TYPE_WORDS = new Set(["booster", "box", "boxes", "pack", "packs", "case", "display", "bundle", "elite", "trainer", "collection",
  "premium", "ultra", "special", "tin", "tins", "mini", "blister", "deck", "decks", "set", "starter", "battle", "build", "kit", "prerelease", "sealed"]);

const plain =(s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const unzero = (n) => n.replace(/^0+(?=\d)/, "");

/** The search's name words and its first number ("Asajj Ventress 001/272" -> ["asajj", "ventress"], "1"). */
export function searchParts(q) {
  const ws = plain(q).split(" ").filter(Boolean);
  const nums = ws.filter((w) => /^\d+$/.test(w));
  return { names: ws.filter((w) => !/^\d+$/.test(w) && !STOP.has(w)), number: nums.length ? unzero(nums[0]) : null };
}

/** Does the card's number match? "1/272", "001/272", "SOR 010" all match 1 or 10 as typed, never as a prefix. */
export function numberMatches(p, number) {
  if (!number) return false;
  return plain(p?.number).split(" ").some((part) => /^\d+$/.test(part) && unzero(part) === number);
}

/**
 * How well a result matches the search, by its name and set ("m7 booster box"): 3 every name word is there and the
 * number matches, 2 every name word is there (the number, if typed, doesn't match), 1.5 all but one of 3+ name words
 * ("mega abyss pack" -> Abyss Eye Booster Pack), 1 the number matches, 0 none of these.
 */
export function matchQuality(p, parts) {
  const text = ` ${plain(p?.name)} ${plain(p?.setName)} `;
  const lost = parts.names.filter((w) => !text.includes(` ${w}`)); // a half-typed word counts
  const missed = lost.length;
  const named = parts.names.length > 0 && missed === 0;
  const num = numberMatches(p, parts.number);
  const near = parts.names.length >= 3 && missed === 1 && parts.names.some((w) => w !== lost[0] && !TYPE_WORDS.has(w));
  return named && (num || !parts.number) ? 3 : named ? 2 : near ? 1.5 : num ? 1 : 0;
}

/**
 * The Pokémon results (regular, already in order) with the other games' cards (others) slotted in after the Pokémon
 * results that match the search as well or better, so an exact Star Wars match comes before loose Pokémon ones and
 * after exact Pokémon ones. Weak game matches (no name match) only show when the Pokémon results are few.
 */
export function mergeOtherGames(q, regular, others) {
  const parts = searchParts(q);
  const scored = others.map((p) => ({ p, s: matchQuality(p, parts) })).sort((a, b) => b.s - a.s);
  const strong = scored.filter((x) => x.s >= 1.5);
  const weak = scored.filter((x) => x.s < 1.5).map((x) => x.p);
  // Each goes right after the last Pokémon result matching at least as well (the Pokémon order is kept as it is).
  const rq = regular.map((p) => matchQuality(p, parts));
  const after = (s) => rq.reduce((last, q, i) => (q >= s ? i : last), -1);
  const out = [];
  const pending = strong.map((x) => ({ ...x, at: after(x.s) }));
  pending.filter((x) => x.at < 0).forEach((x) => out.push(x.p));
  regular.forEach((p, i) => { out.push(p); pending.filter((x) => x.at === i).forEach((x) => out.push(x.p)); });
  return regular.length < 4 ? [...out, ...weak] : out;
}
