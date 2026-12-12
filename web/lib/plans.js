// Subscription plans. Keep in sync with the bot's config.yaml (plans:). What the site says each plan includes is
// worked out from these fields (and Admin → Features) in lib/plan-copy.js.
export const PLANS = {
  free: {
    key: "free",
    label: "Free",
    price: 0,
    tagline: "Free forever. No card needed.",
    maxProfiles: 1,
    maxCardsPerFilter: 3, // cards a deal filter may pick ("any card named …" counts as one)
    instantAlerts: false,
    liveFeed: false, // free members see deals only after the auction ends
    minDiscountFloor: 30,
    maxWindowMinutes: 10,
    minValueFloor: 30, // deals on cards worth $30+: cheaper cards rarely make a deal worth chasing, and skipping them
                       // keeps the deal bot's eBay calls for the cards that matter (Admin → Plans can change it)
    japanese: false,
    emailRecap: "monthly", // first week of each month (lib/recap.js); "weekly" or "daily" also work
    maxPriceWatches: 1, // always active; removing one frees a slot
    watchAlertChannels: ["email"],
    // Collection tracker: the core is free for everyone.
    collectionHistoryDays: 30, // how far back the value chart goes
    collectionPerformance: false, // Home → Performance: returns, profit on what you paid, best and worst buys
    collectionExport: false,
    collectionAlerts: false, // "missing from your set" deals and sell-high nudges
    gradingCheck: false, // full "worth grading?" list (Free sees the top 3)
    gradingFinder: false, // Grade & Flip: Ultra only (see ULTRA below)
    photoAppraiser: false, // snap a photo of cards: identify, price, add
    photoSearch: true, // Add cards: search by picture (camera or upload)
    photoSearchPerMonth: null, // search-by-picture photos a month (null = no monthly limit)
    photoSearchTotal: 75, // ...or in total, for good: Free gets 75 to try it, then it's Premium (null = none)
    appraisePerMonth: 0, // photo appraiser photos a month
    preGrade: false, // Pre-grade: photos of one card -> a 1.0-10.0 grade (lib/pregrade.js)
    pregradePerMonth: 0,
    collectionImport: true, // CSV import from other apps
    tradeAnalyzer: true,
    sellOnEbay: true,
    sellPerMonth: 3, // eBay listings a month through Sell on eBay
    trialDays: 0,
    cardRequests: true, // "Request a card or sealed product"
    // Price alerts that also watch eBay listings at or under the target: Premium. Each watched card costs the deal
    // bot eBay calls every day (per card, not shared like the deal scan), so it's kept to paying members.
    ebayListingAlerts: false,
    reportSales: true, // "Report a sale we're missing" on card pages
    decks: true, // Decks: the tournament meta and how much of each top deck you own (lib/meta.js)
    pulls: true, // Pulls: log what you pulled from each opening, and share a link to it (lib/pulls.js)
  },
  premium: {
    key: "premium",
    label: "Premium",
    price: 4.99,
    tagline: "Every deal, while there's still time.",
    maxProfiles: 15,
    maxCardsPerFilter: null, // unlimited (the filter itself stops at 100)
    instantAlerts: true,
    liveFeed: true,
    // The loosest filter sets how wide the deal bot scans for everyone (lib/deals.js scanSettings): a lower discount
    // means more price lookups, a longer window more listings to open per check. 20/20 keeps both in budget.
    minDiscountFloor: 20,
    maxWindowMinutes: 20,
    minValueFloor: 30,
    japanese: true,
    emailRecap: "monthly",
    maxPriceWatches: 25, // each card is a daily price check (~3 credits, shared) plus eBay watching: Admin → Plans
    watchAlertChannels: ["email", "push", "discord", "sms"],
    collectionHistoryDays: null, // all time
    collectionPerformance: true,
    collectionExport: true,
    collectionAlerts: true,
    gradingCheck: true,
    gradingFinder: false, // Grade & Flip: Ultra only (see ULTRA below)
    photoAppraiser: true,
    photoSearch: true,
    photoSearchTotal: null, // no lifetime total: 100 a month
    photoSearchPerMonth: 100, // each photo is a paid Claude call; a photo can hold up to 20 cards
    appraisePerMonth: 100,
    preGrade: false, // off until it's proven on real cards: admins can use it meanwhile; switch on in Admin → Plans
    pregradePerMonth: 10, // each card is about $1-2 of Claude Opus
    collectionImport: true,
    tradeAnalyzer: true,
    sellOnEbay: true,
    sellPerMonth: null,
    trialDays: 7, // free trial for a member's first subscription (card required; 0 = no trial)
    cardRequests: true,
    ebayListingAlerts: true,
    reportSales: true,
    decks: true,
    pulls: true,
  },
};

