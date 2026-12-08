import "server-only";
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { log } from "@/lib/log";

// Every Pokémon card and sealed product, from TCGCSV (tcgcsv.com, free daily copies of TCGplayer's data), kept in our
// own database so search, set pages, collections and price alerts cost no price-service credits. lib/catalog.js reads
// it when Admin → Status has "Pokémon prices from" set to TCGCSV, and keeps the price service (PPT) for what TCGCSV
// doesn't have: graded values (eBay sales), and products it doesn't list.
//
// - English cards and sealed (category 3) and Japanese cards (category 85; Japanese sealed stays in lib/japanese-sealed.js
//   under "pkj-" IDs). The ID is TCGplayer's product number, the same one members' data already stores.
// - Near Mint market and low price per printing (TCGCSV has no other conditions). Our own price history: the lead
//   printing's Near Mint market once a day in pokemon_price_day, dated by TCGCSV's update (its last-updated.txt), not
//   the hour the import ran.
// - The import goes PER_RUN sets a cron run, newest first (about 690 sets: a full round in under a day), starting a new
//   round when TCGCSV has a new day's prices and the last round is done. Two requests a set, 150 ms apart, plus one
//   last-updated.txt a run: about 1,400 requests a day, under TCGCSV's 10,000.
// - Search reads a trigram index (pg_trgm) on each product's words; nothing big is held in memory.
// TCGCSV's rules: a custom User-Agent, ~100 ms between requests, under 10,000 requests a day, server side only.

const UA = process.env.TCGCSV_USER_AGENT || "card-collection-sync/1.0";
const T = schema.pokemonProducts;
const D = schema.pokemonPriceDays;
const SOURCES = [
  { category: 3, language: "english" },
  { category: 85, language: "japanese", cardsOnly: true },
];
const IMPORT_KEY = "pokemon_import";
const SETS_KEY = "pokemon_sets";
const SOURCE_KEY = "pokemon_source";
const PER_RUN = 30;
const KEEP_DAYS = 400;
const DAY_MS = 86400000;
const ROW_TTL = 10 * 60 * 1000;

/**
 * Which printing is a card's main one (its headline price, price alerts, quick adds): the first of these it has a
 * Near Mint price for. Checked against 5,966 of the price service's saved cards: it picks the service's own main
 * printing for 99.5% of them.
 */
export const PRINTING_ORDER = ["Normal", "Holofoil", "1st Edition Holofoil", "1st Edition", "Unlimited Holofoil", "Unlimited", "Reverse Holofoil"];
export function printingsInOrder(prices) {
  const keys = Object.keys(prices || {});
  const rank = (k) => { const i = PRINTING_ORDER.indexOf(k); return i < 0 ? PRINTING_ORDER.length : i; };
  const sorted = [...keys].sort((a, b) => rank(a) - rank(b));
  const lead = sorted.find((k) => prices[k]?.market != null);
  return lead ? [lead, ...sorted.filter((k) => k !== lead)] : sorted;
}

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bigImage = (url) => (url ? String(url).replace(/_200w\.jpg$/, "_in_400x400.jpg") : null);
const ext = (p, name) => (p.extendedData || []).find((e) => e.name === name)?.value ?? null;
/** Search words: lower case, accents and apostrophes dropped ("Pokémon", "Farfetch'd" -> "pokemon", "farfetchd"). */
export const searchWords = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
/** "004/102" -> "4", "TG01/TG30" -> "TG01", "SWSH180" -> "SWSH180", "#25" -> "25". */
export const numHead = (s) => String(s || "").toUpperCase().replace(/\s|\(.*\)|^#/g, "").split("/")[0].replace(/^0+(?=\w)/, "");

async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (!r.ok) throw new Error(`TCGCSV ${url.replace("https://tcgcsv.com", "")}: HTTP ${r.status}`);
  return (await r.json()).results || [];
}
const stampNow = () => fetch("https://tcgcsv.com/last-updated.txt", { headers: { "User-Agent": UA }, cache: "no-store" })
  .then((r) => (r.ok ? r.text() : "")).then((t) => t.trim()).catch(() => "");

