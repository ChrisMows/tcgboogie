import "server-only";
import { eq } from "drizzle-orm";
import { appraiserReady } from "@/lib/appraise";
import { billingLive } from "@/lib/billing";
import { PLANS } from "@/lib/plans";
import { db, schema } from "@/lib/db";
import { emailCap, emailSender } from "@/lib/mail";
import { channelsReady } from "@/lib/notify";
import { effectivePlans } from "@/lib/plan-copy";
import { xReady } from "@/lib/x";

// Admin -> Feature map: every feature with what it costs, who provides it, its Free and Premium limits and what makes
// it grow. The plan limits are read from the plans (Admin -> Plans), today's numbers from Admin -> Usage, and what's
// switched on from the site's settings, so the page stays true as those change. When a feature or a vendor is added,
// add it here.

const n = (v) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });
const per = (v, unit) => (v === null || v === undefined ? "Unlimited" : v === 0 ? "—" : `${n(v)} ${unit}`);
const yes = (on, text = "✓") => (on ? text : "—");
const cap1 = (s) => s[0].toUpperCase() + s.slice(1);

// Haiku 5.5: $0.10 per million input tokens, $0.50 per million output. The site only counts total tokens, and most
// are input (photos), so the estimate assumes 90% input.
const CLAUDE_PER_TOKEN = (0.9 * 0.1 + 0.1 * 0.5) / 1e6;

/** The services we use. metric: the Admin -> Usage metric for today's use. */
function vendors(on) {
  return [
    { key: "ebay", name: "eBay Browse API", what: "Finding auctions, opening listings, final prices, eBay listing alerts, reported sales",
      price: "Free", limit: "5,000 calls a day (bot 4,500, website 500)", metric: "ebay_calls", cap: 5000, status: "live" },
    { key: "ppt", name: "PokemonPriceTracker", what: "Graded values (eBay graded sales) and played-copy prices; until Admin → Status switches Pokémon to the TCGCSV catalog, also card and sealed prices, card search and set lists. After the switch: graded values for cards members own or watch (the deal bot's refresh, owned slabs daily, the rest every 3 days), a card page whose graded values are over a week old, products TCGCSV doesn't list, the set list's series and logos (1 lookup a week), and the deal bot",
      price: "$9.99 a month", limit: "20,000 credits a day (2,000 kept for the website)", metric: "ppt_credits", cap: 20000, status: "live" },
    { key: "claude", name: "Anthropic Claude (Haiku 5.5)", what: "Deal photo checks, photo appraiser, search by picture, Boogie Bot, import columns",
      price: "Pay per use: about $0.001–0.002 a photo", limit: "No daily limit (Premium photo caps keep it in check)",
      metric: "claude_tokens", cost: true, status: on.claude ? "live" : "off" },
    { key: "resend", name: "Resend", what: "Every email: sign-in links, alerts, recaps, release notes",
      price: "$20 a month (Pro)", limit: `50,000 a month; daily safety limit ${on.emailCap ? n(on.emailCap) : "none"}`, metric: "emails", cap: on.emailCap,
      status: on.sender === "Resend" ? "live" : "off", note: on.sender === "Resend" ? null : `Sending through ${on.sender}` },
    { key: "hostinger", name: "Hostinger (website)", what: "Runs tcgboogie.com and the support@ mailbox", price: "Your Hostinger plan", limit: "—", status: "live" },
    { key: "vps", name: "Bot server (VPS)", what: "The deal bot, the database and nightly backups",
      price: "Your VPS plan", limit: "47 GB disk, 3.8 GB memory", metric: "vps_disk_gb", cap: 47.3, unit: "GB", status: "live" },
    { key: "discord", name: "Discord (BoogieBot)", what: "Deal and price alerts by DM (members must join the TCG Boogie server), your admin warnings", price: "Free", limit: "Discord's sending rate", status: on.discord ? "live" : "off" },
    { key: "push", name: "Web push", what: "Phone and computer notifications (first choice in every alert-channel picker; iPhone needs the home-screen app, which asks once)", price: "Free", limit: "—", status: "live" },
    { key: "twilio", name: "Twilio", what: "Text message alerts", price: "Per text", limit: "Per member daily cap (SMS_DEALS_PER_DAY)", status: on.sms ? "live" : "off" },
    { key: "firebase", name: "Google Firebase", what: "Push alerts to the Android WebView build (android-webview/, lib/fcm.js); not in use until that build ships", price: "Free", limit: "—", status: process.env.FCM_SERVICE_ACCOUNT ? "live" : "off" },
    { key: "stripe", name: "Stripe", what: "Premium subscriptions and the free trial", price: "Stripe's fee per payment", limit: "—", status: on.stripe ? "live" : "off" },
    { key: "x", name: "X (Twitter) API", what: "Posting Market Movers and release notes; the X ad pixel (ri3dv) and its Sign up / Start trial / Purchase events", price: "Per post (pixel free)", limit: "—", status: on.x ? "live" : "off" },
    { key: "tcgcsv", name: "TCGCSV", what: "Every Pokémon card and sealed product (English cards and sealed, Japanese cards; lib/pokemon-catalog.js, the default source once Admin → Status switches it); Star Wars: Unlimited and Disney Lorcana card and sealed prices (free daily copies of TCGplayer's prices; lib/tcgcsv.js, used by lib/swu.js and lib/lorcana.js); Pokémon prices for tournament deck cards (Decks: cost to finish, lib/meta.js fillPrices); the promo cards a sealed product's TCGplayer listing names, and a set's sealed products for Pulls' \"What did you open?\" (new releases the price service lacks, and sets with more than its 50; lib/sealed-contents.js)",
      price: "Free", limit: "About 2,400 requests a day: ~1,400 Pokémon catalog (30 sets a cron run, ~690 sets), ~70 Star Wars, ~45 Lorcana, ~10 Decks, ~850 Japanese sealed (15 sets a cron run) (groups daily, then 4 sets' products and prices per run, each set every 20 hours) (their limit: 10,000 a day, ~100 ms apart)", status: "live",
      note: "No contract: a one-person site copying TCGplayer's data. JustTCG Starter ($19/mo) is the licensed fallback (docs/star-wars-plan.md)" },
    { key: "tcgdex", name: "TCGdex", what: "Pictures for cards TCGplayer has none for; card names, pictures and set names for tournament decklists (Decks). MIT licensed", price: "Free", limit: "No published limit (we cache everything)", status: "live" },
    { key: "limitless", name: "Limitless TCG API", what: "Decks: Standard online tournaments, standings, deck archetypes and 60-card lists (play.limitlesstcg.com/api; lib/meta.js)",
      price: "Free", limit: "50 requests per 5 minutes without a key (the sync uses about 10 per run)", status: "live",
      note: "No published terms for commercial use: ask Limitless for an API key and written OK before promoting Decks. Official Regionals/Worlds lists (RK9) are not used: RK9's terms forbid it" },
    { key: "play", name: "Google Play", what: "The Android app (android-app/, the site in a Trusted Web Activity; new site features need no app update)", price: "$25 once", limit: "—", status: "off", note: "Being set up: closed test (12 testers, 14 days) before it goes public" },
    { key: "epn", name: "eBay Partner Network", what: "Commission on eBay links (earns money)", price: "Pays you", limit: "—", status: "live" },
  ];
}

