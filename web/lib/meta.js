import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { log } from "@/lib/log";
import { costToFinish } from "@/lib/deck-check";

// Decks: the Standard tournament meta and how much of each top deck a member already owns.
//
// Sources (evaluated Dec 2026):
//   - Limitless TCG's public API (play.limitlesstcg.com/api): online tournaments with standings, each player's deck
//     archetype and full 60-card list. No key needed; the limit is 50 requests per 5 minutes, and this sync stays far
//     under it (at most ~10 requests a run, runs 20+ minutes apart). Official Regionals/Worlds lists (RK9) are NOT used:
//     RK9's terms forbid automated collection and commercial use.
//   - TCGdex (api.tcgdex.net, MIT licensed): card names, pictures and set names for the set codes in those lists, and
//     the rules facts deck checks need (stage, regulation mark, Standard legality, ACE SPEC), read a set at a time
//     through its GraphQL card search. (pokemontcg.io was the other option; it's deprecated and stops working March 1, 2027.)
//   - TCGCSV (tcgcsv.com): free daily copies of TCGplayer's prices, the same source as Star Wars and Lorcana
//     (lib/tcgcsv.js), so no price-service credits. Its set abbreviations are the tournament lists' set codes.
//   - Limitless round results (pairings): who beat whom, for the matchup tables (one more request per tournament).
// Everything is copied into our own tables (lib/db/schema.js meta_*) by the scheduled job (app/api/cron/price-alerts),
// so pages never wait on either service.

const LIMITLESS = "https://play.limitlesstcg.com/api";
const TCGDEX = "https://api.tcgdex.net/v2/en";
const TCGDEX_GQL = "https://api.tcgdex.net/v2/graphql";
const TCGCSV = "https://tcgcsv.com/tcgplayer/3"; // category 3: Pokémon
const TCGCSV_UA = process.env.TCGCSV_USER_AGENT || "card-collection-sync/1.0";
const UA = "TCGBoogie/1.0 (+https://tcgboogie.com)";
export const META_DAYS = 14; // the window the Decks pages show
const KEEP_DAYS = 45; // rows older than this are pruned
const MIN_PLAYERS = 32; // smaller events are mostly noise
const SETTLE_HOURS = 12; // an online event is over well within this; its standings are final
const LIST_EVERY_MS = 3 * 3600000; // look for new tournaments at most every 3 hours
const STANDINGS_PER_RUN = 6;
const SETS_PER_RUN = 4;
const MATCHUPS_PER_RUN = 3; // tournaments read before matchups existed: standings + rounds again (2 requests each)
const RULES_SETS_PER_RUN = 4;
const PRICE_SETS_PER_RUN = 4; // TCGCSV: 2 requests a set, prices refreshed once a day
const PRICE_EVERY_MS = 20 * 3600000;
const SERIES = ["sv", "me"]; // the eras Standard is played from (TCGdex series ids)
const STATE_KEY = "meta_sync";

const get = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000), cache: "no-store" });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
};