// Ultra is Premium plus its own features: everything Premium has (including what Admin → Plans changes) and these on
// top. A member on Ultra still has tier "premium" (every "is this member paying?" check, the Discord role and the bot
// read that); users.ultra says which paid plan it is, and lib/access.js effectivePlanKey turns the two into a plan.
export const ULTRA = {
  key: "ultra",
  label: "Ultra",
  price: 14.99,
  tagline: "Everything in Premium, plus tools for flipping cards.",
  gradingFinder: true, // Grade & Flip
};
PLANS.ultra = { ...PLANS.premium, ...ULTRA };

// Admin → Plans: the number limits, editable without code changes (app_setting "plan_limits":
// { free: { key: number|null }, premium: {…} }; null = unlimited). Loaded by lib/features.js with the features.
export const LIMITS = [
  { key: "maxProfiles", group: "Deals", label: "Deal filters", min: 1, max: 50, unlimited: false },
  { key: "maxCardsPerFilter", group: "Deals", label: "Cards per deal filter", help: "\"Any card named …\" counts as one card.", min: 1, max: 100, unlimited: true },
  { key: "minDiscountFloor", group: "Deals", label: "Smallest discount alerted", unit: "% below market", min: 5, max: 80, unlimited: false },
  { key: "minValueFloor", group: "Deals", label: "Cheapest card value covered", unit: "$", min: 0, max: 1000, unlimited: false },
  { key: "maxWindowMinutes", group: "Deals", label: "Earliest warning before an auction ends", unit: "minutes", min: 1, max: 60, unlimited: false },
  { key: "maxPriceWatches", group: "Alerts", label: "Price alerts", min: 0, max: 500, unlimited: true },
  { key: "photoSearchPerMonth", group: "Collection", label: "Search by picture photos a month", min: 0, max: 1000, unlimited: true },
  { key: "photoSearchTotal", group: "Collection", label: "Search by picture photos in total (instead of a month)", help: "Free's lifetime allowance: once it's used, search by picture is Premium. Unlimited = no total, the monthly limit applies.", min: 0, max: 10000, unlimited: true },
  { key: "appraisePerMonth", group: "Collection", label: "Photo appraiser photos a month", min: 0, max: 1000, unlimited: true },
  { key: "pregradePerMonth", group: "Collection", label: "Pre-grade cards a month", min: 0, max: 500, unlimited: true },
  { key: "sellPerMonth", group: "Collection", label: "Sell on eBay listings a month", min: 0, max: 1000, unlimited: true },
  { key: "trialDays", group: "Billing", label: "Free trial before the first charge", unit: "days", help: "Card required, first subscription only. 0 = no trial.", min: 0, max: 30, unlimited: false, premiumOnly: true },
];

/** Default limits (no admin choice): { free: {…}, premium: {…} }. */
export const defaultLimits = () => Object.fromEntries(["free", "premium"].map((t) => [t, Object.fromEntries(LIMITS.map((l) => [l.key, PLANS[t][l.key] ?? null]))]));

