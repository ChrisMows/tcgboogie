"use server";

import { revalidatePath } from "next/cache";
import { appraisePhoto, appraiserReady } from "@/lib/appraise";
import { catalogLive, getProduct, listSets, liveLookupCount } from "@/lib/catalog";
import { setLabel } from "@/lib/sets";
import { setKind } from "@/lib/binder-view";
import { importListingSale, searchWithRequests, submitRequest } from "@/lib/card-requests";
import { canGrade, marketValue, nmPrice, printingInSearch, validateItem } from "@/lib/collection";
import { discordAdmins } from "@/lib/admin-alerts";
import { logError } from "@/lib/log";
import { useQuota } from "@/lib/quota";
import { slim } from "@/lib/portfolio";
import { withPrintingPictures } from "@/lib/card-images";
import { SLOW_DOWN, allow, allowSearch, refundSearch } from "@/lib/rate-limit";
import { collectionLocked, lockedResult } from "@/lib/collection-lock";
import { saveShare, stopShare } from "@/lib/collection-share";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";
import { alertsWord, atWatchLimit, currentPrice, isTriggered, parseTcgplayerInput, validateWatch } from "@/lib/watches";
import { defaultFilters, validateFilters } from "@/lib/filters";

function refresh(productId) {
  revalidatePath("/app/collection", "layout");
  revalidatePath("/app");
  if (productId) revalidatePath(`/app/cards/${productId}`);
}

/** What the pack-opening reveal shows for a card just added to the collection (cards only, not sealed). */
const revealFor = (p, { value = null, quantity = 1, item = null } = {}) => (p?.type === "card" ? {
  productId: p.id, name: String(p.name || "").replace(/\s*\(.*\)$/, ""), setName: p.setName || null, number: p.number || null,
  image: (item?.printing && p.printingImages?.[item.printing]) || p.image || null, value, quantity, // a Reverse Holo's own picture
  ...(item?.kind === "graded" ? { kind: "graded", grader: item.grader, grade: item.grade } : {}), // graded: revealed in its slab
} : null);

const snapshotFields = (p) => ({
  productId: p.id, productType: p.type, name: p.name, setName: p.setName, number: p.number, image: p.image, tcgplayerUrl: p.tcgplayerUrl,
});

// The price service allows about 60 lookups a minute, shared with the deal bot. When it says "slow down", saving a card
// uses the last copy we saved, however old (its value catches up on the next refresh), instead of failing the page.
const BUSY = "Prices are busy for a moment. Please try again in a minute.";
async function productToSave(id) {
  try {
    return { product: await getProduct(id) };
  } catch {
    const saved = await getProduct(id, { cachedOnly: true, anyAge: true }).catch(() => null);
    return saved ? { product: saved } : { busy: true };
  }
}

/** Search by name, card number, or a pasted TCGplayer link. */
export async function searchCatalog(query) {
  const user = await requireUser();
  if (!await allowSearch(user.id)) return { ok: false, error: SLOW_DOWN };
  const id = parseTcgplayerInput(query);
  const before = liveLookupCount();
  try {
    if (id) {
      const p = await getProduct(id);
      return p ? { ok: true, results: [slim(p)] } : { ok: false, error: catalogLive() ? "We couldn't find that TCGplayer product." : "Our live card catalog isn't connected yet, so only sample cards can be added right now. Every TCGplayer card will work once it's switched on." };
    }
    // "corphish reverse": the printing words only pick which printing the results show (components/AddCards.js).
    const { text } = printingInSearch(query);
    const results = (await withPrintingPictures(await searchWithRequests(text.length >= 2 ? text : query))).map(slim);
    if (results.length) return { ok: true, results };
    return {
      ok: false,
      error: catalogLive()
        ? "No matches. Try fewer words, or the card number like 199/165. Still missing? Request it below."
        : "No match in the preview catalog. Until the price service is connected it only has a few sample cards: try Charizard, Umbreon, Blastoise, Mew, “151”, “Base Set”, or Elite Trainer Box.",
    };
  } catch {
    return { ok: false, error: "The price service didn't respond. Please try again in a minute." };
  } finally {
    // Answered from saved prices (no new lookup): free, so it doesn't count toward the search limits.
    if (liveLookupCount() === before) await refundSearch(user.id);
  }
}

