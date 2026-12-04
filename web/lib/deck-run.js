import "server-only";
import { checkLegal, closestDecks, compareWithCore, costToFinish, factKey, openingOdds, priceOf, suggestSwaps, toDecklist } from "@/lib/deck-check";
import { archetypeDetail, cardInfo, featuredLists, legalNames, listPrices, matchList, metaArchetypes, ownedByName, ownedCards } from "@/lib/meta";

/**
 * Everything Check a deck shows for one list (cards: lib/deck-check.js parseList shape): Standard legality, opening
 * odds, the closest top decks and how it differs from the closest one's core, swaps from the member's own cards,
 * what they own and what the rest would cost. Database reads only. Used by the Check a deck action and saved decks.
 */
export async function runCheck(userId, cards, text = "", skipped = []) {
  const facts = await cardInfo(cards);
  const decklist = toDecklist(cards, facts);
  const rotated = cards.filter((c) => facts.get(factKey(c))?.legalStandard === false).map((c) => c.name);
  const legal = checkLegal(decklist, facts, await legalNames(rotated));
  const odds = openingOdds(decklist, facts);

  const archetypes = (await metaArchetypes()).filter((a) => a.archetype !== "other").slice(0, 30);
  const featured = await featuredLists(archetypes.map((a) => a.archetype));
  const closest = closestDecks(decklist, archetypes, featured);
  const best = closest[0] && closest[0].similarity >= 0.25 ? await archetypeDetail(closest[0].archetype) : null;
  const compare = best ? compareWithCore(decklist, best.core) : null;

  const owned = await ownedCards(userId);
  const coreCards = best ? best.core : [];
  const prices = await listPrices([...cards, ...coreCards.map((c) => ({ ...c }))]);
  const match = matchList(decklist, owned, facts);
  const cost = costToFinish(match, prices);
  const swapFacts = best ? new Map([...facts, ...(await cardInfo(coreCards))]) : facts;
  const swaps = best ? suggestSwaps(match, coreCards, ownedByName(owned), prices, swapFacts) : [];
  const listValue = Math.round(match.cards.reduce((s, c) => s + c.count * (priceOf(c, prices) ?? 0), 0) * 100) / 100;

  return {
    text, skipped, decklist,
    legal, odds, closest,
    compare: compare && { archetype: best.stats.archetype, name: best.stats.name, ...compare },
    swaps,
    own: { have: match.have, total: match.total },
    cost: { total: cost.total, unpriced: cost.unpriced, cards: cost.cards.slice(0, 30).map((c) => ({ name: c.name, set: c.set, number: c.number, need: c.need, each: c.each })) },
    listValue,
    cards: match.cards.map((c) => ({ ...c, image: facts.get(factKey(c))?.image || null })),
  };
}
