import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { matchPromos, promoNames } from "@/lib/sealed-promos";
import { allWords, setsInSearch, withWords } from "@/lib/search-words";
import { setLabel } from "@/lib/sets";

// The promo cards a sealed product comes with, read from its TCGplayer listing. TCGCSV (tcgcsv.com) keeps a free daily
// copy of TCGplayer's catalog, descriptions included; its product IDs are our catalog IDs. The answer is kept in
// app_setting ("sealed_promos:<id>"), shared by everyone. New products need no setup: the first member to log one
// looks it up. Once every promo the listing names is found, the answer is kept for good (a product's contents don't
// change). New releases often go up before TCGplayer fills in the description or lists the promo cards, so until then
// it's read again: the next day when a named promo isn't listed yet, a week later when the listing names none.

const TCGCSV = "https://tcgcsv.com/tcgplayer/3"; // category 3: Pokémon
const UA = process.env.TCGCSV_USER_AGENT || "card-collection-sync/1.0";
const DAY = 86400000;
const fresh = (v) => v && Array.isArray(v.ids) && (v.complete || Date.now() - v.at < (v.names?.length ? DAY : 7 * DAY));
const GROUPS_MS = DAY;

const mem = globalThis.__tcgSealedPromos ?? (globalThis.__tcgSealedPromos = { groups: null, groupsAt: 0, products: new Map() });
mem.groupProducts ||= new Map(); // groupId -> { at, list }: a set's TCGCSV products, kept a day
mem.groupPrices ||= new Map(); // groupId -> { at, byId }: TCGplayer market prices, kept a day