/** One TCGCSV group's products as pokemon_product rows (a card has a number, or a rarity when it's an unnumbered promo). */
export function toRows(group, products, prices, { language, cardsOnly = false }) {
  const byId = new Map();
  for (const p of prices) {
    const m = byId.get(p.productId) || byId.set(p.productId, {}).get(p.productId);
    if (p.marketPrice != null || p.lowPrice != null) m[p.subTypeName || "Normal"] = { market: r2(p.marketPrice), low: r2(p.lowPrice) };
  }
  const code = group.abbreviation || "";
  return products.map((p) => {
    const number = ext(p, "Number");
    const rarity = ext(p, "Rarity");
    const type = number || rarity ? "card" : "sealed";
    const own = byId.get(p.productId) || {};
    const order = printingsInOrder(own);
    const prices = Object.fromEntries(order.map((k) => [k, own[k]]));
    const lead = order[0] ? own[order[0]]?.market ?? null : null;
    const head = number ? numHead(number) : null;
    const words = [...searchWords(p.name), ...searchWords(group.name), ...searchWords(code), ...searchWords(number),
      ...(head ? searchWords(head) : []), ...(type === "sealed" ? ["sealed"] : [])];
    return {
      productId: String(p.productId), language, groupId: group.groupId, setName: group.name, type, name: p.name,
      number: number || null, num: head, rarity: rarity || null, image: bigImage(p.imageUrl),
      url: p.url || `https://www.tcgplayer.com/product/${p.productId}`, prices, price: lead,
      search: ` ${[...new Set(words)].join(" ")} `,
    };
  }).filter((r) => !cardsOnly || r.type === "card");
}

/**
 * A set as listSets() shows it: its booster pack's picture (else a booster box, else any sealed product). TCGCSV gives a
 * set it has no date for (POP Series, Trainer Kits, Miscellaneous) the day of its update: no date, so it never shows as new.
 */
function toSet(group, rows, language, day) {
  const cards = rows.filter((r) => r.type === "card").length;
  const sealed = rows.filter((r) => r.type === "sealed" && r.image);
  const art = sealed.find((r) => /booster pack$/i.test(r.name)) || sealed.find((r) => /booster (display|box)$/i.test(r.name)) || sealed[0] || null;
  return {
    id: String(group.groupId), groupId: group.groupId, name: group.name, code: group.abbreviation || null, language,
    releaseDate: group.publishedOn && String(group.publishedOn).slice(0, 10) !== day ? String(group.publishedOn).slice(0, 10) : null, total: cards, sealed: rows.length - cards,
    image: art?.image || null,
  };
}

const save = (key, value) => db.insert(schema.appSettings).values({ key, value })
  .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
const setting = async (key) => (await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key)).limit(1).catch(() => []))[0]?.value ?? null;

/** Save one set's rows and today's price points. */
async function upsertRows(rows, day, now) {
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map((r) => ({ ...r, updatedAt: now }));
    await db.insert(T).values(batch).onConflictDoUpdate({
      target: T.productId,
      set: {
        language: sql`excluded.language`, groupId: sql`excluded.group_id`, setName: sql`excluded.set_name`, type: sql`excluded.type`,
        name: sql`excluded.name`, number: sql`excluded.number`, num: sql`excluded.num`, rarity: sql`excluded.rarity`,
        image: sql`coalesce(excluded.image, ${T.image})`, url: sql`excluded.url`, prices: sql`excluded.prices`,
        price: sql`excluded.price`, search: sql`excluded.search`, updatedAt: sql`excluded.updated_at`,
      },
    });
    const points = batch.filter((r) => r.price != null).map((r) => ({ productId: r.productId, day, price: r.price }));
    if (points.length) {
      await db.insert(D).values(points).onConflictDoUpdate({ target: [D.productId, D.day], set: { price: sql`excluded.price` } });
    }
  }
}

