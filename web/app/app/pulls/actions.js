"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { addItem, searchCatalog } from "@/app/app/collection/actions";
import { expandSealed, getProduct, getSetCards, listSets } from "@/lib/catalog";
import { nmPrice } from "@/lib/collection";
import { eraOf, setLabel } from "@/lib/sets";
import {
  addPull, createOpening, deleteOpening, promosLoggedFrom, getOpening, getPull, patchPull, removePull, setOpeningShare, setPullQuantity, updateOpening,
} from "@/lib/pulls";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { listedSealedFor, listedSealedProduct, promosInSealed } from "@/lib/sealed-contents";
import { collectionLocked, lockedResult } from "@/lib/collection-lock";
import { requireUser } from "@/lib/session";

const SITE = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");
const OFF = "Pulls isn't part of your plan.";

const fieldsFrom = (formData) => ({
  title: formData.get("title"), productKind: formData.get("productKind"), openedOn: formData.get("openedOn"), notes: formData.get("notes"),
  sealedProductId: formData.get("sealedProductId"), sealedName: formData.get("sealedName"), sealedImage: formData.get("sealedImage"),
});

const named = (formData) => Boolean(String(formData.get("title") || formData.get("sealedName") || "").trim());

function refresh(id) {
  revalidatePath("/app/pulls");
  if (id) revalidatePath(`/app/pulls/${id}`);
}

/** Log an opening, then open it to add the cards. */
export async function createOpeningAction(prev, formData) {
  const user = await requireUser("/app/pulls/new");
  if (!user.plan.pulls) return { error: OFF };
  if (!named(formData)) return { error: "Pick what you opened, or type it in." };
  const res = await createOpening(user.id, fieldsFrom(formData));
  if (res.error) return { error: res.error };
  refresh();
  redirect(`/app/pulls/${res.id}?new=1`);
}

/**
 * "What did you open?": sealed products for a search. The catalog search (its own limits), plus the sealed products
 * TCGplayer lists for the set the search names, which covers new releases the price service hasn't added yet and sets
 * with more sealed products than its list holds. Returns { ok, results } like searchCatalog.
 */
export async function searchOpenedProduct(query) {
  await requireUser("/app/pulls/new");
  const q = String(query || "").slice(0, 120);
  const [res, sets] = await Promise.all([searchCatalog(q), listSets().catch(() => [])]);
  const found = res.ok ? res.results.filter((p) => p.type === "sealed") : [];
  const listed = await listedSealedFor(expandSealed(q), sets).catch(() => []);
  const seen = new Set(found.map((p) => p.id));
  const results = [...found, ...listed.filter((p) => !seen.has(p.id) && seen.add(p.id))];
  if (results.length) return { ok: true, results };
  return res.ok ? { ok: true, results: [] } : res;
}

/** Change an opening's details (product, date, notes). */
export async function updateOpeningAction(prev, formData) {
  const user = await requireUser("/app/pulls");
  const id = Number(formData.get("id"));
  if (!named(formData)) return { error: "Pick what you opened, or type it in." };
  if (!await updateOpening(user.id, id, fieldsFrom(formData))) return { error: "That opening isn't in your pulls any more." };
  refresh(id);
  return { ok: true, at: Date.now() };
}

/** Delete one opening and its cards (not the copies added to the collection). */
export async function deleteOpeningAction(formData) {
  const user = await requireUser("/app/pulls");
  const id = Number(formData.get("id"));
  if (await getOpening(user.id, id)) await deleteOpening(user.id, id);
  refresh();
  redirect("/app/pulls");
}

/** Sharing on or off for one opening. Returns { url } (null when off). */
export async function shareOpening(id, on) {
  const user = await requireUser("/app/pulls");
  if (!await getOpening(user.id, id)) return { error: "That opening isn't in your pulls any more." };
  const token = await setOpeningShare(user.id, id, Boolean(on));
  refresh(id);
  return { url: token ? `${SITE}/pulls/${token}` : null };
}

/**
 * Add a card from the search to an opening (again: one more copy). The card's details and value come from the
 * catalog, not the browser: a saved price first, a live lookup only for a card never looked up.
 * toCollection: also add the copies to the collection as raw Near Mint.
 */