/**
 * Add cards: search by picture. The photo is read the same way as the photo appraiser (Claude reads each card's name
 * and number, then the catalog match must agree on both), and the matches come back as search results.
 * Returns { ok, results, unread: [{ name, number, language }] } or { ok: false, error }.
 */
export async function searchByPhoto(formData) {
  const user = await requireUser();
  if (!user.plan.photoSearch) return { ok: false, error: "Search by picture is part of Premium." };
  if (!appraiserReady()) return { ok: false, error: "Search by picture isn't switched on yet." };
  if (!await allow("photoSearch", user.id)) return { ok: false, error: SLOW_DOWN };
  const file = formData.get("photo");
  if (!file || typeof file === "string" || !file.size) return { ok: false, error: "Pick a photo first." };
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return { ok: false, error: "That photo format isn't supported. Try a JPEG or PNG (a screenshot works too)." };
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: "That photo is too large. Try a smaller one." };
  const quota = await useQuota("photoSearch", user);
  if (!quota.ok) return { ok: false, error: quota.message, left: 0 };
  try {
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    const { cards } = await appraisePhoto({ data, mediaType: file.type }, user.id);
    const results = [];
    const unread = [];
    for (const c of cards) {
      const full = c.product ? await getProduct(c.product.id, { language: c.product.language }).catch(() => null) : null;
      if (full && !results.some((r) => r.id === full.id)) results.push(slim(full));
      else if (!full && c.read.name) unread.push({ name: c.read.name, number: c.read.number, language: c.read.language });
    }
    if (!results.length && !unread.length) return { ok: false, error: "We couldn't make out a card. Try a closer, brighter photo with the name and number visible.", left: quota.left };
    return { ok: true, results, unread, left: quota.left };
  } catch (e) {
    await logError("website", "Search by picture failed", e, {}, user.id);
    return { ok: false, error: "We couldn't read that photo. Try again with more light and the card flat." };
  }
}

/** A card link pasted into the Add cards search: a TCGplayer product we carry opens straight away; any other goes through a request. */
export async function cardFromLink(link) {
  const user = await requireUser();
  if (!await allowSearch(user.id)) return { status: "declined", message: SLOW_DOWN };
  const id = /tcgplayer\.com/i.test(link) ? parseTcgplayerInput(link) : null;
  if (id) {
    const p = await getProduct(id).catch(() => null);
    if (p) return { status: "found", product: slim(p) };
  }
  return requestCard("", link);
}

/** "Can't find a card? Request it": what they searched for and a link to the card. */
export async function requestCard(query, link, kind = "card") {
  const user = await requireUser();
  if (user.demo) return { status: "declined", message: "Requests aren't saved in the demo." };
  if (!user.plan.cardRequests) return { status: "declined", message: "Card requests aren't part of your plan." };
  if (!await allow("cardRequest", user.id)) return { status: "declined", message: "That's a lot of requests today. Thanks! Try again tomorrow." };
  const res = await submitRequest(user, { query, link, kind });
  // The link was a sold eBay listing: its sale comes in with the card.
  if (res.product && user.plan.reportSales) {
    const sale = await importListingSale(user, res.product, link);
    if (sale?.ok && !sale.already) res.message = `${res.message} ${sale.message}`;
    else if (sale?.needDate) res.saleNeedsDate = true;
  }
  // Waiting for an admin (Admin → Requests): tell the admins on Discord.
  if (res.status === "pending") {
    const site = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");
    await discordAdmins({
      title: `📥 New ${kind === "sealed" ? "sealed product" : "card"} request to review`,
      description: `${user.name || user.email || "A member"} searched for "${String(query || "").slice(0, 100) || "(no search)"}" and sent a link we couldn't add automatically.`,
      url: `${site}/app/admin?tab=requests`,
      fields: [{ name: "Link", value: String(link || "").slice(0, 1000) || "—" }, { name: "Review", value: `[Open Admin → Requests](${site}/app/admin?tab=requests)` }],
    });
  }
  return res;
}

