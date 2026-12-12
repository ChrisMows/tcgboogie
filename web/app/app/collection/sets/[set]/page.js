import { eraOf, setLabel } from "@/lib/sets";
import Link from "next/link";
import { notFound } from "next/navigation";
import SetGrid from "@/components/SetGrid";
import SetBinderButton from "@/components/SetBinderButton";
import CardRequest from "@/components/CardRequest";
import SetSealed from "@/components/SetSealed";
import SetFacts from "@/components/SetFacts";
import { setSealedPriced } from "@/lib/sealed-contents";
import { memberCardsInSet } from "@/lib/member-cards";
import { toppsSetByName, toppsSetCards } from "@/lib/topps";
import { tcgSetByName } from "@/lib/tcg-games";
import { getSetCards, getSetSealed, listSets } from "@/lib/catalog";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { money, nmPrice, ownedCounts, unitValue } from "@/lib/collection";
import { slim } from "@/lib/portfolio";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";

export async function generateMetadata({ params }) {
  return { title: setLabel(decodeURIComponent((await params).set)).name.slice(0, 80) };
}

export default async function SetPage({ params, searchParams }) {
  const user = await requireUser();
  const name = decodeURIComponent((await params).set).slice(0, 120);
  // Only real set names get looked up (a made-up name in the address must not reach the price service).
  const topps = toppsSetByName(name); // Topps sets come with the code (lib/topps.js), not from the price service
  const tcg = topps ? null : await tcgSetByName(name); // Star Wars: Unlimited, Lorcana (lib/tcgcsv.js), free to load
  const sets = topps || tcg ? [] : await listSets().catch(() => []);
  const set = topps ? { name, series: "Topps", releaseDate: `${topps.year}-06-01` } : tcg || sets.find((s) => s.name === name);
  if (!set) notFound();
  if (!tcg && !await allow("setLoad", user.id)) return <div className="notice warn">{SLOW_DOWN}</div>;
  const [serviceCards, items, watches, added, binders] = await Promise.all([
    topps ? toppsSetCards(name) : tcg ? tcg.game.setCards(name) : getSetCards(name).catch(() => null), store.listItems(user.id), store.listWatches(user.id),
    topps || tcg ? [] : memberCardsInSet(name), store.listBinders(user.id),
  ]);
  const setBinder = binders.find((b) => b.setName === name);
  // Cards members added to this set that the price service doesn't list (no prices) come after the service's cards.
  const cards = serviceCards && [...serviceCards, ...added.filter((m) => !serviceCards.some((c) => c.id === m.id))];
  const owned = ownedCounts(items);
  const wished = items.filter((it) => it.list === "wishlist").map((it) => it.productId);
  const inSet = new Set((cards || []).map((c) => c.id));
  const ownedValue = items.filter((it) => it.list === "owned" && inSet.has(it.productId))
    .reduce((s, it) => s + (unitValue(it) ?? 0) * it.quantity, 0);
  const missing = (cards || []).filter((c) => !owned[c.id]);
  const toComplete = missing.reduce((s, c) => s + (nmPrice(c) ?? 0), 0);
  const have = (cards || []).length - missing.length;
  // Sealed products: Star Wars and Lorcana from their own saved copy; Pokémon from TCGplayer's listings (free, every
  // product, lib/sealed-contents.js). Only if those don't answer, the price service's list, on request (it costs credits).
  const listed = topps || tcg ? null : await setSealedPriced(name);
  const showSealed = !topps && (Boolean(tcg) || Boolean(listed) || (await searchParams)?.sealed === "1");
  const sealed = !showSealed ? null : tcg ? await tcg.game.setCards(name, { sealed: true }) : listed || await getSetSealed(name).catch(() => null);
  const ownedSealed = new Set(items.filter((it) => it.list === "owned" && it.productType === "sealed").map((it) => it.productId));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="crumbs"><Link href="/app/collection">Collection</Link> / <Link href="/app/collection/sets">Sets</Link> / {setLabel(name).name}</div>
          <h1>{setLabel(name).name}</h1>
          <p>{topps ? `Topps Pokémon cards, ${topps.year} · not part of the Pokémon TCG` : tcg ? [tcg.code, tcg.series].filter(Boolean).join(" · ") : [setLabel(name).code, eraOf(set) + " era"].filter(Boolean).join(" · ") || "Tap a card to add it to your collection."}</p>
          {!topps && !tcg && <div className="set-binder-row"><SetBinderButton setName={name} binderId={setBinder?.id} />
            {!setBinder && <span className="small muted">Every card in the set, in order: yours in their pockets, empty pockets for the rest.</span>}</div>}
        </div>
      </div>

      {!topps && <SetFacts set={set} cards={cards} sealed={sealed} game={tcg ? "tcg" : "pokemon"} otherLabel={tcg ? "Special versions" : "Variants"} />}

      {cards === null ? (
        <div className="notice warn">This set didn&apos;t load from the price service. Please try again in a minute.</div>
      ) : (
        <>
          <div className="stats">
            <div className="stat">
              <b>{have} / {cards.length}</b>
              <span>cards owned · {cards.length ? Math.round((have / cards.length) * 100) : 0}% complete</span>
              <span className="bar" style={{ marginTop: 8 }}><i style={{ width: `${cards.length ? Math.max(2, (have / cards.length) * 100) : 0}%` }} /></span>
            </div>
            <div className="stat"><b>{money(ownedValue)}</b><span>what your cards from this set are worth</span></div>
            <div className="stat"><b>{money(toComplete)}</b><span>to finish the set in Near Mint ({missing.length} {missing.length === 1 ? "card" : "cards"})</span></div>
          </div>
          <SetGrid cards={cards.map(slim)} owned={owned} wished={wished} watched={watches.map((w) => w.productId)} isDemo={user.demo} />
          {topps && <p className="hint">Topps cards aren&apos;t Pokémon TCG cards, so values here are the typical eBay asking price for a raw
            Near Mint copy, checked every few days. Asking prices, not sold prices: check sold listings before you buy or sell.</p>}
          {tcg && <p className="hint">Near Mint prices from TCGplayer, updated once a day. {tcg.game.key === "lorcana"
            ? "Enchanted, Epic and Iconic cards are listed as their own cards; Cold Foil is a printing you pick when you add one."
            : "Hyperspace, Showcase and Prestige cards are listed as their own cards; Foil is a printing you pick when you add one."}</p>}
          {!user.demo && !topps && !tcg && <CardRequest query={setLabel(name).name} label="Missing a card from this set? Request it →" />}
          {!topps && <div className="panel" id="sealed" style={{ marginTop: 18 }}>
            <h2 style={{ marginTop: 0 }}>Sealed products</h2>
            {!showSealed ? (
              <Link href={`/app/collection/sets/${encodeURIComponent(name)}?sealed=1#sealed`} className="btn">Show sealed products from this set</Link>
            ) : sealed === null ? (
              <p className="muted" style={{ margin: 0 }}>Sealed products didn&apos;t load. Please try again in a minute.</p>
            ) : sealed.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>No sealed products listed for this set.</p>
            ) : (
              <SetSealed items={sealed} owned={ownedSealed} hrefFor={(id) => `/app/cards/${encodeURIComponent(id)}`} />
            )}
            <p className="hint" style={{ marginBottom: 0 }}>Open a product to add it to your collection, wishlist it, or set a price alert.</p>
            {showSealed && !user.demo && !tcg && <CardRequest query={`${setLabel(name).name} sealed`} kind="sealed" label="Missing a sealed product from this set? Request it →" />}
          </div>}
        </>
      )}
    </>
  );
}
