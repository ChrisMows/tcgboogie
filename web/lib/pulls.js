import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

// Pulls (/app/pulls): a member's product openings (schema pull_session) and the cards pulled in each (pull_card).
// Every read and write is scoped to one member, and deletes to one member and one record. The one read that isn't is
// sharedPull(token): the public /pulls/<token> page, for an opening its owner chose to share. Demo mode keeps it all
// in memory.
export const MAX_OPENINGS = 500;
export const MAX_CARDS = 200; // per opening

export const KINDS = [
  ["upc", "Ultra-Premium Collection"],
  ["etb", "Elite Trainer Box"],
  ["booster_box", "Booster box"],
  ["booster_bundle", "Booster bundle"],
  ["packs", "Booster packs"],
  ["tin", "Tin"],
  ["collection", "Collection box"],
  ["blister", "Blister"],
  ["other", "Other"],
];
// "Other" isn't shown: the opening's own name says what it was. Nor is a kind the name already says
// ("30th Celebration Ultra-Premium Collection [Night]", "Surging Sparks ETB").
const words = (t) => String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/s$/, ""));
export const kindLabel = (k, title = "") => {
  const label = k && k !== "other" ? KINDS.find(([v]) => v === k)?.[1] || null : null;
  if (!label || !title) return label;
  const have = new Set(words(title));
  return have.has(k) || words(label).every((w) => have.has(w)) ? null : label;
};

const s = schema.pullSessions;
const c = schema.pullCards;
const g = globalThis;
const demo = () => (g.__tcgDemoPulls ||= { nextId: 1, nextCard: 1, sessions: [], cards: [] });
const isDemo = (userId) => userId === "demo" || (!db && process.env.DEMO_MODE === "1");
const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const today = () => new Date().toISOString().slice(0, 10);
const cleanDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(Date.parse(v)) && v <= today() ? v : today());
const newToken = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 8);

// The kind of product, read from its name (the catalog's sealed product names, or what the member typed).
const KIND_WORDS = [
  ["upc", /ultra[- ]?premium|\bupc\b/i],
  ["etb", /elite trainer box|\betb\b/i],
  ["booster_bundle", /booster bundle/i],
  ["booster_box", /booster box|booster display|display box|\bbooster case\b/i],
  ["tin", /\btins?\b/i],
  ["blister", /blister|checklane|sleeved booster/i],
  ["collection", /collection|premium box|\bbox\b/i],
  ["packs", /\bpacks?\b|booster/i],
];
export const guessKind = (name) => KIND_WORDS.find(([, re]) => re.test(String(name || "")))?.[0] || "other";

/** The opening's fields as the member gave them, cleaned. */
export function cleanSession(input = {}) {
  const sealedName = clip(input.sealedName, 120) || null;
  const title = clip(input.title, 120) || sealedName || "Opening";
  const kind = KINDS.some(([v]) => v === input.productKind) ? input.productKind : guessKind(`${sealedName || ""} ${title}`);
  return {
    title,
    productKind: kind,
    sealedProductId: clip(input.sealedProductId, 40) || null,
    sealedName,
    sealedImage: /^https:\/\//.test(String(input.sealedImage || "")) ? String(input.sealedImage).slice(0, 400) : null,
    openedOn: cleanDate(input.openedOn),
    notes: String(input.notes ?? "").trim().slice(0, 1000) || null,
  };
}

/** Totals for a list of pulled cards: { cards (copies), value }. */
export function totals(cards) {
  let n = 0, value = 0;
  for (const x of cards) { n += x.quantity; value += (Number(x.unitValue) || 0) * x.quantity; }
  return { cards: n, value: Math.round(value * 100) / 100 };
}

const byValue = (a, b) => (Number(b.unitValue) || 0) - (Number(a.unitValue) || 0) || a.id - b.id;

/** The member's openings, newest first, each with { cards, value, top: [up to 4 best cards] }. */
export async function listOpenings(userId) {
  let sessions, cards;
  if (isDemo(userId)) {
    sessions = demo().sessions;
    cards = demo().cards.filter((x) => sessions.some((r) => r.id === x.sessionId));
  } else {
    if (!db) return [];
    try {
      sessions = await db.select().from(s).where(eq(s.userId, userId)).orderBy(desc(s.openedOn), desc(s.id));
      cards = sessions.length ? await db.select().from(c).where(and(eq(c.userId, userId), inArray(c.sessionId, sessions.map((r) => r.id)))) : [];
    } catch { return []; }
  }
  return [...sessions]
    .sort((a, b) => String(b.openedOn).localeCompare(String(a.openedOn)) || b.id - a.id)
    .map((r) => {
      const mine = cards.filter((x) => x.sessionId === r.id).sort(byValue);
      return { ...r, ...totals(mine), top: mine.slice(0, 4) };
    });
}