/** Clean up an admin's limits: known keys, whole numbers in range, null only where "unlimited" is allowed. */
export function normalizeLimits(raw) {
  const out = {};
  for (const tier of ["free", "premium"]) {
    const r = raw?.[tier] || {};
    const t = {};
    for (const l of LIMITS) {
      if (!(l.key in r) || (l.premiumOnly && tier === "free")) continue;
      const v = r[l.key];
      if (v === null && l.unlimited) { t[l.key] = null; continue; }
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) t[l.key] = Math.min(l.max, Math.max(l.min, n));
    }
    out[tier] = t;
  }
  return out;
}

export const PLAN_ORDER = ["free", "premium"];

// Admin → Features: which plan gets each feature, without code changes. Each feature switches one or more plan
// fields. The admin's choices live in the database (app_setting "plan_features": { key: { free, premium } }) and
// are loaded on the server by lib/features.js; anything not chosen there keeps the defaults above. A feature on for
// Free is always on for Premium too.
const hasChannel = (p, c) => p.watchAlertChannels.includes(c);
const withChannel = (p, c, on) => ({ watchAlertChannels: on ? [...new Set([...p.watchAlertChannels, c])] : p.watchAlertChannels.filter((x) => x !== c) });
export const FEATURES = [
  { key: "liveDeals", group: "Deals", label: "Live deals and instant deal alerts", help: "Deals while the auction is still running. Without it, members see deals after they end.",
    get: (p) => p.liveFeed, set: (p, on) => ({ liveFeed: on, instantAlerts: on }) },
  { key: "japaneseDeals", group: "Deals", label: "Japanese cards in deal filters", get: (p) => p.japanese, set: (p, on) => ({ japanese: on }) },
  { key: "pushAlerts", group: "Alerts", label: "Push notifications", help: "Instant alerts on members' phones and computers (Settings → Push notifications).",
    get: (p) => hasChannel(p, "push"), set: (p, on) => withChannel(p, "push", on) },
  { key: "discordAlerts", group: "Alerts", label: "Discord alerts", get: (p) => hasChannel(p, "discord"), set: (p, on) => withChannel(p, "discord", on) },
  { key: "textAlerts", group: "Alerts", label: "Text message alerts", get: (p) => hasChannel(p, "sms"), set: (p, on) => withChannel(p, "sms", on) },
  { key: "weeklyRecap", group: "Alerts", label: "Weekly email recap", help: "Without it, the recap is monthly.",
    get: (p) => p.emailRecap === "weekly" || p.emailRecap === "daily", set: (p, on) => ({ emailRecap: on ? "weekly" : "monthly" }) },
  { key: "collectionAlerts", group: "Alerts", label: "Sell-high alerts and set-completion deals", get: (p) => p.collectionAlerts, set: (p, on) => ({ collectionAlerts: on }) },
  { key: "ebayListingAlerts", group: "Alerts", label: "Price alerts that also watch eBay listings", help: "Alerts when a watched card is listed on eBay at or under the target price.",
    get: (p) => p.ebayListingAlerts, set: (p, on) => ({ ebayListingAlerts: on }) },
  { key: "fullHistory", group: "Collection", label: "All-time collection value chart", help: "Without it, the chart shows the last 30 days.",
    get: (p) => p.collectionHistoryDays === null, set: (p, on) => ({ collectionHistoryDays: on ? null : 30 }) },
  { key: "csvExport", group: "Collection", label: "Export collection as CSV", get: (p) => p.collectionExport, set: (p, on) => ({ collectionExport: on }) },
  { key: "csvImport", group: "Collection", label: "Import a CSV from another app", get: (p) => p.collectionImport, set: (p, on) => ({ collectionImport: on }) },
  { key: "gradingCheck", group: "Collection", label: "Full Worth Grading? list", help: "Without it, members see the top 3 cards.",
    get: (p) => p.gradingCheck, set: (p, on) => ({ gradingCheck: on }) },
  { key: "performance", group: "Collection", label: "Collection performance (Home → Performance)", help: "Returns, profit on what members paid, best and worst buys. Without it, the tab shows an invitation to Premium.",
    get: (p) => p.collectionPerformance, set: (p, on) => ({ collectionPerformance: on }) },
  { key: "photoAppraiser", group: "Collection", label: "Card scanner", get: (p) => p.photoAppraiser, set: (p, on) => ({ photoAppraiser: on }) },
  { key: "preGrade", group: "Collection", label: "Pre-grade (photo grading, 1.0-10.0)", help: "Front and back photos of one card: centering measured, corners, edges and surface examined. About $1-2 of AI per card. Admins can always use it.",
    get: (p) => p.preGrade, set: (p, on) => ({ preGrade: on }) },
  { key: "photoSearch", group: "Collection", label: "Search by picture", help: "Camera or photo upload in the Add cards search: we read the card and find it.",
    get: (p) => p.photoSearch, set: (p, on) => ({ photoSearch: on }) },
  { key: "tradeAnalyzer", group: "Collection", label: "Trade analyzer", get: (p) => p.tradeAnalyzer, set: (p, on) => ({ tradeAnalyzer: on }) },
  { key: "sellOnEbay", group: "Collection", label: "Sell on eBay", get: (p) => p.sellOnEbay, set: (p, on) => ({ sellOnEbay: on }) },
  { key: "cardRequests", group: "Collection", label: "Request a card or sealed product", help: "Members add cards our catalog doesn't have.",
    get: (p) => p.cardRequests, set: (p, on) => ({ cardRequests: on }) },
  { key: "reportSales", group: "Collection", label: "Report a sale we're missing", get: (p) => p.reportSales, set: (p, on) => ({ reportSales: on }) },
  { key: "decks", group: "Collection", label: "Decks (tournament meta and deck building)", help: "Top Standard decks from online tournaments, and how much of each one members already own.",
    get: (p) => p.decks, set: (p, on) => ({ decks: on }) },
  { key: "pulls", group: "Collection", label: "Pulls (log and share pack openings)", help: "Log the cards pulled from each product opened, look back by date, and share a link to an opening.",
    get: (p) => p.pulls, set: (p, on) => ({ pulls: on }) },
];