// grows: what makes a feature's cost go up. shared = the same for 10 members or 10,000.
export const GROWS = {
  shared: { label: "Shared", help: "Costs the same however many members use it" },
  member: { label: "Per member", help: "Grows with every member who uses it" },
  card: { label: "Per card", help: "Grows with every card watched or owned" },
  use: { label: "Per use", help: "Each use costs something (capped by the plan)" },
};

/** Every feature: { area, name, what, vendors, grows, free, premium, link }. free / premium: what each plan gets. */
function features(free, premium, sms) {
  const ch = (p) => ["Email", p.watchAlertChannels.includes("push") && "push", p.watchAlertChannels.includes("discord") && "Discord",
    p.watchAlertChannels.includes("sms") && (sms ? "text" : "text (soon)")].filter(Boolean).join(", ");
  return [
    { area: "Deals", name: "Deal finder", link: "/app/deals", grows: "shared", vendors: ["ebay", "ppt", "claude", "vps"],
      what: "Scans eBay auctions ending soon, prices each card, photo-checks likely deals. One scan serves every member.",
      free: `After the auction ends · ${free.minDiscountFloor}%+ off · $${free.minValueFloor}+ cards`,
      premium: `Live, while you can bid · ${premium.minDiscountFloor}%+ off · $${premium.minValueFloor}+ cards` },
    { area: "Deals", name: "Deal filters", link: "/app/deals", grows: "shared", vendors: [],
      what: "Which deals reach a member: cards, grades, discount, value. The lightning on a card page makes one for that card from 3 quick choices (raw/graded, how far under market, minutes left).",
      free: `${free.maxProfiles} filter, ${per(free.maxCardsPerFilter, "cards")}`, premium: `${premium.maxProfiles} filters, ${per(premium.maxCardsPerFilter, "cards")}` },
    { area: "Deals", name: "Deal alerts", link: "/app/account#alerts", grows: "member", vendors: ["resend", "discord", "push", "twilio", "epn"],
      what: "Each matching deal sent to the member (bundled in email, capped per day).", free: ch(free), premium: ch(premium) },
    { area: "Deals", name: "Market Movers", link: "/sales", grows: "shared", vendors: ["ebay", "ppt", "x", "epn"],
      what: "Public page of caught deals, new highs and big sales; ready-made X posts.", free: "✓ (public)", premium: "✓" },

    { area: "Price alerts", name: "Price alerts", link: "/app/watches", grows: "card", vendors: ["ppt", "resend", "discord", "push", "twilio"],
      what: "A member's target price on a card, or a new high / new low (each time it beats the record we've seen), checked daily against the market. Set from the bell beside a card's name in one tap.",
      free: per(free.maxPriceWatches, "alert"), premium: per(premium.maxPriceWatches, "alerts") },
    { area: "Price alerts", name: "eBay listing alerts", link: "/app/watches", grows: "card", vendors: ["ebay"],
      what: "Also searches eBay Buy It Now for the card: daily when the target is close to market, every 3 days, or weekly for long shots.",
      free: yes(free.ebayListingAlerts), premium: yes(premium.ebayListingAlerts, "✓ (1,000 searches a day max)") },
    { area: "Price alerts", name: "Sell-high and set alerts", link: "/app/collection", grows: "card", vendors: ["ppt", "resend"],
      what: "Collection cards up 25%+ in a week; deals on cards missing from a set.", free: yes(free.collectionAlerts), premium: yes(premium.collectionAlerts) },

    { area: "Collection", name: "Home", link: "/app/home", grows: "card", vendors: ["ppt"],
      what: "Where members land: collection value with a 30-day line, price alerts that hit, deals their filters caught, their week's movers and Market today. Reads the same saved prices as the collection plus the 15-minute market cache: no extra price service or eBay calls.",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "Collection performance", link: "/app/home?view=performance", grows: "shared", vendors: [],
      what: "Home → Performance: all-time value chart with cost, returns per range, profit on what was paid, best and worst buys, most valuable, raw/graded/sealed split. Worked out from saved values only.",
      free: free.collectionPerformance ? "✓" : "— (sees an invitation to Premium)", premium: yes(premium.collectionPerformance) },
    { area: "Collection", name: "Profile & signature cards", link: "/app/profile", grows: "card", vendors: ["ppt"],
      what: "Profile (avatar menu): picture, name, plan, card/graded/sealed counts and value, up to 3 signature cards, and Settings and Support as links. Share my profile (off by default) makes a private /p/<token> link showing the picture, first name, plan and signature cards (values only if switched on); off kills the link. Reads saved values only; two columns on user (showcase, share_token).",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "All sets", link: "/sets", grows: "shared", vendors: ["ppt", "tcgcsv"],
      what: "Every set by era, whatever you collect, public (app/sets/page.js). The header's Sets menu (components/SetsMenu.js) shows the 8 newest main sets (lib/sets.js newestSets), the eras and All sets on hover. Reads the set list the price service gives, cached a week: no extra lookups. Each set has a public page (app/sets/[set]/page.js) with every card's Near Mint price: visitors and crawlers see saved prices only (lib/catalog.js getSetCards savedOnly), a member's visit loads a set nobody has opened (rate-limited, a credit per card). At the top, the set's facts (components/SetFacts.js, both set pages): release date, card count split into the main set (distinct numbers up to the printed total) and secret rares (Star Wars and Lorcana: special versions), and its kinds of sealed product (ETB, booster box, bundle, pack, blister, Build & Battle, tin, Ultra-Premium, collection, decks; Star Wars and Lorcana: box, pack, prerelease, decks, gift box/trove) as small icons, lit when the set has one (count and lowest price on hover) and greyed when not, read from the same sealed list, no extra lookups. Below the cards, the set's sealed products with TCGplayer's market price (components/SetSealed.js; Pokémon from TCGCSV, lib/sealed-contents.js setSealedPriced, 2 free requests a set kept a day, every product including new releases; Star Wars and Lorcana from their saved copy); the collection's set page shows the same list, and only falls back to the price service's list (on request, credits) when TCGCSV doesn't answer.", free: "✓", premium: "✓" },
    { area: "Collection", name: "Pokémon catalog (TCGCSV)", link: "/app/admin", grows: "shared", vendors: ["tcgcsv", "vps", "ppt"],
      what: "Every Pokémon card and sealed product in our own database, so search, set lists, set pages, Pulls, collection Near Mint values, price alerts and the trade analyzer cost no price-service credits (lib/pokemon-catalog.js, read by lib/catalog.js). The price-alert cron imports 30 sets a run from TCGCSV (English cards and sealed, category 3; Japanese cards, category 85; Japanese sealed stays under pkj-), newest first, a full round of ~690 sets in under a day after TCGCSV updates (~20:00 UTC); rows in pokemon_product (TCGplayer product ID, the same ID members' data stores; Near Mint market and low per printing; a search column with a pg_trgm trigram index), set lists in app_setting pokemon_sets, progress in pokemon_import. Our own price history: the lead printing's Near Mint market once a day in pokemon_price_day (~400 days kept), the 90 days before the import from TCGCSV's daily archives (pokemon-deal-finder/deploy/pokemon_price_backfill.py, run once). Search: each typed word starts a word of the name, set or number (trigram index), TAG TEAM searches take evolution families, typos by trigram word similarity, then every word but one; candidates most valuable first, ranked like before (lib/catalog.js matchScore). Played copies (TCGCSV has Near Mint only): Near Mint times the typical discount for the card's price (LP 89-60%, MP 71-43%, HP 49-31%, DMG 49-24%, measured on 2,921 saved cards), shown as \"est.\", or the price service's real prices when its saved answer is under a week old. Graded values: the price service's saved answer (refreshed by the deal bot; a card page buys a fresh one when it's over a week old, under the card-page limits). Admin → Status shows the import and has the switch (app_setting pokemon_source; back to the price service any time). Search boxes start at 3 letters and narrow the results already shown while the member keeps typing (lib/search-narrow.js). Printings: a card in more than one shows each with its Near Mint price on its Add cards tile and in the add form (Reverse Holo included), the one picked setting the price and + Add; \"reverse\", \"rev holo\" or \"rh\" in a search opens the tiles on the Reverse Holo and isn't searched as a name (lib/collection.js printingInSearch).", free: "✓", premium: "✓" },
    { area: "Collection", name: "Japanese sealed products", vendors: ["tcgcsv"],
      what: "Japanese Pokémon booster boxes, packs, decks and collections with TCGplayer prices (lib/japanese-sealed.js on the shared TCGCSV engine, category 85, sealed only: unnumbered promo cards have a rarity and are left out). IDs pkj-<TCGplayer product>, rows in swu_product, sets in app_setting pkj_sets (no set pages, not on Sets). The price-alert cron imports the next 15 sets every run, newest first (a full round of 460+ sets about once a day after TCGCSV updates; sets with no sealed products looked at weekly; progress in app_setting pkj_import). In Add cards and Pulls' \"What did you open?\" search, ranked by match among the Pokémon results (lib/search-rank.js); collection, wishlist, price alerts and a card page with our own daily price history. A Japanese opening in Pulls has no set list (cards come from Search every set).", free: "✓", premium: "✓" },
    { area: "Collection", name: "Star Wars: Unlimited", link: "/sets?era=star-wars-unlimited", grows: "shared", vendors: ["tcgcsv"],
      what: "Star Wars: Unlimited cards and sealed product alongside Pokémon (lib/swu.js): search, collection, wishlist, price alerts, set pages (public and Collection → Sets) and card pages. The price-alert cron imports every set once a day after TCGCSV updates (~20:00 UTC) into swu_product, with our own daily price history; pages read a copy in memory. Search (lib/card-requests.js searchWithRequests): a search naming the game, a special version, any of its imported sets (so a new set counts the day it lands) or a set code with a number (\"sor 10\") lists Star Wars first; otherwise each Star Wars and Lorcana card goes where its match puts it among the Pokémon results (lib/search-rank.js: name and number typed out beats loose Pokémon matches; numbers match with or without leading zeros). After every import a search check (lib/tcgcsv.js checkSearch) types each set's 3 priciest cards by name and number and logs an error, emailed to admins, when one doesn't come up in the first 5 (result in app_setting swu_import / lorcana_import searchCheck); new sets are logged. IDs are swu-<TCGplayer product>; Hyperspace, Showcase and Prestige are their own products, Normal and Foil their printings. Near Mint only (other conditions and graded copies keep the member's own value). Not yet: deals, graded values, Grade & Flip, Sell on eBay, reported sales.",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "Disney Lorcana", link: "/sets?era=disney-lorcana", grows: "shared", vendors: ["tcgcsv"],
      what: "Disney Lorcana cards and sealed product, built the same way as Star Wars on the shared TCGCSV engine (lib/tcgcsv.js, settings in lib/lorcana.js, TCGCSV category 71): search, collection, wishlist, price alerts, set pages (a third tab on Sets, groups Main sets / Illumineer's Quest / Promos) and card pages (ink, type, cost, lore). Rows share the swu_product table with IDs lcr-<TCGplayer product>; sets in app_setting lorcana_sets. The price-alert cron imports it once a day on a run where Star Wars didn't just import. Enchanted, Epic and Iconic are their own products (Holofoil only); Normal and Cold Foil are a regular card's printings. Near Mint only. Not yet: deals, graded values, Grade & Flip, Sell on eBay, reported sales.",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "Collection tracker", link: "/app/collection", grows: "card", vendors: ["ppt"],
      what: "Every card's value, updated daily, with its change over the last day and the value chart. Top Movers (/app/collection/movers) lists every card up and down by range. Reads saved prices only; graded copies use their own saved daily values (item_value_daily), written when the member opens Home or Collection. The total sits on a dial (components/ValueDial.js): Floor, Market (default) and Ceiling, the low and high ends of each card's recent sales (lib/catalog.js rangeOf, 20th and 80th percentile, each day or eBay sale once, 3+ sales), added up in lib/collection.js summarize. Values the member typed in, sealed product and cards with too few sales count the same in all three. The chart, day change and alerts stay on Market. Safety net (lib/stuck-values.js, with the price-alert cron, saved prices only): copies on a member's own value whose card now has a market price get it saved; raw copies whose printing can't be told apart, and member-added cards matching several priced cards, show amber on Admin -> Status (Collection values). Copies saved with no printing use the card's main printing (lib/collection.js printingFor).",
      free: `✓ · ${free.collectionHistoryDays === null ? "all-time" : `${free.collectionHistoryDays}-day`} chart`,
      premium: `✓ · ${premium.collectionHistoryDays === null ? "all-time" : `${premium.collectionHistoryDays}-day`} chart` },
    { area: "Collection", name: "Collection lock", link: "/app/account#collection-lock", grows: "use", vendors: ["resend"],
      what: "A member locks their collection with a 4-digit PIN (the padlock beside Hide value under the collection total, components/CollectionHero.js: the first time it walks them through choosing a PIN, components/CollectionLockSetup.js; after that it locks at once, and while locked it's amber and opens the PIN box. Also Settings → Collection lock, components/CollectionLockSettings.js). The unlock box and the first-time setup use a tap keypad (components/PinPad.js, also the keyboard's number keys) that checks the PIN on the 4th digit. so nobody else using their phone or computer can add, edit, delete, move to a binder, mark for grading, import or add from Pulls; viewing still works. The PIN is stored hashed (scrypt, its own salt) in app_setting collection_lock:<member>, no new column (lib/collection-lock.js). Blocked on the server twice: each collection action returns a friendly \"locked\" answer, and every write in lib/store.js (createItem, updateItem, deleteItem, binders) throws while locked. A bar at the top of member pages (components/CollectionLockBar.js) shows Locked with Unlock; after unlocking, a note saying until when shows for 4 seconds, once per unlock; the unlock keypad and the first-time setup open as a pop-up over the middle of the screen (components/LockDialog.js), wherever the member is on the page; a change turned away by the lock opens the keypad by itself (toasts and form errors via components/LockedErr.js), and those messages keep an Unlock button and clear once unlocked. Unlocking sets a signed browser-session cookie good for 60 minutes (closing the browser locks it again); changing the PIN ends every unlock. PIN tries are rate-limited (pinTry 5 per 15 minutes, pinTryDay 20 a day, right PINs don't count). After too many wrong PINs the message says when they can try again (lib/rate-limit.js limitEndsAt) and offers Forgot PIN. Forgot PIN (in the unlock box, wrong-PIN and lockout messages, and Settings) emails a link (pinResetEmail, 3 a day; valid an hour, only for the current PIN; lib/collection-lock-mail.js) to /api/collection-lock/reset, which opens Settings at the reset step on any device, through sign-in first when needed; its button turns the lock off. Support: Admin → Members → Account has \"Turn off collection lock\" (admin log + Logs). Every turn-off and PIN change, by any route, emails the member a heads-up. FAQ: \"How do I lock my collection, and what if I forget my PIN?\". Account deletion removes the PIN row.",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "Card scanner", link: "/app/collection/photo", grows: "use", vendors: ["claude", "ppt"],
      what: "A photo of up to 20 cards: each one found, valued and ready to add.",
      free: per(free.photoAppraiser ? free.appraisePerMonth : 0, "photos a month"), premium: per(premium.photoAppraiser ? premium.appraisePerMonth : 0, "photos a month") },
    { area: "Collection", name: "Search by picture", link: "/app/collection", grows: "use", vendors: ["claude", "ppt"],
      what: "The 📷 in Add cards: photograph cards to find them.",
      free: free.photoSearch && free.photoSearchTotal != null ? `${n(free.photoSearchTotal)} photos in total, then Premium` : per(free.photoSearch ? free.photoSearchPerMonth : 0, "photos a month"),
      premium: premium.photoSearch && premium.photoSearchTotal != null ? `${n(premium.photoSearchTotal)} photos in total` : per(premium.photoSearch ? premium.photoSearchPerMonth : 0, "photos a month") },
    { area: "Collection", name: "Import from other apps", link: "/app/collection/import", grows: "use", vendors: ["claude", "ppt"],
      what: "CSV files from other apps; Claude reads columns we don't recognise.", free: yes(free.collectionImport), premium: yes(premium.collectionImport) },
    { area: "Collection", name: "Sell on eBay", link: "/app/collection", grows: "use", vendors: ["ebay"],
      what: "Lists a member's card on their own eBay account (eBay's Inventory API: its own limits, not the Browse budget).",
      free: per(free.sellOnEbay ? free.sellPerMonth : 0, "a month"), premium: per(premium.sellOnEbay ? premium.sellPerMonth : 0, "a month") },
    { area: "Collection", name: "Worth grading?", link: "/app/collection", grows: "card", vendors: ["ppt"],
      what: "Which raw cards would gain the most from grading.", free: free.gradingCheck ? "✓" : "Top 3", premium: premium.gradingCheck ? "✓" : "Top 3" },
    { area: "Collection", name: "Grade & Flip", link: "/app/grade-and-flip", grows: "shared", vendors: ["vps"],
      what: "Cards anywhere with a big raw-to-graded price gap. Copies prices already saved (grading_gap table, filled by the cron job): no price lookups. Each card gets a Flip Score (lib/grading.js flipScore). New to your list: cards that pass the member's filters now but didn't 7 days ago, from each card's short record of real price changes (grading_gap.trail). Load more goes past the first 60. Members aim at a grader and grade (lib/grading.js GRADE_TARGETS), including CGC 10 Gem Mint or Pristine and BGS 9.5, 10 Pristine or Black Label; each comes from the labels inside the price service's cgc10 and bgs10 (lib/collection.js splitTen). Members can save up to 5 filters as tabs (user.collection_prefs.flipFilters). Each card opens its own page (/app/grade-and-flip/[id], components/FlipDetail.js) to change the grader, level, raw price and shipping and compare every grader, from the same saved row: no price lookups. Grading fees are typed in by hand: GRADING_PRICES_CHECKED in lib/grading.js sets the date members see and turns Admin -> Status amber after 45 days; a monthly scheduled task on Chris's PC compares them with the graders' sites and reports differences. Profits are after eBay's selling fee (EBAY_FEE in lib/grading.js, typed in by hand and in that same check; the Flip page lets a member change the rate for that page). The must-still-pay-at-a-lower-grade filter is off by default (a quick filter). The junk price check skips cards with 10+ recent top-grade sales. Reliability here counts all-time sales for every grader; card pages and collection values still use lib/catalog.js's own count.",
      free: "—", premium: "— (Ultra only)" },
    { area: "Collection", name: "Trade analyzer", link: "/app/collection/trade", grows: "use", vendors: ["ppt"],
      what: "Prices both sides of a trade and grades its fairness.", free: yes(free.tradeAnalyzer), premium: yes(premium.tradeAnalyzer) },
    { area: "Collection", name: "Export", link: "/app/collection", grows: "shared", vendors: [],
      what: "Download the collection as a CSV.", free: yes(free.collectionExport), premium: yes(premium.collectionExport) },
    { area: "Collection", name: "Select several cards", link: "/app/collection", grows: "use", vendors: [],
      what: "Press and hold any card on Collection or Wishlist (or tap ☑ Select) to pick several, then delete them, put them in a binder (or a new one), or move wishlist cards to the collection, all at once (components/CollectionView.js; batch actions removeItems, setItemsBinder, moveItemsToCollection in app/app/collection/actions.js, each line checked against the member and deleted one scoped row at a time). Phase 2: tournament pairings give matchups (meta_matchup: each archetype's wins/losses/ties against each other archetype, mirrors left out; up to 3 events a run, older ones backfilled); TCGdex GraphQL fills card rules (category, stage, regulation mark, Standard legality, ACE SPEC) up to 4 sets a run, weekly; TCGCSV fills TCGplayer market prices (cheapest printing) on meta_card daily. Deck pages show matchups and the cost to finish. Check a deck (/app/decks/check, server action, 60 checks an hour per member) reads a pasted PTCGL/Limitless list: Standard legality (60 cards, 4 copies, 1 ACE SPEC, a Basic, rotated cards), mulligan and opening odds, prize risk, the closest top decks and missing staples, what the member owns, the cost to finish and the list value. Database reads only. Phase 3: Decks you can build (/app/decks/build) ranks the top 30 decks by what's left to buy, picking for each the winning list (of its best 8) closest to the member's collection; deck pages take ?list=<meta_deck id>, point to a winning list closer to the member's collection (from $5 and 15% less, or 4 fewer cards) and suggest swaps from owned cards (flex Trainers/Energy under 60% of winning lists -> owned cards of the same kind in 15%+ of them). My decks (/app/decks/mine, saved_deck, up to 50 per member, deleted with the account): save from Check a deck or a deck page, re-checked on every visit (legal, owned, cost), edit, save as new, delete, copy as a Pokémon TCG Live list.",
      free: "✓", premium: "✓" },
    { area: "Collection", name: "Selected for Grading", link: "/app/collection?binder=grading", grows: "use", vendors: [],
      what: "Members mark owned cards (raw or slabbed, not sealed) for grading in select mode on Collection (press and hold, then ✓ For grading, several at once) or with the slab icon beside the wishlist, alert and signature icons on the card's page (components/GradingButton.js: marks every copy you own that can be graded). Every member's built-in Selected for Grading binder (Binders tab; its own page /app/collection/binders/grading, like every binder's /app/collection/binders/[id]) is exactly the cards marked: a flag on the line (collection_item.for_grading), not a binder row, so it can't drift and can't be renamed or removed (lib/collection.js GRADING_BINDER; setItemsGrading in app/app/collection/actions.js). Its page adds \"If they grade\" (components/GradingBinderValues.js, lib/grading.js BINDER_GRADES): value today against every card at a 9 and at each of the grader's 10s (CGC Gem Mint and Pristine, BGS 9.5, Pristine 10 and Black Label), PSA by default with a CGC/BGS/SGC/TAG picker, plus the grading cost at the cheapest level. From saved graded prices: no price lookups.",
      free: "✓", premium: "✓" },

    { area: "Collection", name: "Decks", link: "/app/decks", grows: "shared", vendors: ["limitless", "tcgdex", "tcgcsv", "vps"],
      what: "The Standard meta over the last 14 days and how much of each top deck the member owns. The price-alert cron runs lib/meta.js syncMeta: every 3 hours it lists finished Standard events with 32+ players (12+ hours old) from Limitless; each run reads up to 6 events' standings (every player's archetype and record, plus the 60-card list for winning or even records) and up to 4 TCGdex sets (card names, pictures and set names by official set code). Kept 45 days (meta_tournament, meta_deck, meta_card). Deck pages show the featured list (the best placing for the event's size), core cards (how many winning lists play each card, usual copies) and top-8 finishes; members' owned cards are matched by name for Trainers and Energy and by name, set and number for Pokémon (other versions listed separately). Phase 2: tournament pairings give matchups (meta_matchup: each archetype's wins/losses/ties against each other archetype, mirrors left out; up to 3 events a run, older ones backfilled); TCGdex GraphQL fills card rules (category, stage, regulation mark, Standard legality, ACE SPEC) up to 4 sets a run, weekly; TCGCSV fills TCGplayer market prices (cheapest printing) on meta_card daily. Deck pages show matchups and the cost to finish. Check a deck (/app/decks/check, server action, 60 checks an hour per member) reads a pasted PTCGL/Limitless list: Standard legality (60 cards, 4 copies, 1 ACE SPEC, a Basic, rotated cards), mulligan and opening odds, prize risk, the closest top decks and missing staples, what the member owns, the cost to finish and the list value. Database reads only.",
      free: yes(free.decks), premium: yes(premium.decks) },
    { area: "Collection", name: "Pulls", link: "/app/pulls", grows: "use", vendors: ["ppt", "tcgcsv", "vps"],
      what: "Members log each product they open (/app/pulls: what it was, kind such as UPC or ETB, an optional sealed product from the catalog, the date, notes) and the cards pulled, picked from the sealed product's set (pullSetCards: the set and its subsets, e.g. \"Celebrations: Classic Collection\", plus, for UPCs, collection boxes, ETBs, tins and blisters, only the era's promos that product's TCGplayer listing names (\"1 foil promo card featuring Umbreon ex\": lib/sealed-contents.js reads the description and the promo set from TCGCSV, lib/sealed-promos.js matches the names to cards; looked up the first time a member logs a product, new releases included, and kept for good once every promo the listing names is found, in app_setting sealed_promos:<id> (read again the next day while a named promo isn't listed yet, a week later when the listing names none), 3 TCGCSV requests a new product; when the listing can't be read, the promos members have logged from that product, lib/pulls.js promosLoggedFrom; \"Find it in <promo set>\" shows the whole promo set), from the saved set list, kept 3 days and shared; a set nobody has loaded yet is loaded under setLoad; filtered in the browser, most valuable first; \"Search every set\" or a typed-in opening uses the Add cards search, searchCatalog, same search limits) and saved with name, set, number, rarity, picture and Near Mint value (pull_session, pull_card; up to 500 openings and 200 cards each, deleted with the account). Adding a card reads a saved price first, then the saved set list, and looks it up live only if neither has it (pullAdd: 300 an hour per member); \"Also add to my collection\" adds raw Near Mint copies through the collection's addItem. The opening page refreshes values from saved prices only and writes them back. Share this opening (off by default) makes a public /pulls/<token> link (first name, the opening, every card and value; noindex) with a generated Open Graph picture of the best three cards for iMessage/Discord previews; off kills the link. The public page reads only the saved rows, no price lookups.",
      free: yes(free.pulls), premium: yes(premium.pulls) },

    { area: "Cards", name: "Card pages", link: "/app/collection", grows: "card", vendors: ["ppt", "ebay", "epn"],
      what: "Prices by condition, graded sales and value history for any card. New lookups: 400 a day per member, 2,000 a day site-wide, saved prices when under 1,000 credits are left.", free: "✓", premium: "✓" },
    { area: "Cards", name: "Report a sale", link: "/app/collection", grows: "use", vendors: ["ebay"],
      what: "A member pastes an eBay sale we're missing; we verify it with eBay. Graded sales count toward the graded value; raw sales (sale.kind = raw) with a readable condition blend with TCGplayer's last 30 days of sales for that condition (lib/catalog.js withRawSales). Bad TCGplayer readings are skipped (lib/catalog.js goodDays: under half the service's own unadjusted figure, under half the middle of the days a week either side, or in the last 3 days under half the cheapest listing), and a corrected headline price is logged.", free: yes(free.reportSales, "15 a day"), premium: yes(premium.reportSales, "15 a day") },
    { area: "Cards", name: "Request a card", link: "/app/collection", grows: "use", vendors: ["ppt"],
      what: "Add a card or sealed product we don't list yet. Pasting an eBay or TCGplayer link into the Add cards search starts this by itself, and a sold eBay listing's sale is saved with the card (lib/card-requests.js importListingSale). Cards added from eBay or another page (an m- number) are looked up once a day; when the price service has added exactly one matching card (name, number, language, set word, special version), every copy, price alert and reported sale moves to it and the member card is hidden (lib/member-links.js, price-alert cron). Several matches are logged and left alone; deal filters naming the old card aren't moved.", free: yes(free.cardRequests, "20 a day"), premium: yes(premium.cardRequests, "20 a day") },
    { area: "Cards", name: "Missing picture?", link: "/app/admin?tab=requests&kind=picture", grows: "use", vendors: ["tcgdex", "discord"],
      what: "Finds a picture on TCGdex, or DMs you to add one.", free: "30 a day", premium: "30 a day" },
    { area: "Cards", name: "Printing pictures (Reverse Holo)", link: "/app/admin?tab=requests&kind=picture", grows: "use", vendors: ["discord"],
      what: "A printing's own picture, such as a Reverse Holo with its set stamp (TCGplayer and TCGdex have one picture per card): card_image rows keyed \"<product ID>::<printing>\" (lib/card-images.js). Shown on search tiles when that printing is picked, as its own slide on the card page, and for copies of that printing in the collection. Admins add one on the card page (📷 Printing photos: a link, or a photo shrunk in the browser and kept in the row, served by /api/card-picture) or from Admin → Requests; members ask with \"No Reverse Holo photo?\" (DMs you).", free: "30 a day", premium: "30 a day" },

    { area: "Email and help", name: "Sign-in links", link: "/login", grows: "member", vendors: ["resend"],
      what: "Passwordless email sign-in. 10% of the daily email limit is always kept for these; 4 links an hour per address, 20 a day per IP.", free: "✓", premium: "✓" },
    { area: "Email and help", name: "Email recap", link: "/app/account#alerts", grows: "member", vendors: ["resend", "ppt"],
      what: "Collection value, biggest movers, deals and alerts.", free: cap1(free.emailRecap || "monthly"), premium: cap1(premium.emailRecap || "monthly") },
    { area: "Email and help", name: "Release emails", link: "/app/admin?tab=releases", grows: "member", vendors: ["resend"],
      what: "What's new, sent from Admin -> Release emails to members with product updates on.", free: "✓", premium: "✓" },
    { area: "Email and help", name: "Boogie Bot", link: "/app/admin?tab=helper", grows: "use", vendors: ["claude"],
      what: "The site helper that answers members' questions (visitors 8 a day per IP; 2,000 a day site-wide).", free: "25 a day", premium: "80 a day" },

    { area: "Running the site", name: "Premium and Ultra billing", link: "/app/admin", grows: "member", vendors: ["stripe"],
      what: `Subscriptions at $${premium.price} a month, Ultra at $${PLANS.ultra.price}${premium.trialDays ? `, ${premium.trialDays}-day free trial` : ""}. Moving between them is prorated.`, free: "—", premium: "✓" },
    { area: "Running the site", name: "Usage and warnings", link: "/app/admin?tab=usage", grows: "shared", vendors: ["discord", "vps"],
      what: "Admin -> Usage, and Discord DMs to you at 75% and 90% of any limit, for each new member and for Premium trials, upgrades, cancels and ends.", free: "—", premium: "—" },
    { area: "Running the site", name: "Website and database", link: "/app/admin", grows: "shared", vendors: ["hostinger", "vps"],
      what: "tcgboogie.com on Hostinger; the database, bot and backups on the VPS.", free: "—", premium: "—" },
  ];
}

/** Everything the Feature map page shows. */
export async function featureMap() {
  const { free, premium, sms } = await effectivePlans();
  const ready = channelsReady();
  const on = { claude: appraiserReady(), discord: ready.discord, sms, stripe: billingLive(), x: xReady(), sender: emailSender(), emailCap: emailCap() };
  const today = {};
  if (db) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      for (const r of await db.select().from(schema.usageDaily).where(eq(schema.usageDaily.day, day))) today[r.metric] = Number(r.value);
    } catch { /* Usage table missing: no numbers */ }
  } else {
    Object.assign(today, { ebay_calls: 3936, ppt_credits: 10994, claude_tokens: 1092492, emails: 27, vps_disk_gb: 4.7 }); // demo
  }
  const list = features(free, premium, sms);
  const vs = vendors(on).map((v) => {
    const used = v.metric ? today[v.metric] ?? null : null;
    return { ...v, used, cost: v.cost && used !== null ? used * CLAUDE_PER_TOKEN : null, features: list.filter((f) => f.vendors.includes(v.key)).length };
  });
  return { vendors: vs, features: list, areas: [...new Set(list.map((f) => f.area))] };
}