const newestFirst = (list) => [...list].sort((a, b) => String(b.publishedOn || b.releaseDate || "").localeCompare(String(a.publishedOn || a.releaseDate || "")));

/**
 * The import, PER_RUN sets a cron run (lib/catalog.js refreshPokemonCatalog, from the price-alert cron). Runs whether
 * or not the site reads the catalog yet, so it's full and checked before the switch. force: start a new round now.
 */
export async function refreshPokemon({ force = false, perRun = PER_RUN } = {}) {
  if (!db) return { skipped: "no database" };
  const st = (await setting(IMPORT_KEY)) || {};
  let queue = Array.isArray(st.queue) ? st.queue : [];
  let roundStamp = st.roundStamp || null;
  const stamp = await stampNow();
  if (!queue.length) {
    if (!force && stamp && st.stamp === stamp) return { skipped: "no new prices yet" };
    queue = [];
    for (const src of SOURCES) {
      const groups = await getJson(`https://tcgcsv.com/tcgplayer/${src.category}/groups`);
      queue.push(...newestFirst(groups).map((g) => ({ category: src.category, groupId: g.groupId, name: g.name, abbreviation: g.abbreviation || null, publishedOn: g.publishedOn || null })));
      await sleep(150);
    }
    // Newest sets of both languages first: they're the ones whose prices move.
    queue = newestFirst(queue);
    roundStamp = stamp || new Date().toISOString();
  }
  // The day these prices are from: TCGCSV's last update (it updates ~20:00 UTC), so a round that runs past midnight
  // still dates every set's point the same day.
  const day = String(stamp || roundStamp || new Date().toISOString()).slice(0, 10);
  const take = queue.slice(0, perRun);
  const rest = queue.slice(perRun);
  const now = new Date();
  const fresh = [];
  let products = 0;
  const failed = [];
  for (const grp of take) {
    const src = SOURCES.find((s) => s.category === grp.category);
    try {
      await sleep(150);
      const list = await getJson(`https://tcgcsv.com/tcgplayer/${grp.category}/${grp.groupId}/products`);
      await sleep(150);
      const prices = await getJson(`https://tcgcsv.com/tcgplayer/${grp.category}/${grp.groupId}/prices`).catch(() => []); // a new set can have no prices yet
      const rows = toRows(grp, list, prices, src);
      if (rows.length) await upsertRows(rows, day, now);
      fresh.push(toSet(grp, rows, src.language, day));
      products += rows.length;
    } catch (e) {
      failed.push(`${grp.name}: ${e.message}`);
    }
  }
  // The set lists (English and Japanese) in app_setting.
  const old = (await setting(SETS_KEY)) || [];
  const byId = new Map(old.map((s) => [s.id, s]));
  const added = fresh.filter((s) => !byId.has(s.id) && old.length && (s.total || s.sealed)).map((s) => s.name);
  for (const s of fresh) if (s.total || s.sealed) byId.set(s.id, s);
  const sets = newestFirst([...byId.values()]);
  if (fresh.length) await save(SETS_KEY, sets);
  const done = !rest.length;
  if (done) {
    // About 400 days of history are kept (catalog data, not member data).
    await db.delete(D).where(lt(D.day, new Date(Date.now() - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10))).catch(() => {});
  }
  const value = {
    at: fresh.length ? now.toISOString() : st.at || null, // pages reload their copies when this moves
    stamp: done ? roundStamp : st.stamp || null, roundStamp: done ? null : roundStamp, queue: rest,
    rounds: (st.rounds || 0) + (done ? 1 : 0), roundDoneAt: done ? now.toISOString() : st.roundDoneAt || null,
    day, sets: sets.length, products: done ? await countProducts() : st.products || null,
  };
  await save(IMPORT_KEY, value);
  if (failed.length) void log("prices", "warn", `Pokémon catalog import: ${failed.length} set${failed.length > 1 ? "s" : ""} didn't load (tried again next round): ${failed.slice(0, 3).join("; ")}`);
  if (added.length) void log("prices", "info", `New Pokémon sets in the catalog: ${added.slice(0, 10).join(", ")}`);
  if (done) void log("prices", "info", `Pokémon catalog imported from TCGCSV: ${value.products} products in ${sets.length} sets (prices of ${day})`);
  return { sets: take.length, products, left: rest.length, ...(failed.length ? { failed: failed.length } : {}) };
}