/** Who gets each feature by default (no admin choice): { key: { free, premium } }. */
export const defaultFeatures = () => Object.fromEntries(FEATURES.map((f) => [f.key, { free: Boolean(f.get(PLANS.free)), premium: Boolean(f.get(PLANS.premium)) }]));

/** Clean up an admin's choices: known features only, true/false, and on-for-Free means on-for-Premium. */
export function normalizeFeatures(raw) {
  const out = {};
  for (const f of FEATURES) {
    const r = raw?.[f.key];
    if (!r) continue;
    const free = Boolean(r.free);
    out[f.key] = { free, premium: free || Boolean(r.premium) };
  }
  return out;
}

const g = globalThis;
/** Server only (lib/features.js): the admin's current choices (features, and number limits). */
export function setFeatureOverrides(map, limits) {
  g.__tcgbFeatures = normalizeFeatures(map);
  if (limits !== undefined) g.__tcgbLimits = normalizeLimits(limits);
  g.__tcgbPlans = {};
}

export function planFor(tier) {
  if (tier === "ultra") return { ...planFor("premium"), ...ULTRA };
  const base = PLANS[tier] || PLANS.free;
  const overrides = g.__tcgbFeatures || {};
  const limits = g.__tcgbLimits?.[base.key] || {};
  if (!Object.keys(overrides).length && !Object.keys(limits).length) return base;
  const memo = (g.__tcgbPlans ||= {});
  if (memo[base.key]) return memo[base.key];
  let plan = { ...base, ...limits };
  for (const f of FEATURES) {
    const o = overrides[f.key];
    if (o && Boolean(f.get(plan)) !== o[base.key]) plan = { ...plan, ...f.set(plan, o[base.key]) };
  }
  return (memo[base.key] = plan);
}