/** Full details of a product picked from search results (search results don't carry graded sales). */
export async function productDetails(productId, language) {
  await requireUser();
  try {
    const p = await getProduct(String(productId), { language: language === "japanese" ? "japanese" : "english" });
    return p ? slim(p) : null;
  } catch {
    return null;
  }
}

/** Add a card or sealed product with full details (condition or grade, quantity, what you paid...). */
export async function addItem(productId, input) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const { product, busy } = await productToSave(productId);
  if (busy) return { ok: false, errors: { _: BUSY } };
  if (!product) return { ok: false, errors: { _: "That product is no longer available." } };
  const { item, errors } = validateItem(input || {}, product);
  if (Object.keys(errors).length) return { ok: false, errors };
  if (item.binderId && !(await store.listBinders(user.id)).some((b) => b.id === item.binderId)) item.binderId = null;
  // The same card in the same condition/grade (and no purchase details) just adds to the existing line.
  const same = (await store.listItems(user.id)).find((it) => it.productId === product.id && it.list === item.list && it.kind === item.kind
    && it.printing === item.printing && it.condition === item.condition && it.grader === item.grader && it.grade === item.grade
    && Boolean(it.sealedPromo) === item.sealedPromo
    && !item.purchasePrice && !item.certNumber && !item.customValue && (it.binderId || null) === item.binderId);
  const mv = marketValue(product, item);
  if (same) await store.updateItem(user.id, same.id, { quantity: same.quantity + item.quantity });
  else await store.createItem(user.id, { ...snapshotFields(product), ...item, unitValue: mv, valueUpdatedAt: new Date() });
  // Got a card you wanted: it comes off the wishlist.
  let fromWishlist = false;
  if (item.list === "owned") {
    for (const it of await store.listItems(user.id)) {
      if (it.productId === product.id && it.list === "wishlist") { await store.deleteItem(user.id, it.id); fromWishlist = true; }
    }
  }
  refresh(product.id);
  const reveal = item.list === "owned" ? revealFor(product, { value: mv, quantity: item.quantity, item }) : null;
  return { ok: true, value: mv, merged: Boolean(same), fromWishlist, reveal };
}

/** One tap: add a copy as raw Near Mint (or sealed), the most common case. Used by set grids and card pages. */
/** One copy: Near Mint, of the card's main printing unless printing names another (a Reverse Holo from search). */
export async function quickAdd(productId, list = "owned", printing = null) {
  const user = await requireUser(); // before any price lookup, so signed-out callers can't spend credits
  if (await collectionLocked(user.id)) return lockedResult();
  const { product, busy } = await productToSave(productId);
  if (busy) return { ok: false, error: BUSY };
  if (!product) return { ok: false, error: "That product is no longer available." };
  const res = await addItem(productId, { list, kind: product.type === "sealed" ? "sealed" : "raw", condition: "Near Mint", quantity: 1, ...(printing ? { printing: String(printing) } : {}) });
  return res.ok ? res : { ok: false, error: Object.values(res.errors || {})[0] };
}

/** Set-grid stepper: take one copy of a product back out (the most recently added line first). */
export async function removeOneCopy(productId) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const lines = (await store.listItems(user.id)).filter((it) => it.productId === String(productId) && it.list === "owned");
  const it = lines.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!it) return { ok: false };
  if (it.quantity > 1) await store.updateItem(user.id, it.id, { quantity: it.quantity - 1 });
  else await store.deleteItem(user.id, it.id);
  refresh(String(productId));
  return { ok: true };
}

export async function editItem(id, input) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const existing = await store.getItem(user.id, id);
  if (!existing) return { ok: false, errors: { _: "That card is no longer in your collection." } };
  const { product, busy } = await productToSave(existing.productId);
  if (busy) return { ok: false, errors: { _: BUSY } };
  if (!product) return { ok: false, errors: { _: "That product is no longer available." } };
  const { item, errors } = validateItem({ ...existing, ...input }, product);
  if (Object.keys(errors).length) return { ok: false, errors };
  await store.updateItem(user.id, id, { ...item, unitValue: marketValue(product, item), valueUpdatedAt: new Date() });
  refresh(existing.productId);
  return { ok: true };
}