async function countProducts() {
  const [r] = await db.select({ n: sql`count(*)::int` }).from(T).catch(() => [{ n: null }]);
  return r?.n ?? null;
}

/** Admin → Status: the import's state. */
export async function pokemonImportStatus() {
  if (!db) return null;
  const v = await setting(IMPORT_KEY);
  return v ? { ...v, queue: undefined, left: (v.queue || []).length } : null;
}

// ---------- which source the site reads ----------
const src = globalThis.__tcgPokemonSource ?? (globalThis.__tcgPokemonSource = { at: 0, value: null });
/**
 * Does the site read Pokémon from this catalog ("tcgcsv") or the price service ("ppt", the default until switched)?
 * Admin → Status sets it; POKEMON_SOURCE overrides it (local testing). Read at most once a minute.
 */
export async function pokemonSource() {
  if (process.env.POKEMON_SOURCE) return process.env.POKEMON_SOURCE;
  if (!db) return "ppt";
  if (Date.now() - src.at > 60000) {
    src.at = Date.now();
    const v = await setting(SOURCE_KEY).catch(() => null);
    src.value = v?.source === "tcgcsv" ? "tcgcsv" : "ppt";
  }
  return src.value || "ppt";
}
export async function setPokemonSource(source) {
  if (!db) return;
  await save(SOURCE_KEY, { source: source === "tcgcsv" ? "tcgcsv" : "ppt", at: new Date().toISOString() });
  src.at = 0;
}
export const catalogOn = async () => Boolean(db) && (await pokemonSource()) === "tcgcsv";

// ---------- reading products ----------
// Rows (without history) by ID, kept 10 minutes: a page reads its products in one query (prefetch).
const rows = globalThis.__tcgPokemonRows ?? (globalThis.__tcgPokemonRows = new Map()); // id -> { at, row | null }
const hist = globalThis.__tcgPokemonHist ?? (globalThis.__tcgPokemonHist = new Map()); // id -> { at, points }
const COLS = { productId: T.productId, language: T.language, groupId: T.groupId, setName: T.setName, type: T.type, name: T.name,
  number: T.number, rarity: T.rarity, image: T.image, url: T.url, prices: T.prices, price: T.price };

/** Read these products' rows and 90 days of price history into memory, two queries in all. */
export async function prefetchPokemon(ids, { history = true } = {}) {
  if (!db) return;
  const now = Date.now();
  const want = [...new Set(ids.map(String))].filter((id) => /^\d+$/.test(id));
  const need = want.filter((id) => !(now - (rows.get(id)?.at || 0) < ROW_TTL));
  if (need.length) {
    const found = await db.select(COLS).from(T).where(inArray(T.productId, need));
    const by = new Map(found.map((r) => [r.productId, r]));
    for (const id of need) rows.set(id, { at: now, row: by.get(id) || null });
  }
  if (history) {
    const needH = want.filter((id) => rows.get(id)?.row && !(now - (hist.get(id)?.at || 0) < ROW_TTL));
    if (needH.length) {
      const since = new Date(now - 90 * DAY_MS).toISOString().slice(0, 10);
      const pts = await db.select().from(D).where(and(inArray(D.productId, needH), gte(D.day, since))).orderBy(asc(D.day));
      const by = new Map();
      for (const p of pts) (by.get(p.productId) || by.set(p.productId, []).get(p.productId)).push({ date: String(p.day).slice(0, 10), price: p.price });
      for (const id of needH) hist.set(id, { at: now, points: by.get(id) || [] });
    }
  }
  if (rows.size > 30000) rows.clear();
  if (hist.size > 30000) hist.clear();
}