/** One opening with its cards (best first), if it's the member's. */
export async function getOpening(userId, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (isDemo(userId)) {
    const row = demo().sessions.find((r) => r.id === n);
    return row ? { ...row, cards: demo().cards.filter((x) => x.sessionId === n).sort(byValue) } : null;
  }
  if (!db) return null;
  try {
    const [row] = await db.select().from(s).where(and(eq(s.userId, userId), eq(s.id, n))).limit(1);
    if (!row) return null;
    const cards = await db.select().from(c).where(and(eq(c.userId, userId), eq(c.sessionId, n))).orderBy(asc(c.id));
    return { ...row, cards: cards.sort(byValue) };
  } catch { return null; }
}

/** A shared opening by its link (public page): the opening, its cards and the owner's name. Null when not shared. */
export async function sharedPull(token) {
  if (!/^[a-f0-9]{24,64}$/.test(String(token || ""))) return null;
  if (!db) {
    const row = demo().sessions.find((r) => r.shareToken === token);
    return row ? { ...row, ownerName: "Demo Collector", cards: demo().cards.filter((x) => x.sessionId === row.id).sort(byValue) } : null;
  }
  try {
    const [row] = await db.select({ session: s, ownerName: schema.users.name }).from(s)
      .innerJoin(schema.users, eq(schema.users.id, s.userId)).where(eq(s.shareToken, token)).limit(1);
    if (!row) return null;
    const cards = await db.select().from(c).where(and(eq(c.userId, row.session.userId), eq(c.sessionId, row.session.id)));
    return { ...row.session, ownerName: row.ownerName, cards: cards.sort(byValue) };
  } catch { return null; }
}

/** Log a new opening. Returns { id } or { error }. */
export async function createOpening(userId, input) {
  const fields = cleanSession(input);
  const full = `You can keep up to ${MAX_OPENINGS} openings. Delete one to log another.`;
  if (isDemo(userId)) {
    const d = demo();
    if (d.sessions.length >= MAX_OPENINGS) return { error: full };
    const row = { id: d.nextId++, userId, ...fields, shareToken: null, createdAt: new Date(), updatedAt: new Date() };
    d.sessions.push(row);
    return { id: row.id };
  }
  if (!db) return { error: "Saving isn't available right now." };
  const [{ n }] = await db.select({ n: sql`count(*)::int` }).from(s).where(eq(s.userId, userId));
  if (n >= MAX_OPENINGS) return { error: full };
  const [row] = await db.insert(s).values({ userId, ...fields }).returning({ id: s.id });
  return { id: row.id };
}

/** Change an opening's details. */
export async function updateOpening(userId, id, input) {
  const set = { ...cleanSession(input), updatedAt: new Date() };
  if (isDemo(userId)) { const row = demo().sessions.find((r) => r.id === Number(id)); if (row) Object.assign(row, set); return Boolean(row); }
  if (!db) return false;
  const rows = await db.update(s).set(set).where(and(eq(s.userId, userId), eq(s.id, Number(id)))).returning({ id: s.id });
  return rows.length > 0;
}

/** Sharing on (a new unguessable link) or off (the old link stops working). Returns the token or null. */
export async function setOpeningShare(userId, id, on) {
  const token = on ? newToken() : null;
  if (isDemo(userId)) { const row = demo().sessions.find((r) => r.id === Number(id)); if (row) row.shareToken = token; return row ? token : null; }
  if (!db) return null;
  const rows = await db.update(s).set({ shareToken: token }).where(and(eq(s.userId, userId), eq(s.id, Number(id)))).returning({ id: s.id });
  return rows.length ? token : null;
}

/** Delete one of the member's openings (its cards go with it). */
export async function deleteOpening(userId, id) {
  const n = Number(id);
  if (isDemo(userId)) { const d = demo(); d.sessions = d.sessions.filter((r) => r.id !== n); d.cards = d.cards.filter((x) => x.sessionId !== n); return; }
  if (!db) return;
  await db.delete(s).where(and(eq(s.userId, userId), eq(s.id, n)));
}