export async function changeQuantity(id, delta) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const it = await store.getItem(user.id, id);
  if (!it) return { ok: false };
  const q = it.quantity + Number(delta);
  if (q < 1) await store.deleteItem(user.id, id);
  else await store.updateItem(user.id, id, { quantity: Math.min(q, 9999) });
  refresh(it.productId);
  return { ok: true, quantity: Math.max(q, 0) };
}

export async function removeItem(id) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const it = await store.getItem(user.id, id);
  await store.deleteItem(user.id, id);
  refresh(it?.productId);
  return { ok: true };
}

// ---------- select mode (long-press a card in the collection or wishlist): the same changes for many lines at once ----------
/** The signed-in member's own lines among these ids (anything else is ignored), at most 2000. */
async function ownLines(userId, ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).slice(0, 2000).map(Number).filter(Number.isInteger));
  return (await store.listItems(userId)).filter((it) => want.has(it.id));
}
const refreshMany = (lines) => { refresh(); for (const p of new Set(lines.map((it) => it.productId))) revalidatePath(`/app/cards/${p}`); };

/** Delete these lines, one scoped delete per line (user id and line id). */
export async function removeItems(ids) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const lines = await ownLines(user.id, ids);
  for (const it of lines) await store.deleteItem(user.id, it.id);
  refreshMany(lines);
  return { ok: true, count: lines.length };
}

/** Put owned lines in a binder: an existing one (binderId), a new one (newName), or none (binderId null). */
export async function setItemsBinder(ids, { binderId = null, newName = "" } = {}) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  let target = null;
  let name = null;
  if (newName) {
    const clean = cleanName(newName);
    if (!clean) return { ok: false, error: "Give the binder a name." };
    const b = await store.createBinder(user.id, clean);
    target = b.id; name = b.name;
  } else if (binderId !== null && binderId !== "") {
    const b = (await store.listBinders(user.id)).find((x) => x.id === Number(binderId));
    if (!b) return { ok: false, error: "That binder is no longer there." };
    target = b.id; name = b.name;
  }
  const lines = (await ownLines(user.id, ids)).filter((it) => it.list === "owned");
  for (const it of lines) await store.updateItem(user.id, it.id, { binderId: target });
  refreshMany(lines);
  return { ok: true, count: lines.length, binderId: target, name };
}

/**
 * Mark owned cards "Selected for grading" (on) or take them off. The built-in Selected for Grading binder is every line
 * with the mark, so it follows at once wherever the card was toggled from. Sealed product and wishlist lines are skipped.
 */
export async function setItemsGrading(ids, on) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const want = Boolean(on);
  const lines = (await ownLines(user.id, ids)).filter(canGrade);
  for (const it of lines) if (Boolean(it.forGrading) !== want) await store.updateItem(user.id, it.id, { forGrading: want });
  refreshMany(lines);
  return { ok: true, count: lines.length, on: want };
}

/** Got them! Many wishlist lines -> collection (the single-card "Got it", without the pack reveal). */
export async function moveItemsToCollection(ids) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const lines = (await ownLines(user.id, ids)).filter((it) => it.list === "wishlist");
  const today = new Date().toISOString().slice(0, 10);
  for (const it of lines) await store.updateItem(user.id, it.id, { list: "owned", purchaseDate: today });
  refreshMany(lines);
  return { ok: true, count: lines.length };
}

/** Got it! Wishlist -> collection. */
export async function moveToCollection(id) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const it = await store.getItem(user.id, id);
  if (!it) return { ok: false };
  await store.updateItem(user.id, id, { list: "owned", purchaseDate: new Date().toISOString().slice(0, 10) });
  refresh(it.productId);
  const product = await getProduct(it.productId, { cachedOnly: true }).catch(() => null);
  return { ok: true, reveal: revealFor(product || { ...it, id: it.productId, type: it.productType }, { value: it.unitValue ?? null, quantity: it.quantity, item: it }) };
}