/** One product's row (no history), or null when TCGCSV doesn't list it. */
export async function pokemonRow(id) {
  if (!/^\d+$/.test(String(id))) return null;
  if (!(Date.now() - (rows.get(String(id))?.at || 0) < ROW_TTL)) await prefetchPokemon([String(id)], { history: false });
  return rows.get(String(id))?.row ?? null;
}
/** A row prefetchPokemon already read (undefined when it hasn't). */
export const peekPokemonRow = (id) => rows.get(String(id))?.row;
/** One product's Near Mint price history, oldest first (the last 90 days). */
export async function pokemonHistory(id) {
  if (!(Date.now() - (hist.get(String(id))?.at || 0) < ROW_TTL)) await prefetchPokemon([String(id)]);
  return hist.get(String(id))?.points || [];
}

// ---------- sets ----------
const setsMem = globalThis.__tcgPokemonSets ?? (globalThis.__tcgPokemonSets = { at: 0, list: null });
/** Every set (English and Japanese), newest first, from the last import. */
export async function pokemonSets() {
  if (!db) return [];
  if (setsMem.list && Date.now() - setsMem.at < ROW_TTL) return setsMem.list;
  setsMem.list = (await setting(SETS_KEY)) || [];
  setsMem.at = Date.now();
  return setsMem.list;
}

/** A set's cards or sealed products (rows, no history), or null for a set TCGCSV doesn't have. */
export async function pokemonSetRows(setName, type = "card") {
  if (!db) return null;
  const list = await db.select(COLS).from(T).where(and(eq(T.setName, String(setName)), eq(T.type, type)));
  if (!list.length) {
    // No products of that type: is the set there at all?
    const [any] = await db.select({ id: T.productId }).from(T).where(eq(T.setName, String(setName))).limit(1);
    return any ? [] : null;
  }
  return list;
}

// ---------- search ----------
/**
 * Rows whose words contain each group of words (each group: any one of its words, as the start of a word), most
 * valuable first. words: [["buneary", "lopunny"], ["gx"]]. num: the card number before the slash; numPrefix: still
 * typing it. language: "english" / "japanese" / null (both). type: "card" / "sealed" / null.
 */
export async function searchRows({ words = [], num = null, numPrefix = false, language = null, type = null, limit = 200 }) {
  if (!db) return [];
  const conds = [];
  for (const group of words) {
    const alts = [...new Set(group.filter(Boolean))];
    if (!alts.length) continue;
    conds.push(sql`(${sql.join(alts.map((w) => sql`${T.search} like ${`% ${w}%`}`), sql` or `)})`);
  }
  if (num) conds.push(numPrefix ? sql`${T.num} like ${`${num}%`}` : eq(T.num, num));
  if (language) conds.push(eq(T.language, language));
  if (type) conds.push(eq(T.type, type));
  if (!conds.length) return [];
  return db.select(COLS).from(T).where(and(...conds)).orderBy(sql`${T.price} desc nulls last`).limit(limit);
}

/**
 * When nothing has every word: rows where each word of 4+ letters is in them or close to one of their words ("charzard"
 * -> Charizard; pg_trgm word similarity 0.5 or more, through the same index), closest first, then most valuable.
 */
export async function fuzzyRows({ words = [], num = null, language = null, type = null, limit = 60 }) {
  if (!db || !words.length) return [];
  const conds = words.map((w) => (w.length >= 4 ? sql`(${T.search} like ${`% ${w}%`} or ${w} <% ${T.search})` : sql`${T.search} like ${`% ${w}%`}`));
  if (num) conds.push(eq(T.num, num));
  if (language) conds.push(eq(T.language, language));
  if (type) conds.push(eq(T.type, type));
  const close = sql.join(words.map((w) => sql`word_similarity(${w}, ${T.search})`), sql` + `);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('pg_trgm.word_similarity_threshold', '0.5', true)`);
    return tx.select(COLS).from(T).where(and(...conds)).orderBy(sql`${close} desc`, sql`${T.price} desc nulls last`).limit(limit);
  });
}