export async function addPullAction(sessionId, productId, { language = "english", quantity = 1, toCollection = false } = {}) {
  const user = await requireUser("/app/pulls");
  if (!user.plan.pulls) return { ok: false, error: OFF };
  if (toCollection && await collectionLocked(user.id)) return lockedResult(); // nothing half-done: the copies couldn't go in
  if (!await allow("pullAdd", user.id)) return { ok: false, error: SLOW_DOWN };
  const id = String(productId || "").slice(0, 40);
  if (!id) return { ok: false, error: "Pick a card first." };
  const lang = language === "japanese" ? "japanese" : "english";
  let p;
  try {
    p = await getProduct(id, { cachedOnly: true, anyAge: true, language: lang });
    if (p === undefined && lang === "english") p = await fromSavedSet(await getOpening(user.id, sessionId), id);
    if (p === undefined) p = await getProduct(id, { language: lang });
  } catch { p = null; }
  if (!p) return { ok: false, error: "We couldn't load that card. Please try again in a minute." };
  const qty = Math.min(99, Math.max(1, Math.floor(Number(quantity) || 1)));
  const res = await addPull(user.id, sessionId, {
    productId: p.id, name: p.name, setName: p.setName, number: p.number, rarity: p.rarity, image: p.image, language: p.language || lang,
    unitValue: p.type === "sealed" ? p.prices?.market ?? null : nmPrice(p),
  }, qty);
  if (res.error) return { ok: false, error: res.error };
  let added = false;
  if (toCollection) added = await collect(user.id, res.id, qty);
  refresh(sessionId);
  return { ok: true, added };
}

/** Put a pulled card's copies in the collection (raw Near Mint). */
async function collect(userId, cardId, qty) {
  const card = await getPull(userId, cardId);
  if (!card) return false;
  const r = await addItem(card.productId, { list: "owned", kind: "raw", condition: "Near Mint", quantity: qty ?? card.quantity }).catch(() => ({ ok: false }));
  if (r.ok) await patchPull(userId, cardId, { inCollection: true });
  return Boolean(r.ok);
}

/** "Add to collection" on a pulled card. */
export async function collectPullAction(cardId) {
  const user = await requireUser("/app/pulls");
  if (await collectionLocked(user.id)) return { ...lockedResult(), added: 0, failed: 0 };
  const card = await getPull(user.id, cardId);
  if (!card) return { ok: false, error: "That card isn't in this opening any more." };
  if (card.inCollection) return { ok: true };
  const ok = await collect(user.id, card.id);
  refresh(card.sessionId);
  return ok ? { ok: true } : { ok: false, error: "That didn't add. Please try again in a minute." };
}

/**
 * "Add all" or "Add selected": put several pulled cards' copies in the collection (raw Near Mint), one at a time.
 * Only the member's own cards that aren't in the collection yet; returns { ok, added, failed }.
 */
export async function collectPullsAction(cardIds) {
  const user = await requireUser("/app/pulls");
  if (await collectionLocked(user.id)) return { ...lockedResult(), added: 0, failed: 0 };
  const ids = [...new Set((Array.isArray(cardIds) ? cardIds : []).map(Number).filter(Number.isInteger))].slice(0, 200);
  let added = 0, failed = 0, sessionId = null;
  for (const id of ids) {
    const card = await getPull(user.id, id);
    if (!card || card.inCollection) continue;
    sessionId = card.sessionId;
    if (await collect(user.id, card.id)) added += 1; else failed += 1;
  }
  refresh(sessionId);
  return { ok: failed === 0, added, failed };
}

/** One more or one fewer copy of a pulled card (never below 1: remove takes it out). */
export async function changePullQuantity(cardId, delta) {
  const user = await requireUser("/app/pulls");
  const card = await getPull(user.id, cardId);
  if (!card) return { ok: false };
  await setPullQuantity(user.id, card.id, card.quantity + (Number(delta) > 0 ? 1 : -1));
  refresh(card.sessionId);
  return { ok: true };
}

/** Take a card out of an opening (copies already added to the collection stay there). */
export async function removePullAction(cardId) {
  const user = await requireUser("/app/pulls");
  const card = await getPull(user.id, cardId);
  if (!card) return { ok: false };
  await removePull(user.id, card.id);
  refresh(card.sessionId);
  return { ok: true };
}

// A set's subsets: "Celebrations: Classic Collection", "Crown Zenith: Galarian Gallery", "SWSH12: Silver Tempest Trainer
// Gallery" for "SWSH12: Silver Tempest". Same name to start (era codes aside), then ":" or a space, and the same code.
function isSubset(name, of) {
  const a = setLabel(name), b = setLabel(of);
  const n = a.name.toLowerCase(), base = b.name.toLowerCase();
  if (!(n.startsWith(`${base}:`) || n.startsWith(`${base} `))) return false;
  return !a.code || !b.code || a.code.startsWith(b.code) || b.code.startsWith(a.code);
}

/**
 * The cards an opening's sealed product can hold: every card in its set (and the set's subsets), loaded once and
 * filtered in the browser as the member types, instead of a catalog search at every pause. Uses the saved set list
 * when there is one (shared by everyone, kept 3 days); a set nobody has loaded yet is loaded under the set-list limit.
 * Products that come with promos also get the era's promo set, kept apart: the browser shows only the promos the
 * product's TCGplayer listing names (lib/sealed-contents.js; or, when that can't be read, the ones members have logged
 * from it) as promoIds, and the whole promo set only when the member asks to find another.
 * Returns { sets, cards, promoSet, promoCards, promoIds, promoSource }, or { sets: [] } when the opening has no sealed product or set.
 */
