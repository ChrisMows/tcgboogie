"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { addItem } from "@/app/app/collection/actions";
import { getProduct } from "@/lib/catalog";
import { nmPrice } from "@/lib/collection";
import {
  addPull, createOpening, deleteOpening, getOpening, getPull, patchPull, removePull, setOpeningShare, setPullQuantity, updateOpening,
} from "@/lib/pulls";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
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
  if (!await allow("pullAdd", user.id)) return { ok: false, error: SLOW_DOWN };
  const id = String(productId || "").slice(0, 40);
  if (!id) return { ok: false, error: "Pick a card first." };
  const lang = language === "japanese" ? "japanese" : "english";
  let p;
  try {
    p = await getProduct(id, { cachedOnly: true, anyAge: true, language: lang });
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
  const card = await getPull(user.id, cardId);
  if (!card) return { ok: false, error: "That card isn't in this opening any more." };
  if (card.inCollection) return { ok: true };
  const ok = await collect(user.id, card.id);
  refresh(card.sessionId);
  return ok ? { ok: true } : { ok: false, error: "That didn't add. Please try again in a minute." };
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
