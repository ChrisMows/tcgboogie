import Link from "next/link";
import AddCards from "@/components/AddCards";
import AddCardsPanel, { AddCardsLink } from "@/components/AddCardsPanel";
import BinderTab from "@/components/BinderTab";
import CollectionHero from "@/components/CollectionHero";
import CollectionView from "@/components/CollectionView";
import FeatureIntro from "@/components/FeatureIntro";
import { catalogLive } from "@/lib/catalog";
import { lockState } from "@/lib/collection-lock";
import { listShares } from "@/lib/collection-share";
import { GRADING_BINDER, chartSeries, marketChange, ownedCounts, unitValue } from "@/lib/collection";
import { loadCollection } from "@/lib/portfolio";
import { quotaStatus } from "@/lib/quota";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";
import { hideSetup } from "./actions";

export const metadata = { title: "Collection" };

export default async function CollectionPage({ searchParams }) {
  const user = await requireUser();
  const lock = await lockState(user.id).catch(() => ({ enabled: false, locked: false, until: null })); // the Lock button
  const sp = await searchParams;
  const tab = sp?.tab === "wishlist" ? "wishlist" : sp?.tab === "binders" ? "binders" : "owned";
  const adding = sp?.add === "1";
  const c = await loadCollection(user);
  const [watches, profiles, shares] = await Promise.all([store.listWatches(user.id), store.listProfiles(user.id), tab === "binders" ? listShares(user.id).catch(() => []) : []]);
  const { summary } = c;

  const list = tab === "wishlist" ? c.wishlist : c.owned;
  // Opened from a binder tile: the Collection tab starts filtered to that binder.
  const binderParam = String(sp?.binder || "");
  const startBinder = binderParam === "none" || binderParam === GRADING_BINDER.id || c.binders.some((b) => String(b.id) === binderParam) ? binderParam : "all";

  // How the cards you own moved in price (cards added since don't count as gains): since the last saved day, this
  // week, and for each chart range.
  const day = marketChange(c.owned, c.snapshots, 1);
  const week = marketChange(c.owned, c.snapshots, 7);
  const changes = Object.fromEntries([1, 7, 30, 90, 365, 0].map((d) => [d, marketChange(c.owned, c.snapshots, d || null)]));
  // Away for a while? Also how it moved since the last visit (when that was before yesterday).
  const lastVisit = await store.lastCollectionVisit(user.id).catch(() => null);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const sinceVisit = lastVisit && lastVisit < yesterday ? marketChange(c.owned, c.snapshots, null, new Date(), lastVisit) : null;

  // Collection is the member area's home page, so new members' setup steps and price alerts that hit show here.
  const steps = [
    ["Add a few cards to your collection", c.owned.length > 0, "/app/collection?add=1"],
    ["Set up a deal filter", profiles.some((p) => p.updatedAt > p.createdAt), "/app/deals"],
    ["Set a price alert", watches.length > 0, "/app/watches"],
  ];
  const hit = watches.filter((w) => w.status === "triggered").length;
  // What's new (bell and lightning on card pages): for members with cards, until they choose "Don't show again".
  // The demo uses their most valuable card that has a picture.
  const top = c.owned.filter((it) => it.image && it.productType === "card" && unitValue(it)).sort((a, b) => unitValue(b) - unitValue(a))[0];
  const intro = !c.prefs?.introAlerts1 && c.owned.length > 0
    ? top ? { id: top.productId, name: top.name.replace(/\s*\(.*\)$/, ""), short: top.name.replace(/\s*\(.*\)$/, "").split(" ")[0], set: top.setName || "", image: top.image, price: unitValue(top) }
      : { id: null, name: "Charizard ex", short: "a card", set: "Scarlet & Violet 151", image: null, price: 325 }
    : null;

  return (
    <>
      <h1 className="sr-only">Collection</h1>
      {intro && <FeatureIntro card={intro} />}
      <CollectionHero summary={summary} day={day} week={week} sinceVisit={sinceVisit} changes={changes} adding={adding} exportAllowed={!!user.plan.collectionExport} tradeAllowed={!!user.plan.tradeAnalyzer}
        chart={chartSeries(c.snapshots, null)} historyDays={user.plan.collectionHistoryDays} plan={user.plan} prefs={c.prefs}
        hasCards={c.owned.length > 0} lock={lock} />

      {hit > 0 && (
        <Link href="/app/watches" className="notice coll-alert-hit">
          🔔 <b>{hit} price {hit === 1 ? "alert" : "alerts"}</b> hit your price. See {hit === 1 ? "it" : "them"} →
        </Link>
      )}
      {/* Shown until every step is done, or the member hides it. */}
      {steps.some((s) => !s[1]) && !c.prefs?.hideSetup && (
        <div className="start-here">
          <b>Get set up</b>
          <ol>
            {steps.map(([label, done, href], i) => (
              <li key={label} className={done ? "done" : ""}>
                <span className="start-num">{done ? "✓" : i + 1}</span>
                {done ? <span>{label}</span> : href === "/app/collection?add=1" ? <AddCardsLink>{label} →</AddCardsLink> : <Link href={href}>{label} →</Link>}
              </li>
            ))}
          </ol>
          <form action={hideSetup} className="start-hide"><button className="link-btn small" title="Hide this checklist">Hide</button></form>
        </div>
      )}

      {/* Always prepared with the page; opens in the browser at once when Add cards is tapped (components/AddCardsPanel.js). */}
      <AddCardsPanel startOpen={adding}>
        <AddCards binders={c.binders} owned={ownedCounts(c.items)} isDemo={user.demo || !catalogLive()} autoFocus photoSearch={user.plan.photoSearch ? true : "locked"}
          photoQuota={user.plan.photoSearch ? await quotaStatus("photoSearch", user) : null} />
        {/* Other ways to add a lot at once: one short chip each (the hover title says a little more). */}
        <div className="add-more" data-tour="add-more">
          <span className="small muted">More ways to add</span>
          <Link href="/app/collection/sets" className="add-chip" title="Open a set and tap every card you own"><span aria-hidden="true">▦</span> Tap cards in a set</Link>
          <Link href="/app/collection/photo" className="add-chip" title="Photograph a binder page or a spread: we find every card"><span aria-hidden="true">🖼</span> Photo of many cards</Link>
          {user.plan.collectionImport && (
            <Link href="/app/collection/import" className="add-chip" title="Bring your collection from another app or a spreadsheet"><span aria-hidden="true">⤒</span> Import a file</Link>
          )}
        </div>
      </AddCardsPanel>

      {Number(sp?.appraised) > 0 && (
        <div className="notice good">
          📷 Added {Number(sp.appraised)} card{Number(sp.appraised) === 1 ? "" : "s"} from your photo. Raw cards are saved as Near Mint: tap Edit on one to change it.{" "}
          <Link href="/app/collection/photo">Appraise another photo</Link>
        </div>
      )}
      <div className="tabs-row" role="tablist">
        <Link scroll={false} href="/app/collection" role="tab" aria-selected={tab === "owned"} className={tab === "owned" ? "on" : ""}>Collection <span>{c.owned.length}</span></Link>
        <Link scroll={false} href="/app/collection?tab=wishlist" role="tab" aria-selected={tab === "wishlist"} className={tab === "wishlist" ? "on" : ""}>♡ Wishlist <span>{c.wishlist.length}</span></Link>
        <Link scroll={false} href="/app/collection?tab=binders" data-tour="tab-binders" role="tab" aria-selected={tab === "binders"} className={tab === "binders" ? "on" : ""}>▤ Binders <span>{c.binders.length + c.setBinders.length + 1}</span></Link>
      </div>
      {tab === "binders" ? <BinderTab binders={c.binders} setBinders={c.setBinders} items={c.owned} shares={shares.map(({ userId, ...x }) => x)} />
        : <CollectionView key={`${tab}-${startBinder}`} tab={tab} items={list} binders={c.binders} products={c.products} watched={watches.map((w) => w.productId)} isDemo={user.demo}
          initialBinder={tab === "owned" ? startBinder : "all"} />}

    </>
  );
}