export async function pullSetCards(sessionId) {
  const user = await requireUser("/app/pulls");
  if (!user.plan.pulls) return { sets: [] };
  const opening = await getOpening(user.id, sessionId);
  const { names, promoSet, sealed } = await setsFor(opening);
  const slimCard = (p) => ({ id: p.id, type: "card", name: p.name, setName: p.setName, number: p.number, rarity: p.rarity || null, image: p.image || null, value: nmPrice(p) });
  const load = async (name) => {
    let list = await getSetCards(name, { savedOnly: true }).catch(() => null);
    if (list === undefined && await allow("setLoad", user.id)) list = await getSetCards(name).catch(() => null);
    return (list || []).filter((p) => p.type === "card").map(slimCard);
  };
  const cards = [];
  const loaded = [];
  for (const name of names) {
    const list = await load(name);
    if (!list.length) continue;
    loaded.push(name);
    cards.push(...list);
  }
  const promoCards = promoSet ? await load(promoSet) : [];
  // What the product's TCGplayer listing says it comes with; what members have logged from it when that can't be read.
  let promoIds = [];
  let promoSource = null;
  if (promoCards.length) {
    const listed = await promosInSealed(sealed, promoSet);
    const have = new Set(promoCards.map((p) => p.id));
    if (listed) { promoIds = listed.filter((id) => have.has(id)); promoSource = "listing"; }
    if (!listed || (listed.length && !promoIds.length)) { promoIds = await promosLoggedFrom(opening.sealedProductId, promoSet); promoSource = promoIds.length ? "members" : promoSource; }
  }
  return { sets: loaded, cards, promoSet: promoCards.length ? promoSet : null, promoCards, promoIds, promoSource };
}

// Sealed products that come with promo cards (UPCs, collection boxes, ETBs, tins, blisters): their cards can be from
// the era's promo set ("SV: Scarlet & Violet Promo Cards", "SWSH: Sword & Shield Promo Cards"), which the catalog
// keeps as its own set. Booster boxes, bundles and loose packs hold only the set's own cards.
const WITH_PROMOS = new Set(["upc", "collection", "etb", "tin", "blister", "other"]);
const NOT_ERA_PROMOS = /mcdonald|jumbo|league|championship|trick or trade|prerelease|staff|world/i;

/** The era's promo set for a set: a promo set with an era code only ("SV:", "SWSH:", "ME:") from the same era. */
function eraPromos(all, setName) {
  const set = all.find((s) => s.name === setName);
  if (!set) return null;
  const era = eraOf(set);
  const promos = all.filter((s) => /promo/i.test(s.name) && !NOT_ERA_PROMOS.test(s.name) && eraOf(s) === era
    && (/^[A-Z]+$/.test(setLabel(s.name).code || "") || /black star/i.test(s.name)));
  // The era's main promo set is the biggest one.
  return promos.sort((a, b) => (b.total || b.printedTotal || 0) - (a.total || a.printedTotal || 0))[0]?.name || null;
}

/** The set an opening's sealed product belongs to and that set's subsets (names), and the era's promo set for products that include promos. */
async function setsFor(opening) {
  const none = { names: [], promoSet: null, sealed: null };
  if (!opening?.sealedProductId) return none;
  // Japanese sealed (lib/japanese-sealed.js): the Japanese sets' cards aren't listed by set, so the cards come from "Search every set".
  if (String(opening.sealedProductId).startsWith("pkj-")) return none;
  let sealed;
  try {
    sealed = await getProduct(opening.sealedProductId, { cachedOnly: true, anyAge: true });
    if (sealed === undefined) sealed = await getProduct(opening.sealedProductId);
  } catch { sealed = null; }
  const all = await listSets().catch(() => []);
  // Not in the price service (yet): its TCGplayer listing says which set it's from.
  if (!sealed?.setName) sealed = await listedSealedProduct(opening.sealedProductId, opening.sealedName || opening.title, all).catch(() => null);
  if (!sealed?.setName) return none;
  const names = [sealed.setName, ...all.map((s) => s.name).filter((n) => isSubset(n, sealed.setName))].slice(0, 3);
  const promoSet = WITH_PROMOS.has(opening.productKind) ? eraPromos(all, sealed.setName) : null;
  return { names: [...new Set(names)], promoSet: promoSet && !names.includes(promoSet) ? promoSet : null, sealed };
}

/** A card from the opening's saved set list (no lookup), for a card that has no saved price of its own yet. */
async function fromSavedSet(opening, id) {
  const { names, promoSet } = await setsFor(opening);
  for (const name of [...names, ...(promoSet ? [promoSet] : [])]) {
    const list = await getSetCards(name, { savedOnly: true }).catch(() => null);
    const p = list?.find((c) => c.id === id);
    if (p) return p;
  }
  return undefined;
}