/** Remove the wishlist entry for a product (used by the heart toggle on set grids and card pages). */
export async function removeFromWishlist(productId) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  for (const it of await store.listItems(user.id)) {
    if (it.productId === String(productId) && it.list === "wishlist") await store.deleteItem(user.id, it.id);
  }
  refresh(String(productId));
  return { ok: true };
}

/** Start a TCGplayer price watch for a card straight from the collection, wishlist, set grid, or card page. */
export async function watchProduct(productId, input = {}) {
  const user = await requireUser();
  const watches = await store.listWatches(user.id);
  const existing = watches.find((w) => w.productId === String(productId));
  if (existing) return { ok: true, already: true };
  if (atWatchLimit(user.plan, watches.length)) {
    return { ok: false, limit: true, error: `You're using your ${alertsWord(user.plan.maxPriceWatches)} on ${user.plan.label}. Remove one, or get unlimited with Premium.` };
  }
  const { product, busy } = await productToSave(productId);
  if (busy) return { ok: false, error: BUSY };
  if (!product) return { ok: false, error: "That product is no longer available." };
  const now = product.type === "sealed" ? product.prices?.market : nmPrice(product);
  const record = input.mode === "high" || input.mode === "low";
  const selling = input.mode === "above" || input.mode === "rise";
  const target = record ? null : input.targetPrice ?? (now ? Math.round(now * (selling ? 1.15 : 0.85) * 100) / 100 : null);
  if (!target && !record) return { ok: false, error: "There's no current price for this product yet, so set a target on the Price alerts page." };
  const { watch, errors } = validateWatch({ priceType: "market", mode: "below", condition: "Near Mint", targetPrice: target, alsoEbay: product.type === "card" && product.language !== "japanese" && !product.tcg, ...input }, product);
  if (Object.keys(errors).length) return { ok: false, error: Object.values(errors)[0] };
  const price = currentPrice(product, watch);
  await store.createWatch(user.id, {
    ...snapshotFields(product), ...watch, lastPrice: price,
    status: isTriggered(watch, price) ? "triggered" : "watching", triggeredAt: isTriggered(watch, price) ? new Date() : null,
  });
  revalidatePath("/app/watches");
  refresh(product.id);
  return { ok: true, target: watch.targetPrice, record: watch.basePrice };
}

// ---------- binders ----------
const cleanName = (n) => String(n || "").trim().replace(/\s+/g, " ").slice(0, 40);

// ---------- for sale: a private link to the whole collection or one binder (lib/collection-share.js) ----------
const saleUrl = (token) => `${(process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "")}/binder/${token}`;

/** Switch on, or update, the sale link for the whole collection (binderId null) or one binder. Returns { ok, id, url }. */
export async function shareForSale(binderId, input) {
  const user = await requireUser();
  if (!await allow("collectionShare", user.id)) return { ok: false, error: SLOW_DOWN };
  const row = await saveShare(user.id, binderId, input || {});
  if (!row) return { ok: false, error: "That binder is no longer there." };
  refresh();
  return { ok: true, id: row.id, url: saleUrl(row.token) };
}

/** Switch a sale link off: anyone with it sees "not found" from now on. */
export async function stopSaleShare(id) {
  const user = await requireUser();
  await stopShare(user.id, id);
  refresh();
  return { ok: true };
}

export async function addBinder(name) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: "Give the binder a name." };
  const b = await store.createBinder(user.id, clean);
  refresh();
  return { ok: true, id: b.id };
}

/**
 * A set binder (Sets → Make a binder): every card in the set, in order, with your copies in their pockets and empty
 * pockets for the rest (lib/binder-view.js). One per set: asking again returns the one you have. Returns { ok, id }.
 */