async function csv(path) {
  await new Promise((w) => setTimeout(w, 120)); // TCGCSV asks for a pause between requests
  const r = await fetch(`${TCGCSV}${path}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000), cache: "no-store" });
  if (!r.ok) throw new Error(`TCGCSV ${path} answered ${r.status}`);
  return (await r.json()).results || [];
}

async function groupId(name) {
  if (!mem.groups || Date.now() - mem.groupsAt > GROUPS_MS) {
    mem.groups = new Map((await csv("/groups")).map((g) => [String(g.name).toLowerCase(), g.groupId]));
    mem.groupsAt = Date.now();
  }
  return mem.groups.get(String(name || "").toLowerCase()) ?? null;
}

/** A set's products on TCGCSV (cards and sealed), kept in memory for a day. */
async function groupProducts(g) {
  const hit = mem.groupProducts.get(g);
  if (hit && Date.now() - hit.at < GROUPS_MS) return hit.list;
  const list = await csv(`/${g}/products`);
  mem.groupProducts.set(g, { at: Date.now(), list });
  if (mem.groupProducts.size > 40) mem.groupProducts.delete(mem.groupProducts.keys().next().value);
  return list;
}

const extra = (p, key) => p.extendedData?.find((e) => e.name === key)?.value ?? null;

const key = (id) => `sealed_promos:${id}`;

async function saved(id) {
  const m = mem.products.get(id);
  if (fresh(m)) return m;
  if (!db) return null;
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key(id))).limit(1);
    const v = row?.value;
    if (fresh(v)) { mem.products.set(id, v); return v; }
  } catch { /* read it again */ }
  return null;
}

async function save(id, value) {
  mem.products.set(id, value);
  if (!db) return;
  await db.insert(schema.appSettings).values({ key: key(id), value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } }).catch(() => {});
}

/**
 * The promo set's card IDs that the sealed product's listing says it comes with ("1 foil promo card featuring Umbreon
 * ex"): [] when the listing names none, null when it couldn't be read (TCGCSV down, product or set not there).
 * sealed: { id, name, setName } from the catalog; promoSet: the era's promo set name ("ME: Mega Evolution Promo").
 */
export async function promosInSealed(sealed, promoSet) {
  const id = String(sealed?.id || "");
  if (!/^\d+$/.test(id) || !sealed.setName || !promoSet) return null;
  const known = await saved(id);
  if (known) return known.ids;
  try {
    const g = await groupId(sealed.setName);
    if (!g) return null;
    const product = (await groupProducts(g)).find((p) => String(p.productId) === id);
    if (!product) return null;
    const names = promoNames(extra(product, "Description") || extra(product, "CardText") || "");
    let ids = [];
    let complete = false;
    if (names.length) {
      const pg = await groupId(promoSet);
      if (!pg) return null;
      const promos = (await groupProducts(pg)).filter((p) => extra(p, "Number"))
        .map((p) => ({ id: String(p.productId), name: p.name, number: extra(p, "Number") }));
      const opts = { setName: setLabel(sealed.setName).name, sealedId: id, productName: product.name };
      ids = matchPromos(names, promos, opts);
      complete = names.every((n) => matchPromos([n], promos, opts).length > 0);
    }
    const value = { ids, names: names.map((n) => n.name), complete, at: Date.now() };
    await save(id, value);
    return ids;
  } catch {
    return null;
  }
}

// --- Sealed products straight from TCGplayer's listings ---
// The price service can be slow to add a new release's sealed products, and its set lists stop at 50 (a set like
// 30th Celebration has more). "What did you open?" also offers the set's sealed products from TCGCSV, so a member can
// always pick the box they opened. Same IDs as the catalog.

const bigImage = (url) => (url ? String(url).replace(/_200w\.jpg$/, "_in_400x400.jpg") : null);
// Words that name a kind of product, not a set ("30th etb" -> the set is the "30th" one).
const TYPE_WORDS = new Set(["elite", "trainer", "box", "booster", "bundle", "pack", "packs", "collection", "premium", "ultra", "super",
  "tin", "tins", "mini", "blister", "case", "display", "build", "battle", "deck", "pokemon", "center", "etb", "upc", "spc", "bb", "the", "and", "of", "ex"]);

/** A set's sealed products on TCGplayer (no code cards), shaped like catalog results. */
async function setSealedListed(setName) {
  const g = await groupId(setName);
  if (!g) return [];
  return (await groupProducts(g))
    .filter((p) => !extra(p, "Number") && !/^code card/i.test(p.name))
    .map((p) => ({ id: String(p.productId), type: "sealed", name: p.name, setName, image: bigImage(p.imageUrl), prices: {}, listed: true }));
}

/**
 * Sealed products for a "What did you open?" search, from the sets it names: the whole set name ("30th Celebration
 * etb") or one distinctive word of it ("30th etb"), newest sets first, two at most. term: the search with
 * abbreviations spelled out ("30th elite trainer box"); sets: the catalog's set list (newest first).
 */
export async function listedSealedFor(term, sets) {
  let hits = setsInSearch(term, sets);
  if (!hits.length) {
    const typed = allWords(term).filter((w) => w.length >= 3 && !TYPE_WORDS.has(w));
    hits = sets.filter((s) => {
      const words = allWords(setLabel(s.name).name);
      return typed.some((t) => words.includes(t)) && !/promo|jumbo|mcdonald/i.test(s.name);
    }).slice(0, 2).map((set) => {
      const words = allWords(setLabel(set.name).name);
      return { set, rest: allWords(term).filter((t) => !words.includes(t)) };
    });
  }
  try {
    const lists = await Promise.all(hits.slice(0, 2).map(async ({ set, rest }) => withWords(await setSealedListed(set.name), rest)));
    return lists.flat();
  } catch {
    return [];
  }
}

/**
 * The sealed product an opening was made from, when the price service doesn't have it: found on TCGCSV in the set
 * its name starts with ("30th Celebration Elite Trainer Box" -> "ME: 30th Celebration"). Returns { id, name, setName } or null.
 */
export async function listedSealedProduct(id, name, sets) {
  const n = String(name || "").toLowerCase().replace(/^pok[eé]mon\s+/, "");
  if (!/^\d+$/.test(String(id || "")) || !n) return null;
  const candidates = sets.filter((s) => { const l = setLabel(s.name).name.toLowerCase(); return l && n.startsWith(l); })
    .sort((a, b) => setLabel(b.name).name.length - setLabel(a.name).name.length).slice(0, 3);
  for (const set of candidates) {
    try {
      const hit = (await setSealedListed(set.name)).find((p) => p.id === String(id));
      if (hit) return hit;
    } catch { /* try the next */ }
  }
  return null;
}

/**
 * A Pokémon set's sealed products with TCGplayer's market price, for the set pages: free (TCGCSV, 2 requests a set,
 * kept a day), complete (the price service's set list stops at 50) and new releases included. Priciest first, cases
 * and displays (several boxes) after the boxes themselves. null when TCGCSV doesn't answer or has no such set.
 */
export async function setSealedPriced(setName) {
  try {
    const g = await groupId(setName);
    if (!g) return null;
    const list = await setSealedListed(setName);
    let hit = mem.groupPrices.get(g);
    if (!hit || Date.now() - hit.at > GROUPS_MS) {
      const byId = new Map();
      for (const r of await csv(`/${g}/prices`)) {
        const v = r.marketPrice ?? r.midPrice ?? null;
        if (Number.isFinite(v) && v > 0 && !byId.has(String(r.productId))) byId.set(String(r.productId), v);
      }
      hit = { at: Date.now(), byId };
      mem.groupPrices.set(g, hit);
      if (mem.groupPrices.size > 40) mem.groupPrices.delete(mem.groupPrices.keys().next().value);
    }
    const multi = (p) => /\b(case|display)\b/i.test(p.name);
    return list.map((p) => ({ ...p, prices: { market: hit.byId.get(p.id) ?? null } }))
      .sort((a, b) => multi(a) - multi(b) || (b.prices.market ?? 0) - (a.prices.market ?? 0) || a.name.localeCompare(b.name));
  } catch {
    return null;
  }
}
