"use server";

import { checkLegal, closestDecks, compareWithCore, costToFinish, factKey, openingOdds, parseList, toDecklist } from "@/lib/deck-check";
import { archetypeDetail, cardInfo, featuredLists, legalNames, listPrices, matchList, metaArchetypes, ownedCards } from "@/lib/meta";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

const MAX_TEXT = 8000;

/**
 * Check a deck: read the pasted list, check Standard legality, opening odds, the closest top decks and how this list
 * differs from the closest one's core, what the member owns and what the rest would cost. Database reads only.
 */
export async function checkDeck(_prev, formData) {
  const user = await requireUser("/app/decks/check");
  if (!user.plan.decks) return { error: "Decks isn't part of your plan." };
  const text = String(formData.get("list") || "").slice(0, MAX_TEXT);
  if (!text.trim()) return { error: "Paste a deck list first.", text };
  if (!await allow("deckCheck", user.id)) return { error: SLOW_DOWN, text };

  const { cards, skipped } = parseList(text);
  if (!cards.length) return { error: "We couldn't read any cards. Each line should look like “4 Dreepy TWM 128”.", text };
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

  const [owned, prices] = await Promise.all([ownedCards(user.id), listPrices(cards)]);
  const match = matchList(decklist, owned, facts);
  const cost = costToFinish(match, prices);
  const listValue = Math.round(match.cards.reduce((s, c) => s + c.count * (c.part === "pokemon" ? prices.exact.get(factKey(c)) ?? 0
    : prices.byName.get(c.name.toLowerCase())?.price ?? prices.exact.get(factKey(c)) ?? 0), 0) * 100) / 100;

  return {
    text, skipped,
    legal, odds, closest,
    compare: compare && { archetype: best.stats.archetype, name: best.stats.name, ...compare },
    own: { have: match.have, total: match.total },
    cost: { total: cost.total, unpriced: cost.unpriced, cards: cost.cards.slice(0, 30).map((c) => ({ name: c.name, set: c.set, number: c.number, need: c.need, each: c.each })) },
    listValue,
    cards: match.cards.map((c) => ({ ...c, image: facts.get(factKey(c))?.image || null })),
  };
}