export async function makeSetBinder(setName) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const name = String(setName || "").slice(0, 120);
  // Any game's set: Topps and Star Wars / Lorcana by their own lists, Pokémon by the catalog's.
  const kind = await setKind(name);
  if (kind === "pokemon" && !(await listSets().catch(() => [])).some((s) => s.name === name)) return { ok: false, error: "That set isn't in the catalog." };
  const had = (await store.listBinders(user.id)).find((b) => b.setName === name);
  if (had) return { ok: true, id: had.id };
  const b = await store.createBinder(user.id, cleanName(setLabel(name).name) || cleanName(name), name);
  refresh();
  return { ok: true, id: b.id };
}

export async function renameBinder(id, name) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: "Give the binder a name." };
  await store.renameBinder(user.id, id, clean);
  refresh();
  return { ok: true };
}

export async function removeBinder(id) {
  const user = await requireUser();
  if (await collectionLocked(user.id)) return lockedResult();
  await store.deleteBinder(user.id, id);
  refresh();
  return { ok: true };
}

/** Hide the "Get set up" checklist for good. */
export async function hideSetup() {
  const user = await requireUser();
  await store.hideSetupSteps(user.id);
  revalidatePath("/app/collection");
}

/**
 * The lightning on a card page: a deal filter for just this card, from three quick choices (raw / graded / both, how
 * far under market, how long before the auction ends). A new filter, or, when the plan's only filter is the untouched
 * starter one, that one turned into this card's. The full filter page has everything else.
 */
export async function dealAlertForCard(productId, input = {}) {
  const user = await requireUser();
  const { product, busy } = await productToSave(productId);
  if (busy) return { ok: false, error: BUSY };
  if (!product || product.type !== "card") return { ok: false, error: "Deal alerts cover single cards." };
  if (product.tcg) return { ok: false, error: "Deal alerts cover Pokémon cards for now. Set a price alert instead: it watches this card's daily price." };
  const profiles = await store.listProfiles(user.id);
  const mine = profiles.find((p) => (p.filters?.cards || []).some((c) => String(c.productId) === String(product.id)));
  if (mine) return { ok: true, already: true, id: mine.id };
  const japanese = product.language === "japanese";
  if (japanese && !user.plan.japanese) return { ok: false, premium: true, error: "Deal alerts on Japanese cards are part of Premium." };
  const starter = profiles.length === 1 && profiles[0].updatedAt?.getTime?.() === profiles[0].createdAt?.getTime?.() ? profiles[0] : null;
  if (!starter && profiles.length >= user.plan.maxProfiles) {
    return { ok: false, limit: true, error: `You're using your ${user.plan.maxProfiles} deal filter${user.plan.maxProfiles === 1 ? "" : "s"} on ${user.plan.label}. Add this card to one on the Deals page, or get more with Premium.` };
  }
  const types = { raw: ["raw"], graded: ["graded"], both: ["raw", "graded"] }[input.types] || ["raw", "graded"];
  const { filters, errors } = validateFilters({
    ...defaultFilters(user.plan),
    cardTypes: types,
    minDiscountPct: input.pct,
    maxMinutesLeft: input.minutes,
    languages: [japanese ? "japanese" : "english"],
    cards: [{ name: product.name, setName: product.setName, number: product.number, productId: product.id, image: product.image }],
  }, user.plan);
  if (Object.keys(errors).length) return { ok: false, error: Object.values(errors)[0] };
  const name = product.name.replace(/\s*\(.*\)$/, "").slice(0, 40);
  const row = starter ? await store.updateProfile(user.id, starter.id, { name, filters, active: true }) : await store.createProfile(user.id, name, filters);
  revalidatePath("/app", "layout");
  return { ok: true, id: row?.id };
}

/** "Don't show again" on a what's-new pop-up (components/FeatureIntro.js). */
export async function hideIntroAction(id) {
  const user = await requireUser();
  await store.hideIntro(user.id, String(id));
  return { ok: true };
}

/** Premium collection alerts. */
export async function saveCollectionPrefs(prefs) {
  const user = await requireUser();
  if (!user.plan.collectionAlerts) return { ok: false, error: "Collection alerts are a Premium feature." };
  await store.setCollectionPrefs(user.id, prefs);
  refresh();
  return { ok: true };
}