/**
 * Add a pulled card to one of the member's openings; the same card again adds to its quantity.
 * card: { productId, name, setName, number, rarity, image, language, unitValue }. Returns { id } or { error }.
 */
export async function addPull(userId, sessionId, card, quantity = 1) {
  const open = await getOpening(userId, sessionId);
  if (!open) return { error: "That opening isn't in your pulls any more." };
  const qty = Math.min(99, Math.max(1, Math.floor(Number(quantity) || 1)));
  const lang = card.language && card.language !== "english" ? card.language : null;
  const same = open.cards.find((x) => x.productId === String(card.productId) && (x.language || null) === lang);
  if (same) {
    await setPullQuantity(userId, same.id, Math.min(99, same.quantity + qty));
    return { id: same.id, merged: true };
  }
  if (open.cards.length >= MAX_CARDS) return { error: `An opening can hold up to ${MAX_CARDS} different cards.` };
  const values = {
    sessionId: open.id, userId, productId: clip(card.productId, 40), name: clip(card.name, 160) || "Card",
    setName: clip(card.setName, 120) || null, number: clip(card.number, 30) || null, rarity: clip(card.rarity, 60) || null,
    image: /^https:\/\//.test(String(card.image || "")) ? String(card.image).slice(0, 400) : null, language: lang,
    quantity: qty, unitValue: Number.isFinite(Number(card.unitValue)) && card.unitValue !== null ? Number(card.unitValue) : null,
  };
  if (isDemo(userId)) {
    const d = demo();
    const row = { id: d.nextCard++, ...values, inCollection: false, createdAt: new Date() };
    d.cards.push(row);
    return { id: row.id };
  }
  const [row] = await db.insert(c).values(values).returning({ id: c.id });
  await db.update(s).set({ updatedAt: new Date() }).where(and(eq(s.userId, userId), eq(s.id, open.id)));
  return { id: row.id };
}

/** One pulled card, if it's the member's. */
export async function getPull(userId, cardId) {
  const n = Number(cardId);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (isDemo(userId)) return demo().cards.find((x) => x.id === n) || null;
  if (!db) return null;
  const [row] = await db.select().from(c).where(and(eq(c.userId, userId), eq(c.id, n))).limit(1);
  return row || null;
}

/** A pulled card's quantity (1 to 99). */
export async function setPullQuantity(userId, cardId, quantity) {
  const q = Math.min(99, Math.max(1, Math.floor(Number(quantity) || 1)));
  return patchPull(userId, cardId, { quantity: q });
}

/** Change a pulled card's own fields (quantity, unitValue, inCollection). */
export async function patchPull(userId, cardId, set) {
  if (isDemo(userId)) { const row = demo().cards.find((x) => x.id === Number(cardId)); if (row) Object.assign(row, set); return Boolean(row); }
  if (!db) return false;
  const rows = await db.update(c).set(set).where(and(eq(c.userId, userId), eq(c.id, Number(cardId)))).returning({ id: c.id });
  return rows.length > 0;
}

/** Take one card out of an opening. */
export async function removePull(userId, cardId) {
  if (isDemo(userId)) { const d = demo(); d.cards = d.cards.filter((x) => x.id !== Number(cardId)); return; }
  if (!db) return;
  await db.delete(c).where(and(eq(c.userId, userId), eq(c.id, Number(cardId))));
}

/**
 * The promo cards members have logged from openings of one sealed product (pull_card rows from the era's promo set in
 * openings of that product), the most-logged first: which promos the product comes with, learned from use. Only card
 * IDs and counts leave this function, never whose openings they were. Up to 6.
 */
export async function promosLoggedFrom(sealedProductId, promoSetName) {
  const id = String(sealedProductId || "");
  if (!id || !promoSetName) return [];
  if (!db) {
    const d = demo();
    const opens = new Set(d.sessions.filter((r) => r.sealedProductId === id).map((r) => r.id));
    const counts = new Map();
    for (const x of d.cards) if (opens.has(x.sessionId) && x.setName === promoSetName) counts.set(x.productId, (counts.get(x.productId) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([pid]) => pid);
  }
  try {
    const rows = await db.select({ productId: c.productId, n: sql`count(distinct ${c.userId})::int` }).from(c)
      .innerJoin(s, eq(s.id, c.sessionId))
      .where(and(eq(s.sealedProductId, id), eq(c.setName, promoSetName)))
      .groupBy(c.productId).orderBy(sql`2 desc`).limit(6);
    return rows.map((r) => r.productId);
  } catch { return []; }
}