async function readState() {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, STATE_KEY)).limit(1).catch(() => []);
  return row?.value || {};
}
async function writeState(value) {
  await db.insert(schema.appSettings).values({ key: STATE_KEY, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

/** Finished Standard events of 32+ players we don't have yet, newest first, from Limitless's tournament list. */
async function findTournaments() {
  const since = Date.now() - (META_DAYS + 7) * 86400000;
  const settled = Date.now() - SETTLE_HOURS * 3600000;
  let added = 0;
  for (let page = 1; page <= 6; page++) {
    const list = await get(`${LIMITLESS}/tournaments?game=PTCG&format=STANDARD&limit=50&page=${page}`);
    if (!Array.isArray(list) || !list.length) break;
    const fresh = list.filter((t) => t.players >= MIN_PLAYERS && new Date(t.date).getTime() < settled && new Date(t.date).getTime() > since);
    if (fresh.length) {
      const rows = await db.insert(schema.metaTournaments)
        .values(fresh.map((t) => ({ id: String(t.id), name: String(t.name || "Tournament").slice(0, 200), date: new Date(t.date), players: Number(t.players), format: "STANDARD" })))
        .onConflictDoNothing().returning({ id: schema.metaTournaments.id });
      added += rows.length;
    }
    if (new Date(list[list.length - 1].date).getTime() < since) break; // past the window
  }
  return added;
}

const winningOrEven = (r) => (r?.wins || 0) >= (r?.losses || 0);
const cleanList = (d) => {
  if (!d || typeof d !== "object") return null;
  const part = (xs) => (Array.isArray(xs) ? xs : []).map((c) => ({ count: Number(c.count) || 0, set: String(c.set || ""), number: String(c.number || ""), name: String(c.name || "") })).filter((c) => c.count && c.name);
  const out = { pokemon: part(d.pokemon), trainer: part(d.trainer), energy: part(d.energy) };
  return out.pokemon.length + out.trainer.length + out.energy.length ? out : null;
};

/**
 * Each deck's games against each other deck in one tournament, from its rounds: both sides of every game are counted
 * (Dragapult beat Gardevoir is a win row for one and a loss row for the other). Byes and mirror matches are skipped.
 */
async function saveMatchups(t, standings) {
  const pairings = await get(`${LIMITLESS}/tournaments/${encodeURIComponent(t.id)}/pairings`);
  const deckOf = new Map((Array.isArray(standings) ? standings : []).map((s) => [s.player, String(s.deck?.id || "other").slice(0, 80)]));
  const tally = new Map();
  const add = (a, b, k) => {
    const key = `${a}|${b}`;
    const r = tally.get(key) || { archetype: a, opponent: b, wins: 0, losses: 0, ties: 0 };
    r[k]++; tally.set(key, r);
  };
  for (const p of Array.isArray(pairings) ? pairings : []) {
    if (!p.player1 || !p.player2) continue; // a bye
    const a = deckOf.get(p.player1), b = deckOf.get(p.player2);
    if (!a || !b || a === b || a === "other" || b === "other") continue;
    if (p.winner === p.player1) { add(a, b, "wins"); add(b, a, "losses"); }
    else if (p.winner === p.player2) { add(b, a, "wins"); add(a, b, "losses"); }
    else if (p.winner === -1) { add(a, b, "ties"); add(b, a, "ties"); }
  }
  const rows = [...tally.values()].map((r) => ({ ...r, tournamentId: t.id, date: t.date }));
  for (let i = 0; i < rows.length; i += 300) await db.insert(schema.metaMatchups).values(rows.slice(i, i + 300)).onConflictDoNothing();
  await db.update(schema.metaTournaments).set({ matchupsAt: new Date() }).where(eq(schema.metaTournaments.id, t.id));
  return rows.length;
}

/** Tournaments read before matchups were collected: their standings (to know each player's deck) and rounds. */
async function backfillMatchups() {
  const T = schema.metaTournaments;
  const todo = await db.select().from(T).where(and(eq(T.status, "done"), sql`${T.matchupsAt} is null`, gte(T.date, since(META_DAYS))))
    .orderBy(desc(T.players)).limit(MATCHUPS_PER_RUN);
  let n = 0;
  for (const t of todo) {
    const standings = await get(`${LIMITLESS}/tournaments/${encodeURIComponent(t.id)}/standings`);
    await saveMatchups(t, standings);
    n++;
  }
  return n;
}

/** Read a waiting tournament's standings and save every player's deck. */
async function readStandings(t) {
  let standings;
  try { standings = await get(`${LIMITLESS}/tournaments/${encodeURIComponent(t.id)}/standings`); } catch (e) {
    await db.update(schema.metaTournaments).set({ status: "failed", fetchedAt: new Date() }).where(eq(schema.metaTournaments.id, t.id));
    throw e;
  }
  const rows = (Array.isArray(standings) ? standings : []).map((s) => ({
    tournamentId: t.id, date: t.date, players: t.players, placing: Number.isFinite(Number(s.placing)) ? Number(s.placing) : null,
    wins: Number(s.record?.wins) || 0, losses: Number(s.record?.losses) || 0, ties: Number(s.record?.ties) || 0,
    archetype: String(s.deck?.id || "other").slice(0, 80), archetypeName: String(s.deck?.name || "Other").slice(0, 120),
    decklist: winningOrEven(s.record) ? cleanList(s.decklist) : null,
  }));
  for (let i = 0; i < rows.length; i += 200) await db.insert(schema.metaDecks).values(rows.slice(i, i + 200));
  await db.update(schema.metaTournaments).set({ status: "done", decks: rows.length, fetchedAt: new Date() }).where(eq(schema.metaTournaments.id, t.id));
  // Rounds right away while we have the standings; if that fails, the backfill picks it up on a later run.
  try { await saveMatchups(t, standings); } catch { /* backfillMatchups retries */ }
  return rows.length;
}

/** Card names, pictures and set names from TCGdex, a few sets per run until every Standard-era set is in. */
async function fillSets(state) {
  const done = new Set(state.sets || []);
  if (!state.seriesAt || Date.now() - state.seriesAt > 86400000) {
    const ids = [];
    for (const s of SERIES) {
      const serie = await get(`${TCGDEX}/series/${s}`);
      for (const set of serie.sets || []) ids.push(set.id);
    }
    state.setIds = ids;
    state.seriesAt = Date.now();
  }
  const todo = (state.setIds || []).filter((id) => !done.has(id)).slice(0, SETS_PER_RUN);
  for (const id of todo) {
    const set = await get(`${TCGDEX}/sets/${encodeURIComponent(id)}`);
    const code = set.abbreviation?.official;
    if (code) (state.codes ||= {})[id] = code;
    if (code && Array.isArray(set.cards) && set.cards.length) {
      const rows = set.cards.map((c) => ({ setCode: code, number: String(c.localId).replace(/^0+(?=\w)/, ""), name: String(c.name || ""), setName: set.name || null, image: c.image || null }));
      for (let i = 0; i < rows.length; i += 300) {
        await db.insert(schema.metaCards).values(rows.slice(i, i + 300))
          .onConflictDoUpdate({ target: [schema.metaCards.setCode, schema.metaCards.number], set: { name: sql`excluded.name`, setName: sql`excluded.set_name`, image: sql`excluded.image` } });
      }
    }
    done.add(id);
  }
  state.sets = [...done];
  return todo.length;
}

const num = (s) => String(s || "").split("/")[0].replace(/^0+(?=\w)/, "");

/**
 * Rules facts for every card of a few sets per run (TCGdex's GraphQL card search, 100 cards a page): category, stage,
 * trainer type, regulation mark, Standard legality and ACE SPEC. Sets are read again weekly, since legality changes
 * at rotation.
 */
async function fillRules(state) {
  const done = state.rulesSets || {};
  const week = 7 * 86400000;
  const todo = (state.setIds || []).filter((id) => !done[id] || Date.now() - done[id] > week).slice(0, RULES_SETS_PER_RUN);
  for (const id of todo) {
    let code = state.codes?.[id];
    if (!code) {
      code = (await get(`${TCGDEX}/sets/${encodeURIComponent(id)}`)).abbreviation?.official;
      if (code) (state.codes ||= {})[id] = code;
    }
    if (code) {
      const cards = [];
      for (let page = 1; page <= 5; page++) {
        const r = await fetch(TCGDEX_GQL, {
          method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000), cache: "no-store",
          body: JSON.stringify({ query: `{ cards(filters: {id: "${id}-"}, pagination: {page: ${page}, count: 100}) { id localId category stage trainerType regulationMark rarity legal { standard } } }` }),
        });
        if (!r.ok) throw new Error(`TCGdex search answered ${r.status}`);
        const j = await r.json();
        const got = (j.data?.cards || []).filter((c) => String(c.id).startsWith(`${id}-`));
        cards.push(...got);
        if ((j.data?.cards || []).length < 100) break;
      }
      for (const c of cards) {
        await db.update(schema.metaCards).set({
          category: c.category || null, stage: c.stage || null, trainerType: c.trainerType || null, regulationMark: c.regulationMark || null,
          legalStandard: typeof c.legal?.standard === "boolean" ? c.legal.standard : null, aceSpec: /ace\s*spec/i.test(c.rarity || ""),
        }).where(and(eq(schema.metaCards.setCode, code), eq(schema.metaCards.number, num(c.localId))));
      }
    }
    done[id] = Date.now();
  }
  state.rulesSets = done;
  return todo.length;
}

/**
 * Prices for list cards from TCGCSV (TCGplayer's market price, cheapest printing), a few sets a run, each set once a
 * day. TCGCSV's rules: a custom User-Agent, a pause between requests, server side only.
 */
async function fillPrices(state) {
  const csv = async (path) => {
    await new Promise((w) => setTimeout(w, 150));
    const r = await fetch(`${TCGCSV}${path}`, { headers: { "User-Agent": TCGCSV_UA }, signal: AbortSignal.timeout(20000), cache: "no-store" });
    if (!r.ok) throw new Error(`TCGCSV ${path} answered ${r.status}`);
    return (await r.json()).results || [];
  };
  if (!state.groupsAt || Date.now() - state.groupsAt > 86400000) {
    state.groups = Object.fromEntries((await csv("/groups")).filter((g) => g.abbreviation).map((g) => [String(g.abbreviation).toUpperCase(), g.groupId]));
    state.groupsAt = Date.now();
  }
  const codes = (await db.selectDistinct({ code: schema.metaCards.setCode }).from(schema.metaCards)).map((r) => r.code);
  const priced = state.priced || {};
  const todo = codes.filter((c) => state.groups?.[c] && (!priced[c] || Date.now() - priced[c] > PRICE_EVERY_MS)).slice(0, PRICE_SETS_PER_RUN);
  for (const code of todo) {
    const g = state.groups[code];
    const [products, prices] = [await csv(`/${g}/products`), await csv(`/${g}/prices`)];
    const best = new Map();
    for (const p of prices) {
      const v = p.marketPrice ?? p.lowPrice;
      if (Number.isFinite(v) && v > 0 && (!best.has(p.productId) || v < best.get(p.productId))) best.set(p.productId, v);
    }
    const rows = [];
    for (const p of products) {
      const n = (p.extendedData || []).find((e) => e.name === "Number")?.value;
      if (!n || !best.has(p.productId)) continue;
      rows.push({ number: num(n), price: Math.round(best.get(p.productId) * 100) / 100, id: p.productId });
    }
    // Cheapest product per number (a set can list a card twice, e.g. a stamped version).
    const byNum = new Map();
    for (const r of rows) if (!byNum.has(r.number) || r.price < byNum.get(r.number).price) byNum.set(r.number, r);
    const list = [...byNum.values()];
    for (let i = 0; i < list.length; i += 200) {
      const chunk = list.slice(i, i + 200);
      await db.execute(sql`update meta_card m set price = v.price::float8, tcgplayer_id = v.id::int, price_at = now()
        from (values ${sql.join(chunk.map((r) => sql`(${r.number}, ${r.price}, ${r.id})`), sql`, `)}) as v(number, price, id)
        where m.set_code = ${code} and m.number = v.number`);
    }
    priced[code] = Date.now();
  }
  state.priced = priced;
  return todo.length;
}

/**
 * The scheduled sync (every price-alert run, 20+ minutes apart): new tournaments every 3 hours, a few waiting
 * standings each run, a few TCGdex sets until all are in, and rows past 45 days pruned. Never throws for one
 * service being down: the summary says what happened.
 */
export async function syncMeta() {
  if (!db) return { skipped: "no database" };
  const state = await readState();
  const out = {};
  try {
    if (!state.listAt || Date.now() - state.listAt > LIST_EVERY_MS) {
      out.found = await findTournaments();
      state.listAt = Date.now();
    }
  } catch (e) { out.listError = e.message; }
  try {
    const waiting = await db.select().from(schema.metaTournaments).where(eq(schema.metaTournaments.status, "pending"))
      .orderBy(desc(schema.metaTournaments.players)).limit(STANDINGS_PER_RUN);
    out.read = 0; out.decks = 0;
    for (const t of waiting) { out.decks += await readStandings(t); out.read++; }
  } catch (e) { out.standingsError = e.message; }
  try { out.matchups = await backfillMatchups(); } catch (e) { out.matchupsError = e.message; }
  try { out.sets = await fillSets(state); } catch (e) { out.setsError = e.message; }
  try { out.rules = await fillRules(state); } catch (e) { out.rulesError = e.message; }
  try { out.prices = await fillPrices(state); } catch (e) { out.pricesError = e.message; }
  try {
    if (!state.prunedAt || Date.now() - state.prunedAt > 86400000) {
      const old = new Date(Date.now() - KEEP_DAYS * 86400000);
      await db.delete(schema.metaTournaments).where(lt(schema.metaTournaments.date, old)); // decks go with them (cascade)
      state.prunedAt = Date.now();
    }
  } catch (e) { out.pruneError = e.message; }
  state.lastRun = { at: new Date().toISOString(), ...out };
  await writeState(state).catch(() => {});
  const errors = [out.listError, out.standingsError, out.matchupsError, out.setsError, out.rulesError, out.pricesError, out.pruneError].filter(Boolean);
  if (errors.length) await log("website", "warn", `Decks sync: ${errors.join("; ")}`, out);
  return out;
}

// ---------- Reading the meta (pages) ----------

// Demo mode (local preview, no database): one real tournament saved in lib/data/meta-demo.json (128 players, Dec 2026),
// plus a few owned cards, so the pages can be checked without the live data.
const demoMode = () => !db && process.env.DEMO_MODE === "1";
let demoCache;
async function demo() {
  if (!demoCache) {
    const { default: d } = await import("@/lib/data/meta-demo.json");
    demoCache = { ...d, entries: d.entries.map((e, i) => ({ ...e, id: e.id ?? i + 1, tournamentId: d.tournament.id, event: d.tournament.name, date: new Date(d.tournament.date), players: d.tournament.players })) };
  }
  return demoCache;
}
const DEMO_OWNED = [
  { name: "Boss's Orders - 114/132", setName: "ME: Mega Evolution", number: "114/132", quantity: 3 },
  { name: "Ultra Ball", setName: "SV: Scarlet & Violet", number: "196/198", quantity: 4 },
  { name: "Nest Ball", setName: "SV: Scarlet & Violet", number: "181/198", quantity: 2 },
  { name: "Mega Kangaskhan ex - 104/132", setName: "ME: Mega Evolution", number: "104/132", quantity: 2 },
  { name: "Dragapult ex - 130/167", setName: "SV06: Twilight Masquerade", number: "130/167", quantity: 1 },
  { name: "Psychic Energy", setName: "SVE: Scarlet & Violet Energies", number: "005", quantity: 10 },
];
/** Archetype stats from entries in memory (demo mode), the same shape metaArchetypes gives. */
function aggregate(entries) {
  const by = new Map();
  for (const e of entries) {
    const a = by.get(e.archetype) || { archetype: e.archetype, name: e.archetypeName, decks: 0, wins: 0, losses: 0, ties: 0, top8: 0, wonEvents: 0, ev: new Set() };
    a.decks++; a.wins += e.wins; a.losses += e.losses; a.ties += e.ties; a.top8 += e.placing <= 8 ? 1 : 0; a.wonEvents += e.placing === 1 ? 1 : 0; a.ev.add(e.tournamentId);
    by.set(e.archetype, a);
  }
  const total = entries.length || 1;
  return [...by.values()].map(({ ev, ...a }) => ({ ...a, events: ev.size, share: a.decks / total, winRate: winRate(a.wins, a.losses, a.ties) })).sort((x, y) => y.decks - x.decks);
}
const bestFirst = (a, b) => a.placing / a.players - b.placing / b.players || b.players - a.players;

const since = (days) => new Date(Date.now() - days * 86400000);
const winRate = (w, l, t) => (w + l + t ? w / (w + l + t) : null);

/** When the data was last updated and how much there is, for the page footer. */
export async function metaStatus(days = META_DAYS) {
  if (demoMode()) { const d = await demo(); return { events: 1, players: d.entries.length, latest: d.tournament.date }; }
  if (!db) return null;
  try {
    const [row] = await db.select({ events: sql`count(*)::int`, players: sql`coalesce(sum(${schema.metaTournaments.decks}), 0)::int`, latest: sql`max(${schema.metaTournaments.fetchedAt})` })
      .from(schema.metaTournaments).where(and(eq(schema.metaTournaments.status, "done"), gte(schema.metaTournaments.date, since(days))));
    return row;
  } catch { return null; }
}

/** Every archetype played in the window: share of all decks, win rate, top-8 finishes, events. Most played first. */
export async function metaArchetypes(days = META_DAYS) {
  if (demoMode()) return aggregate((await demo()).entries);
  if (!db) return [];
  const d = schema.metaDecks;
  try {
    const rows = await db.select({
      archetype: d.archetype, name: sql`max(${d.archetypeName})`, decks: sql`count(*)::int`,
      wins: sql`sum(${d.wins})::int`, losses: sql`sum(${d.losses})::int`, ties: sql`sum(${d.ties})::int`,
      top8: sql`count(*) filter (where ${d.placing} <= 8)::int`, wonEvents: sql`count(*) filter (where ${d.placing} = 1)::int`,
      events: sql`count(distinct ${d.tournamentId})::int`,
    }).from(d).where(gte(d.date, since(days))).groupBy(d.archetype).orderBy(desc(sql`count(*)`));
    const total = rows.reduce((s, r) => s + r.decks, 0) || 1;
    return rows.map((r) => ({ ...r, share: r.decks / total, winRate: winRate(r.wins, r.losses, r.ties) }));
  } catch { return []; }
}

/** The best result for each archetype (placing for the event's size), with its list: the list to build. */
export async function featuredLists(archetypes, days = META_DAYS) {
  if (demoMode()) {
    const out = new Map();
    for (const e of [...(await demo()).entries].filter((x) => x.decklist && x.placing).sort(bestFirst)) if (archetypes.includes(e.archetype) && !out.has(e.archetype)) out.set(e.archetype, e);
    return out;
  }
  if (!db || !archetypes.length) return new Map();
  const d = schema.metaDecks, t = schema.metaTournaments;
  try {
    const rows = await db.selectDistinctOn([d.archetype], {
      id: d.id, archetype: d.archetype, decklist: d.decklist, placing: d.placing, players: d.players, wins: d.wins, losses: d.losses, ties: d.ties,
      date: d.date, event: t.name, tournamentId: d.tournamentId,
    }).from(d).innerJoin(t, eq(t.id, d.tournamentId))
      .where(and(inArray(d.archetype, archetypes), gte(d.date, since(days)), isNotNull(d.decklist), isNotNull(d.placing)))
      .orderBy(d.archetype, asc(sql`${d.placing}::float / greatest(${d.players}, 1)`), desc(d.players));
    return new Map(rows.map((r) => [r.archetype, r]));
  } catch { return new Map(); }
}

/**
 * The best winning lists of each archetype (placing for the event's size), up to `per` each: for finding the list a
 * member is closest to building. Map archetype -> [{ id, decklist, placing, players, wins, losses, ties, date, event, tournamentId }].
 */
export async function winningLists(archetypes, per = 10, days = META_DAYS) {
  const out = new Map();
  if (!archetypes.length) return out;
  let rows;
  if (demoMode()) rows = (await demo()).entries.filter((e) => e.decklist && e.placing && archetypes.includes(e.archetype)).sort(bestFirst);
  else {
    if (!db) return out;
    try {
      const res = await db.execute(sql`
        select * from (
          select d.id, d.archetype, d.decklist, d.placing, d.players, d.wins, d.losses, d.ties, d.date, d.tournament_id as "tournamentId", t.name as event,
            row_number() over (partition by d.archetype order by d.placing::float / greatest(d.players, 1), d.players desc) as rn
          from meta_deck d join meta_tournament t on t.id = d.tournament_id
          where d.archetype in (${sql.join(archetypes.map((a) => sql`${a}`), sql`, `)}) and d.date >= ${since(days)}
            and d.decklist is not null and d.placing is not null
        ) x where rn <= ${per} order by archetype, rn`);
      rows = (res.rows || res).map((r) => ({ ...r, date: new Date(r.date) }));
    } catch { return out; }
  }
  for (const r of rows) {
    const list = out.get(r.archetype) || [];
    if (list.length < per) list.push(r);
    out.set(r.archetype, list);
  }
  return out;
}

/** One saved tournament list by id (the "?list=" choice on a deck page), if it belongs to that archetype. */
export async function deckListById(archetype, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (demoMode()) return (await demo()).entries.find((e) => e.id === n && e.archetype === archetype && e.decklist) || null;
  if (!db) return null;
  const d = schema.metaDecks, t = schema.metaTournaments;
  try {
    const [row] = await db.select({ id: d.id, archetype: d.archetype, decklist: d.decklist, placing: d.placing, players: d.players, wins: d.wins, losses: d.losses,
      ties: d.ties, date: d.date, event: t.name, tournamentId: d.tournamentId })
      .from(d).innerJoin(t, eq(t.id, d.tournamentId)).where(and(eq(d.id, n), eq(d.archetype, archetype), isNotNull(d.decklist))).limit(1);
    return row || null;
  } catch { return null; }
}

/** Owned copies by lowercased card name (any version), for swap suggestions. */
export function ownedByName(owned) {
  const m = new Map();
  for (const o of owned) m.set(normName(o.name), (m.get(normName(o.name)) || 0) + (o.quantity || 1));
  return m;
}

const LIST_PARTS = [["pokemon", "Pokémon"], ["trainer", "Trainer"], ["energy", "Energy"]];
export { LIST_PARTS };

/**
 * One archetype: its stats, featured list, core cards (how many winning lists play each card and how many copies)
 * and its best recent finishes.
 */
export async function archetypeDetail(archetype, days = META_DAYS) {
  if (demoMode()) {
    const all = await metaArchetypes(days);
    const stats = all.find((a) => a.archetype === archetype);
    if (!stats) return null;
    const mine = (await demo()).entries.filter((e) => e.archetype === archetype);
    const withList = mine.filter((e) => e.decklist);
    return { stats, rank: all.indexOf(stats) + 1, total: all.length, featured: (await featuredLists([archetype])).get(archetype) || null,
      core: coreCards(withList.map((e) => e.decklist)), lists: withList.length, finishes: mine.filter((e) => e.placing <= 8).sort(bestFirst).slice(0, 12) };
  }
  if (!db) return null;
  const d = schema.metaDecks, t = schema.metaTournaments;
  const all = await metaArchetypes(days);
  const stats = all.find((a) => a.archetype === archetype);
  if (!stats) return null;
  const rank = all.indexOf(stats) + 1;
  const featured = (await featuredLists([archetype], days)).get(archetype) || null;
  const lists = await db.select({ decklist: d.decklist }).from(d)
    .where(and(eq(d.archetype, archetype), gte(d.date, since(days)), isNotNull(d.decklist))).orderBy(desc(d.date)).limit(300);
  const core = coreCards(lists.map((l) => l.decklist));
  const finishes = await db.select({ placing: d.placing, players: d.players, wins: d.wins, losses: d.losses, ties: d.ties, date: d.date, event: t.name, tournamentId: d.tournamentId })
    .from(d).innerJoin(t, eq(t.id, d.tournamentId))
    .where(and(eq(d.archetype, archetype), gte(d.date, since(days)), sql`${d.placing} <= 8`)).orderBy(asc(d.placing), desc(d.players)).limit(12);
  return { stats, rank, total: all.length, featured, core, lists: lists.length, finishes };
}

/** How often each card shows up across a set of lists, and how many copies are usual. Cards grouped by name. */
export function coreCards(decklists) {
  const n = decklists.length;
  const by = new Map();
  for (const list of decklists) {
    for (const [part] of LIST_PARTS) {
      const seen = new Map();
      for (const c of list?.[part] || []) {
        const k = `${part}|${c.name.toLowerCase()}`;
        seen.set(k, { part, card: c, count: (seen.get(k)?.count || 0) + c.count });
      }
      for (const [k, s] of seen) {
        const e = by.get(k) || { part, name: s.card.name, lists: 0, copies: [], versions: new Map() };
        e.lists++; e.copies.push(s.count);
        const v = `${s.card.set}|${s.card.number}`; e.versions.set(v, (e.versions.get(v) || 0) + 1);
        by.set(k, e);
      }
    }
  }
  return [...by.values()].map((e) => {
    const sorted = e.copies.sort((a, b) => a - b);
    const [set, number] = [...e.versions.entries()].sort((a, b) => b[1] - a[1])[0][0].split("|");
    return { part: e.part, name: e.name, set, number, inclusion: n ? e.lists / n : 0, usual: sorted[Math.floor(sorted.length / 2)] };
  }).sort((a, b) => b.inclusion - a.inclusion || b.usual - a.usual);
}

/** Pictures and set names for the cards in lists: Map "SET|number" -> { name, setName, image }. */
export async function cardInfo(cards) {
  if (demoMode()) return new Map((await demo()).cards.map((r) => [`${r.setCode}|${r.number}`, r]));
  if (!db || !cards.length) return new Map();
  const keys = [...new Set(cards.map((c) => `${c.set}|${String(c.number).replace(/^0+(?=\w)/, "")}`))];
  try {
    const rows = await db.select().from(schema.metaCards)
      .where(sql`(${schema.metaCards.setCode} || '|' || ${schema.metaCards.number}) in (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`);
    return new Map(rows.map((r) => [`${r.setCode}|${r.number}`, r]));
  } catch { return new Map(); }
}
/**
 * Lowercased names that have at least one Standard-legal print. An older print of a reprinted card stays playable in
 * Standard (Trainers and Energy by name; Pokémon when the text matches), so a "not legal" print is checked against this.
 */
export async function legalNames(names) {
  const want = [...new Set(names.map((n) => String(n).toLowerCase()))];
  if (!want.length) return new Set();
  if (demoMode()) return new Set((await demo()).cards.filter((r) => r.legalStandard && want.includes(r.name.toLowerCase())).map((r) => r.name.toLowerCase()));
  if (!db) return new Set();
  try {
    const rows = await db.selectDistinct({ name: schema.metaCards.name }).from(schema.metaCards)
      .where(and(eq(schema.metaCards.legalStandard, true), sql`lower(${schema.metaCards.name}) in (${sql.join(want.map((n) => sql`${n}`), sql`, `)})`));
    return new Set(rows.map((r) => r.name.toLowerCase()));
  } catch { return new Set(); }
}
export const infoKey = (c) => `${c.set}|${String(c.number).replace(/^0+(?=\w)/, "")}`;

/**
 * How an archetype does against each other deck (games over the window, from tournament rounds), most played
 * opponents first: [{ opponent, name, wins, losses, ties, games, winRate }]. Mirror matches aren't counted.
 */
export async function metaMatchups(archetype, days = META_DAYS) {
  let rows;
  if (demoMode()) rows = (await demo()).matchups.filter((m) => m.archetype === archetype);
  else {
    if (!db) return [];
    const m = schema.metaMatchups;
    try {
      rows = await db.select({ opponent: m.opponent, wins: sql`sum(${m.wins})::int`, losses: sql`sum(${m.losses})::int`, ties: sql`sum(${m.ties})::int` })
        .from(m).where(and(eq(m.archetype, archetype), gte(m.date, since(days)))).groupBy(m.opponent);
    } catch { return []; }
  }
  const names = new Map((await metaArchetypes(days)).map((a) => [a.archetype, a.name]));
  return rows.map((r) => {
    const games = r.wins + r.losses + r.ties;
    return { ...r, name: names.get(r.opponent) || r.opponent, games, winRate: winRate(r.wins, r.losses, r.ties) };
  }).sort((a, b) => b.games - a.games);
}

/**
 * Prices for a list's cards: { exact: Map "SET|n" -> price, byName: Map lowercased name -> { price, set, number } }.
 * byName is the cheapest print of each Trainer and Energy with that name, since any print plays the same.
 */
export async function listPrices(cards) {
  const exact = new Map(), byName = new Map();
  const info = await cardInfo(cards);
  for (const [k, r] of info) if (r.price !== null && r.price !== undefined) exact.set(k, r.price);
  const names = [...new Set(cards.map((c) => c.name.toLowerCase()))];
  if (demoMode()) {
    for (const r of (await demo()).cards) {
      const k = r.name.toLowerCase();
      if (!names.includes(k) || r.category === "Pokemon" || r.price == null) continue;
      if (!byName.has(k) || r.price < byName.get(k).price) byName.set(k, { price: r.price, set: r.setCode, number: r.number });
    }
    return { exact, byName };
  }
  if (!db || !names.length) return { exact, byName };
  try {
    const c = schema.metaCards;
    const rows = await db.selectDistinctOn([sql`lower(${c.name})`], { name: sql`lower(${c.name})`, price: c.price, set: c.setCode, number: c.number }).from(c)
      .where(and(sql`lower(${c.name}) in (${sql.join(names.map((n) => sql`${n}`), sql`, `)})`, isNotNull(c.price), sql`coalesce(${c.category}, '') <> 'Pokemon'`))
      .orderBy(sql`lower(${c.name})`, asc(c.price));
    for (const r of rows) byName.set(r.name, { price: r.price, set: r.set, number: r.number });
  } catch { /* no prices yet */ }
  return { exact, byName };
}

// ---------- A member's collection against a list ----------

// Collection names come from TCGplayer ("Iono's Bellibolt ex - 279/217", "Mew ex - 205/165 (151 Metal Card)", set
// "ME: Ascended Heroes"); tournament lists say "Iono's Bellibolt ex", set code + "279".
export const normName = (s) => String(s || "").replace(/\s+-\s+.*$/, "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/[’`]/g, "'")
  .replace(/\s+/g, " ").trim().toLowerCase();
const normSet = (s) => String(s || "").replace(/^[^:]{1,12}:\s*/, "").trim().toLowerCase();
const normNum = (s) => String(s || "").split("/")[0].replace(/^0+(?=\w)/, "").toLowerCase();

/** The member's owned cards (raw and graded), for matching against lists. */
export async function ownedCards(userId) {
  if (demoMode()) return DEMO_OWNED;
  if (!db || !userId) return [];
  const c = schema.collectionItems;
  try {
    return await db.select({ name: c.name, setName: c.setName, number: c.number, quantity: c.quantity }).from(c)
      .where(and(eq(c.userId, userId), eq(c.list, "owned"), eq(c.productType, "card")));
  } catch { return []; }
}

/**
 * How much of a 60-card list the member owns. Trainers and Energy: any copy with the same name plays the same.
 * Pokémon: the same card (name, set and number) counts; other versions with the same name are listed separately,
 * since their attacks can differ. Returns { have, total, cards: [{ ...card, part, have, other }] }.
 */
export function matchList(decklist, owned, info = new Map()) {
  const byName = new Map();
  for (const o of owned) {
    const k = normName(o.name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(o);
  }
  let have = 0, total = 0;
  const cards = [];
  for (const [part] of LIST_PARTS) {
    for (const c of decklist?.[part] || []) {
      const mine = byName.get(normName(c.name)) || [];
      const qty = (xs) => xs.reduce((s, o) => s + (o.quantity || 1), 0);
      let exact, other = 0;
      if (part === "pokemon") {
        const setName = normSet(info.get(infoKey(c))?.setName);
        const same = mine.filter((o) => normNum(o.number) === normNum(c.number) && (!setName || normSet(o.setName) === setName));
        exact = qty(same);
        other = qty(mine) - exact;
      } else exact = qty(mine);
      const got = Math.min(c.count, exact);
      have += got; total += c.count;
      cards.push({ ...c, part, have: got, other: part === "pokemon" ? Math.min(c.count - got, other) : 0 });
    }
  }
  return { have, total, cards };
}

/**
 * Of several lists, the one a member is closest to building: least money left to spend, then fewest cards to get,
 * then the better finish (lists come best finish first). Returns { list, match, cost } or null.
 */
export function closestToBuild(lists, owned, info, prices) {
  let best = null;
  for (const list of lists) {
    const match = matchList(list.decklist, owned, info);
    const cost = costToFinish(match, prices);
    const left = match.total - match.have;
    if (!best || cost.total < best.cost.total - 0.005 || (Math.abs(cost.total - best.cost.total) < 0.005 && left < best.match.total - best.match.have)) best = { list, match, cost };
  }
  return best;
}
