import RecentSales from "@/components/RecentSales";
import CopyButton from "@/components/CopyButton";
import ReportSale from "@/components/ReportSale";
import { rawSales } from "@/lib/report-sale";
import MissingPicture from "@/components/MissingPicture";
import PrintingPictures from "@/components/PrintingPictures";
import GradingButton from "@/components/GradingButton";
import SignatureButton from "@/components/SignatureButton";
import { setLabel } from "@/lib/sets";
import Link from "next/link";
import { notFound } from "next/navigation";
import CardActions, { CardAlertIcons } from "@/components/CardActions";
import Source from "@/components/Source";
import DealQuickCheck from "@/components/DealQuickCheck";
import CardThumb from "@/components/CardThumb";
import CardSlabs from "@/components/CardSlabs";
import ValueChart from "@/components/ValueChart";
import { creditsLow, getProduct } from "@/lib/catalog";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { COND_SHORT, GRADERS, canGrade, cardMoney, change, gradeLabel, gradeName, marketValue, money, nmPrice, pct, pokemonName } from "@/lib/collection";
import { slim } from "@/lib/portfolio";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";
import { targetPrice } from "@/lib/watches";
import { cardSearchQuery, dealSoldSearch, ebayLink, ebaySearch } from "@/lib/ebay-link";
import { getDeal } from "@/lib/deals";
import { saleLine } from "@/lib/deal-outcome";

export async function generateMetadata({ params, searchParams }) {
  // Title from the cache only: this runs before the sign-in check, so it must never spend price-service credits.
  const language = (await searchParams)?.lang === "japanese" ? "japanese" : "english";
  const p = await getProduct((await params).id, { cachedOnly: true, language }).catch(() => null);
  return { title: p ? p.name : "Card" };
}

/** A grade key ("psa10", "bgs9_5", "cgc10_pristine", "bgs10_black", "cgc10_mixed") in parts: { grader, grade: "10 Gem Mint", rank: 10 }. */
const gradeParts = (key) => {
  const m = key.match(/^([a-z]+)(\d+)(?:[_ ](\d|pristine|black|mixed))?$/i);
  if (!m) return { grader: key.toUpperCase(), grade: key, rank: 0 };
  const grader = GRADERS.find((g) => g.toLowerCase() === m[1].toLowerCase()) || m[1].toUpperCase();
  if (/mixed/i.test(m[3] || "")) return { grader, grade: `${m[2]} (either label)`, rank: Number(m[2]) };
  const label = /pristine/i.test(m[3] || "") ? ["Pristine", 0.25] : /black/i.test(m[3] || "") ? ["Black Label", 0.5] : null;
  return { grader, grade: gradeLabel(grader, label ? `${m[2]} ${label[0]}` : `${m[2]}${m[3] ? `.${m[3]}` : ""}`), rank: Number(m[2]) + (label ? label[1] : m[3] ? Number(m[3]) / 10 : 0) };
};
const GRADE_LABEL = (key) => { const g = gradeParts(key); return g.rank ? `${g.grader} ${g.grade}` : key; };
const MAIN_GRADERS = ["PSA", "CGC", "BGS"];
const GRADER_ORDER = ["PSA", "CGC", "BGS", "SGC", "TAG", "ACE"]; // then any others, A-Z
const graderRank = (g) => { const i = GRADER_ORDER.indexOf(g); return i < 0 ? GRADER_ORDER.length : i; };

const LANGUAGE = { japanese: "Japanese", korean: "Korean", chinese: "Chinese", other: "Other language" };

// Best to worst: Near Mint first, Damaged last.
const COND_ORDER = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
const condRank = (c) => (COND_ORDER.indexOf(c) + 1) || 99;

const saleNote = (g) => {
  const n = g.sales ? `${g.approx ? "About " : ""}${g.sales} sale${g.sales === 1 ? "" : "s"} in 90 days` : "";
  const last = g.lastSale ? `last ${new Date(`${g.lastSale}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: new Date(g.lastSale).getFullYear() === new Date().getFullYear() ? undefined : "numeric", day: new Date(g.lastSale).getFullYear() === new Date().getFullYear() ? "numeric" : undefined })}` : "";
  const range = g.low && g.high && g.low !== g.high ? `$${Math.round(g.low).toLocaleString()}–$${Math.round(g.high).toLocaleString()}` : "";
  return [n, range, last].filter(Boolean).join(" · ");
};

/** The eBay listing this page was opened from: price, time left, warnings, and the way to the listing. */
function DealBox({ deal: d, premium }) {
  // A live listing opens itself; an ended one opens eBay's sold listings for this card and grade, because eBay sends
  // an ended listing's own link to a general product page showing other listings.
  const link = d.ended ? dealSoldSearch(d, "card-page-deal-sold") : ebayLink(d.url, "card-page-deal");
  const grade = d.kind === "sealed" ? "Sealed" : d.kind === "raw" ? `Raw ${d.condition}` : gradeName(d.grader, d.gradeText || d.grade);
  const live = !d.ended;
  return (
    <div className={`deal-box ${live ? "live" : "ended"}`}>
      <div className="deal-box-head">
        <span className="badge accent">{live ? "⚡ Live deal" : "Deal ended"}</span>
        {d.photoCheck === "match" && <span className="badge good" title="We compared the listing photos with this card">✓ Photo checked</span>}
        <span className="small muted">{grade}{d.language === "japanese" ? " · Japanese" : ""}</span>
      </div>
      <div className="deal-box-price">
        <b>{money(live ? d.total : d.soldFor ?? d.lastBid)}</b>
        <span className="muted">{live ? "with shipping" : d.soldFor ? "sold for, with shipping" : d.sold === false ? "last bid · didn't sell" : "last bid we saw"}</span>
        <span className="deal-box-off">
          {Math.round(!live && d.soldFor && d.marketValue ? (1 - d.soldFor / d.marketValue) * 100 : d.discountPct)}% below {money(d.marketValue)}
        </span>
      </div>
      <div className="small muted">
        {live ? `About ${d.minutesLeft} min left` : saleLine(d) || `Ended ${new Date(d.endsAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
        {d.comps ? ` · value from ${d.comps} recent sales` : ""}
      </div>
      {d.flags?.length > 0 && <ul className="deal-box-flags">{d.flags.map((f) => <li key={f}>⚠ {f}</li>)}</ul>}
      <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <a className="btn primary" style={{ flex: "none" }} href={link.href} target="_blank" rel={`noopener noreferrer${link.affiliate ? " sponsored" : ""}`}>
          {live ? "Open listing on eBay ↗" : "See this sale on eBay ↗"}
        </a>
        {!premium && live && <span className="small muted" style={{ flex: "1 1 200px" }}>Premium members get deals like this the moment we find them.</span>}
      </div>
    </div>
  );
}

export default async function CardPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  let language = sp?.lang === "japanese" ? "japanese" : "english";
  // Signed out (e.g. tapped a deal alert): sign in, then come straight back to this deal.
  const back = `/app/cards/${encodeURIComponent(id)}${sp?.deal ? `?deal=${encodeURIComponent(sp.deal)}${language === "japanese" ? "&lang=japanese" : ""}${sp?.from === "alert" ? "&from=alert" : ""}` : ""}`;
  const user = await requireUser(back);
  let product = await getProduct(id, { cachedOnly: true, language }).catch(() => null);
  let savedOnly = false; // showing the last saved prices instead of buying a fresh lookup (a limit was reached)
  // A card page is one lookup at most (never a burst), so a stale saved price is refreshed here; members' own cards are
  // usually fresh already (the deal bot refreshes them in the background, dealfinder/refresh.py).
  if (product === undefined) {
    if (!await allow("cardPage", user.id)) return <div className="notice warn">{SLOW_DOWN}</div>;
    // A member's daily allowance, the website's own daily budget and today's credits left, so no one (or many
    // accounts together) can spend the price credits deal-finding needs.
    if (await allow("cardPageDay", user.id) && await allow("siteLookups", "site") && !await creditsLow()) {
      try { product = await getProduct(id, { language }); } catch { product = null; }
    } else {
      savedOnly = true;
      product = await getProduct(id, { cachedOnly: true, anyAge: true, language }).catch(() => null);
      if (product === undefined) return <div className="notice warn">We can&apos;t look up new card prices right now. Please try this card again tomorrow.</div>;
    }
  }
  // Our TCGCSV catalog (lib/pokemon-catalog.js) has the card for free, but its graded values come from the price service:
  // a card whose saved graded answer is missing or over a week old gets a fresh one here, under the same limits.
  if (product?.gradedStale && product.type === "card" && await allow("cardPage", user.id)
    && await allow("cardPageDay", user.id) && await allow("siteLookups", "site") && !await creditsLow()) {
    product = await getProduct(id, { language, graded: true }).catch(() => product);
  }
  if (product === null) notFound();
  const p = slim(product);
  // "Charizard ex 199/165 · Scarlet & Violet 151" (the number isn't repeated when the name already has it).
  const copyText = [p.number && !p.name.includes(p.number) ? `${p.name} ${p.number}` : p.name, p.setName && setLabel(p.setName).name]
    .filter(Boolean).join(" · ");
  if (p.language === "japanese") language = "japanese"; // found in the Japanese catalog without ?lang=
  // Opened from a deal: show that listing on top (only if it's this card).
  const dealId = (await searchParams)?.deal;
  const found = dealId ? await getDeal(dealId).catch(() => null) : null;
  const deal = found && String(found.productId) === String(p.id) ? found : null;
  const [items, binders, watches, profiles, showcase] = await Promise.all([store.listItems(user.id), store.listBinders(user.id), store.listWatches(user.id), store.listProfiles(user.id), store.getShowcase(user.id)]);
  // A deal filter that already picks this card: the lightning then links to it instead of opening the quick setup.
  const dealFilter = profiles.some((pr) => (pr.filters?.cards || []).some((c) => String(c.productId) === String(p.id)));
  // Value your copies from today's prices (the saved value can lag behind).
  const mine = items.filter((it) => it.productId === p.id).map((it) => ({
    ...it, unitValue: marketValue(p, it) ?? it.unitValue, createdAt: String(it.createdAt), valueUpdatedAt: null,
  }));
  const watch = watches.find((w) => w.productId === p.id);
  const now = p.type === "sealed" ? p.prices?.market : nmPrice(p);
  const printings = p.type === "card" ? Object.entries(p.prices || {}) : [];
  // Graded: PSA, then CGC, BGS, SGC, TAG, ACE; highest grade first ("CGC 10 Pristine" just above "CGC 10"). Thin/stale
  // data goes in its own, clearly marked group.
  const gradeSort = ([a], [b]) => {
    const [pa, pb] = [gradeParts(a), gradeParts(b)];
    return graderRank(pa.grader) - graderRank(pb.grader) || pa.grader.localeCompare(pb.grader) || pb.rank - pa.rank;
  };
  const allGraded = Object.entries(p.graded || {}).sort(gradeSort);
  const graded = allGraded.filter(([, g]) => g.reliable !== false);
  const thinGraded = allGraded.filter(([, g]) => g.reliable === false);
  // One row per grading company, for the Graded section (already in order).
  const gradedRows = [];
  for (const entry of graded) {
    const { grader } = gradeParts(entry[0]);
    if (gradedRows.at(-1)?.grader === grader) gradedRows.at(-1).cells.push(entry);
    else gradedRows.push({ grader, cells: [entry] });
  }
  const isSealed = p.type === "sealed";
  const filterHref = `/app/deals?${new URLSearchParams({ pokemon: pokemonName(p.name), ...(p.setName ? { set: p.setName } : {}) })}`;
  // Special prints (Prize Pack, prerelease stamps...) add their words, so eBay doesn't show the regular card instead.
  // Star Wars: Unlimited cards: the game's name and set code too, so eBay doesn't show toys and other Star Wars cards.
  // Lorcana cards: "Lorcana", the name and the set's number ("Lorcana Elsa Snow Queen Epic 210/204").
  const ebayQuery = p.topps ? p.topps.query
    : p.swu ? `Star Wars Unlimited ${p.name.replace(/\s*\(([^)]*)\)\s*$/, " $1")} ${p.swu.code || ""} ${p.number || ""}`.replace(/\s+/g, " ").trim()
      : p.lorcana ? `Lorcana ${p.name.replace(/\s+-\s+/, " ").replace(/\s*\(([^)]*)\)\s*$/, " $1")} ${p.number || ""}`.replace(/\s+/g, " ").trim()
      : cardSearchQuery({ name: p.name, number: p.number, setName: p.setName, language });
  const ebay = ebaySearch(ebayQuery, { sealed: isSealed, source: "card-page" });
  // Recent sales: when the copies you own are all slabs, eBay's sold search looks for your slab's grade (your most
  // valuable one), not the raw card.
  const ownedSlab = isSealed || mine.some((it) => it.list === "owned" && it.kind === "raw") ? null
    : mine.filter((it) => it.list === "owned" && it.kind === "graded").sort((a, b) => (b.unitValue ?? 0) - (a.unitValue ?? 0))[0];
  const slabLabel = ownedSlab ? gradeName(ownedSlab.grader, ownedSlab.grade) : null;
  const ebaySold = ebaySearch(slabLabel ? `${ebayQuery} ${slabLabel}` : ebayQuery, { sold: true, sealed: isSealed, source: slabLabel ? "card-page-sold-graded" : "card-page-sold" });
  // Sold searches per grade ("… PSA 10"), for the graded cells.
  const gradeSold = (key) => ebaySearch(`${ebayQuery} ${GRADE_LABEL(key)}`, { sold: true, source: "card-page-sold-graded" });
  // Arrived from a deal alert and the auction is still open: the quick-check pop-up (listing + recent sales).
  const quick = deal && !deal.ended && sp?.from === "alert" ? {
    listing: ebayLink(deal.url, "deal-quick-listing"),
    sold: ebaySearch(`${ebayQuery}${deal.kind === "graded" ? ` ${deal.grader} ${deal.gradeText || deal.grade}` : ""}`, { sold: true, source: "deal-quick-sold" }),
  } : null;

  // Raw condition prices link to that condition's live listings on TCGplayer (Topps cards: the eBay listings).
  const tcgListings = (printing, cond) => {
    if (p.topps) return ebay.href;
    const u = new URL(p.tcgplayerUrl);
    u.searchParams.set("Language", "English");
    if (printing) u.searchParams.set("Printing", printing);
    u.searchParams.set("Condition", cond);
    return u.toString();
  };
  const owned = mine.filter((it) => it.list === "owned").reduce((n, it) => n + it.quantity, 0);
  const wished = mine.some((it) => it.list === "wishlist");
  // Signature card (Profile): the copy already picked, else the most valuable copy you own.
  const ownedCopies = mine.filter((it) => it.list === "owned").sort((a, b) => (b.unitValue ?? -1) - (a.unitValue ?? -1));
  const ownedIds = new Set(items.filter((it) => it.list === "owned").map((it) => it.id));
  const signatureIds = showcase.items.filter((id) => ownedIds.has(id));
  // Selected for grading (the icon beside the star): every copy you own that can be graded.
  const gradable = ownedCopies.filter(canGrade);
  const sigCopy = ownedCopies.find((it) => signatureIds.includes(it.id)) || ownedCopies[0] || null;
  // Live listings, under the price chart: TCGplayer's page and eBay's live listings, each its site's logo.
  const showTcg = Boolean(p.tcgplayerUrl && !p.topps && !p.memberAdded);
  // Sell on eBay (Premium, English cards you own): with the other eBay buttons on the prices panel, for your first copy.
  const sellItem = user.plan.sellOnEbay && p.type === "card" && language !== "japanese" && !p.tcg ? mine.find((it) => it.list === "owned" && it.kind !== "sealed") : null;

  // Sell on eBay and eBay's sold listings, under the sales (live listings sit under the price chart).
  const ebayLinks = (
    <div className="ebay-links">
      {sellItem && (
        <Link href={`/app/collection/sell/${sellItem.id}`} className="btn ebay-btn sell" data-tour="sell-open" title="List your copy on eBay with the details filled in">
          <Source name="ebay" className="src-sm" /> Sell on eBay
        </Link>
      )}
      {ebaySold && <a href={ebaySold.href} target="_blank" rel={`noopener noreferrer${ebaySold.affiliate ? " sponsored" : ""}`} className="btn ebay-btn sold"
        title={slabLabel ? `eBay sold listings for this card in ${slabLabel}, most recent first` : "eBay sold and completed listings for this card, most recent first"}>
        <Source name="ebay" className="src-sm" /> {slabLabel ? `Recent ${slabLabel} sales` : "Recent sales"} ↗
      </a>}
    </div>
  );

  const commission = ebay?.affiliate || ebaySold?.affiliate ? " eBay links may earn us a commission." : "";

  // The top of the page: the name without the " - 151/128" our price data adds (the number sits in the line under it),
  // and any "(Alternate Art Secret)" moved to that line too.
  const shownName = p.number ? p.name.split(` - ${p.number}`).join("") : p.name;
  const [, titleName, titleVariant] = shownName.match(/^(.*?)\s*\(([^()]*)\)\s*$/) || [null, shownName, null];
  const details = [p.rarity && p.rarity !== "None" ? p.rarity : null, isSealed ? "Sealed product" : null, LANGUAGE[p.language || language],
    ...(p.swu ? ["Star Wars: Unlimited", p.swu.aspect, p.swu.cardType] : []),
    ...(p.lorcana ? ["Disney Lorcana", p.lorcana.ink, p.lorcana.cardType, p.lorcana.cost ? `${p.lorcana.cost} ink` : null, p.lorcana.lore ? `${p.lorcana.lore} lore` : null] : [])].filter(Boolean);

  // Graded: PSA, CGC and BGS always show; the smaller grading companies stay folded behind a plus.
  const mainGradeRows = gradedRows.filter((r) => MAIN_GRADERS.includes(r.grader));
  const moreGradeRows = gradedRows.filter((r) => !MAIN_GRADERS.includes(r.grader));
  const gradeRow = ({ grader, cells }) => (
    <div key={grader} className="grade-row">
      <span className="grade-row-name">{grader}</span>
      <div className="cond-grid">
        {cells.map(([key, g]) => (
          <a key={key} className={`cond-cell cond-link ${g.few ? "few" : ""}`} href={gradeSold(key).href} target="_blank"
            rel={`noopener noreferrer${gradeSold(key).affiliate ? " sponsored" : ""}`} title={`${saleNote(g)}. See ${GRADE_LABEL(key)} sold listings on eBay`}
            aria-label={`${GRADE_LABEL(key)}: ${cardMoney(g.price)}`}>
            <span className="small muted">{gradeParts(key).rank ? gradeParts(key).grade : GRADE_LABEL(key)}</span><b>{cardMoney(g.price)}</b>
            <span className={g.few ? "few-tag" : "grade-sales"}>{g.few ? "Few sales" : g.sales ? `${g.approx ? "~" : ""}${g.sales} sale${g.sales === 1 ? "" : "s"}` : ""}</span>
          </a>
        ))}
      </div>
    </div>
  );

  // Recent sales. CGC and BGS 10s: the service's daily sales don't say which slab label sold, so they aren't listed (they
  // still count for "new high" checks, lib/market.js). Each label shows its own totals, plus any sales we verified ourselves.
  const saleRows = (p.recentSales || []).filter((s) => !/_mixed$/.test(s.grade)).map((s) => ({
    key: `${s.grade}-${s.date}-${s.price}`, date: s.date, grade: GRADE_LABEL(s.grade), price: s.price, count: s.count,
    href: s.source === "ebay" && s.url ? ebayLink(s.url, "card-page-sale").href : null,
  }));
  // Raw sales we verified list too. Those with a readable condition also count toward that condition's raw value.
  if (p.type === "card") {
    for (const s of await rawSales(p.id, p.language || "english")) {
      saleRows.push({ key: `raw-${s.itemId}`, date: s.soldAt.toISOString().slice(0, 10), grade: s.condition ? `Raw · ${s.condition}` : "Raw", price: s.price, count: 1,
        href: s.url ? ebayLink(s.url, "card-page-sale").href : null });
    }
    saleRows.sort((a, b) => b.date.localeCompare(a.date));
  }
  const saleLabels = allGraded.filter(([, g]) => g.labelled && g.allSales > 0)
    .map(([key, g]) => ({ grade: GRADE_LABEL(key), count: g.allSales, median: g.median, low: g.low, high: g.high, last: g.lastSale }));

  return (
    <>
      <div className="crumbs">
        <Link href="/app/collection">Collection</Link> /{" "}
        {p.setName && language !== "japanese" && p.language !== "japanese" ? <><Link href={`/app/collection/sets/${encodeURIComponent(p.setName)}`}>{setLabel(p.setName).name}</Link> / </> : null}
        {p.name.replace(/\s*\(.*\)$/, "")}
      </div>

      {savedOnly && <div className="notice">Showing the last prices we saved for this card. Fresh prices will be back shortly.</div>}
      <div className="card-head">
        <div className="card-head-text">
          <h1>{titleName} <CopyButton text={copyText} label="Copy card name, number and set" /></h1>
          <div className="card-sub">
            {titleVariant && <span>{titleVariant}</span>}
            {p.setName && <span className="card-sub-set">{language === "japanese" || p.language === "japanese" ? p.setName : <Link href={`/app/collection/sets/${encodeURIComponent(p.setName)}`}>{setLabel(p.setName).name}</Link>}</span>}
            {p.number && <span>#{p.number}</span>}
            {details.map((d) => <span key={d} className="muted">{d}</span>)}
          </div>
        </div>
        <CardAlertIcons watch={watch ? { mode: watch.mode, target: targetPrice(watch), status: watch.status } : null} deals={p.type === "card" && !p.tcg} dealFilter={dealFilter} wished={wished}>
          {sigCopy && <SignatureButton icon itemId={sigCopy.id} on={signatureIds.includes(sigCopy.id)} full={signatureIds.length >= store.SIGNATURE_MAX} />}
          {gradable.length > 0 && <GradingButton ids={gradable.map((it) => it.id)} on={gradable.some((it) => it.forGrading)} />}
        </CardAlertIcons>
      </div>

      <div className="card-hero">
        <div className="card-hero-left">
          {/* Cards: swipe the picture through slabs, your own first (components/CardSlabs.js); tap the raw card to hold it in
              3D. Sealed product: just its picture. */}
          <div className="card-hero-art">{p.type === "card" ? <CardSlabs product={p} mine={ownedCopies} /> : <CardThumb item={p} width={260} />}</div>
          <div className="card-report-row">
            <MissingPicture productId={p.id} language={p.language || language} />
            {p.type === "card" && !p.tcg && (
              <PrintingPictures productId={p.id} language={p.language || language} printings={Object.keys(p.prices || {})}
                pictures={p.printingImages || {}} isAdmin={Boolean(user?.isAdmin)} />
            )}
            {!isSealed && !p.tcg && (
              <span className="price-wrong">
                <a href="#report-sale" className="btn price-wrong-btn" title="Seen it sell for more or less? Show us the sale.">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h13l-3 4.5L18 13H5" /></svg>
                  Wrong price?
                </a>
              </span>
            )}
          </div>
        </div>
        <div className="card-hero-info">
          {p.topps && !now ? (
            <div className="notice no-price">
              <b>No eBay price yet</b> for this Topps card. We check eBay&apos;s current listings every few days{p.topps.checkedAt ? " and didn't find enough of this card last time" : ""}, so you
              can add it to your collection with your own value in the meantime.
            </div>
          ) : p.topps ? (
            <div className="chart-lead">
              <div className="hero-price">
                <span className="small muted">Typical eBay asking price · raw Near Mint</span>
                <b>{cardMoney(now)}</b>
                <span className="small muted">From {p.topps.listings} current listings{p.topps.low && p.topps.high ? ` (${cardMoney(p.topps.low)} to ${cardMoney(p.topps.high)})` : ""}</span>
              </div>
            </div>
          ) : p.memberAdded ? (
            <div className="notice no-price">
              <b>No pricing data available</b> for this card yet. A member added it and our price service doesn&apos;t cover it,
              so you can still add it to your collection with your own value, set price alerts and report sales you see.
            </div>
          ) : (
            <div className="hero-chart">
              <ValueChart points={(p.history || []).map((h) => ({ day: h.date, value: h.price }))} historyDays={null} current={now}
                label={isSealed ? "Market price" : "Raw · Near Mint"} height={190} shared detailed />
            </div>
          )}
          {/* TCGplayer's own page for this card or product (kept apart from the eBay buttons lower down). */}
          {(showTcg || ebay) && (
            <section className="live-panel" aria-label="Live listings">
              <h2 className="live-panel-head"><span className="live-dot" aria-hidden="true" />Live listings</h2>
              <div className="live-panel-links">
                {showTcg && (
                  <a href={p.tcgplayerUrl} target="_blank" rel="noopener noreferrer sponsored" className="market-logo" title="This card's listings on TCGplayer (opens a new tab)">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/brand/tcgplayer-dark.png" alt="TCGplayer" width={121} height={64} />
                    <svg className="market-ext" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
                  </a>
                )}
                {ebay && (
                  <a href={ebay.href} target="_blank" rel={`noopener noreferrer${ebay.affiliate ? " sponsored" : ""}`} className="market-logo" title="Live eBay listings and auctions for this card (opens a new tab)">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/brand/ebay.svg" alt="eBay" width={100} height={40} className="market-ebay" />
                    <svg className="market-ext" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
                  </a>
                )}
              </div>
            </section>
          )}
        </div>
        <div className="card-hero-side">
          {deal && <DealBox deal={deal} premium={Boolean(user.plan.liveFeed)} />}
          {quick && <DealQuickCheck deal={deal} listingHref={quick.listing.href} soldHref={quick.sold.href} affiliate={quick.listing.affiliate || quick.sold.affiliate} />}
          <CardActions product={p} mine={mine} binders={binders.filter((b) => !b.setName)} watch={watch ? { id: watch.id, mode: watch.mode, target: targetPrice(watch), status: watch.status } : null}
            plan={user.plan} price={now} dealFilter={dealFilter} filterHref={filterHref} />
        </div>
      </div>

      <div className="panel card-prices">
        <div className="prices-head">
          <h2>Prices and Sales</h2>
          {ebayLinks}
        </div>
        {isSealed ? (
          <div className="price-col">
            <p className="muted" style={{ margin: 0 }}>Sealed product. Prices from TCGplayer, updated daily.</p>
          </div>
        ) : (
          <>
            <div className="price-col price-main">
              <h3>Raw</h3>
              {printings.length === 0 && <p className="small muted" style={{ margin: 0 }}>No pricing data available for this card.</p>}
              {printings.map(([printing, byCond]) => (
                <div key={printing} className="price-group">
                  {printings.length > 1 && <div className="small muted">{printing}</div>}
                  <div className="cond-grid">
                    {Object.entries(byCond).sort(([a], [b]) => condRank(a) - condRank(b)).map(([cond, v]) => (
                      <a key={cond} className="cond-cell cond-link" href={tcgListings(printing, cond)} target="_blank" rel="noopener noreferrer"
                        title={`${v.ebaySales ? `TCGplayer's sales from the last 30 days plus ${v.ebaySales} eBay sale${v.ebaySales === 1 ? "" : "s"} we verified. ` : v.corrected ? `TCGplayer's latest reading ($${v.tcgplayer}) was far below any copy listed, so this is its last good price. ` : v.estimated ? "Estimated from the Near Mint price: played copies of cards at this price typically sell for about this much. " : ""}See ${cond} listings on ${p.topps ? "eBay" : "TCGplayer"}`}>
                        <span className="small muted">{COND_SHORT[cond] || cond}{v.ebaySales ? " · with eBay" : v.estimated ? " · est." : ""}</span><b>{cardMoney(v.market)}</b>
                      </a>
                    ))}
                  </div>
                </div>
              ))}
              {!p.tcg && <h3 className="price-sub">Graded</h3>}
              {p.tcg ? null : graded.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Not enough recent graded sales to price this card.</p> : (
                <div className="grade-rows">
                  {mainGradeRows.map(gradeRow)}
                  {moreGradeRows.length > 0 && (
                    <details className="more-grades" open={mainGradeRows.length === 0}>
                      <summary><span className="more-grades-icon" aria-hidden="true" />{moreGradeRows.map((r) => r.grader).join(", ")}</summary>
                      <div className="grade-rows">{moreGradeRows.map(gradeRow)}</div>
                    </details>
                  )}
                </div>
              )}
              {thinGraded.length > 0 && (
                <details className="thin-grades">
                  <summary>No recent sales: {thinGraded.map(([k]) => GRADE_LABEL(k)).join(", ")}</summary>
                  <p className="small muted" style={{ margin: "6px 0 8px" }}>These grades haven&apos;t sold in 90 days, so their old figures are shown for reference only and aren&apos;t used for your collection value.</p>
                  <div className="cond-grid">
                    {thinGraded.map(([key, g]) => (
                      <div key={key} className="cond-cell thin" title={saleNote(g)}>
                        <span className="small muted">{GRADE_LABEL(key)}</span><b>{cardMoney(g.price)}</b>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
            <div className="price-col">
              <h3>Recent sales</h3>
              {saleRows.length > 0 || saleLabels.length > 0 ? (
                <RecentSales label={null} labels={saleLabels} sales={saleRows} />
              ) : <p className="small muted" style={{ margin: 0 }}>No individual sales to list yet.</p>}
              {user.plan.reportSales && !p.tcg && <ReportSale productId={p.id} language={language} />}
            </div>
          </>
        )}
        <div className="price-foot">
          {p.topps ? (
            <p className="hint">
              A Topps Pokémon card ({p.topps.year}), not a Pokémon TCG card. Its value is the typical asking price of current eBay Buy It Now
              listings for a raw copy{p.topps.checkedAt ? `, checked ${new Date(p.topps.checkedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}.
              Asking prices, not sold prices: check sold listings before you buy or sell. Graded copies keep the value you enter.{commission}
            </p>
          ) : p.swu ? (
            <p className="hint">
              A Star Wars: Unlimited card. Near Mint prices are TCGplayer&apos;s market prices, updated once a day; other conditions and graded copies
              keep the value you enter. Hyperspace, Showcase and Prestige versions are their own cards.{" "}
              <a href={p.tcgplayerUrl} target="_blank" rel="noopener noreferrer sponsored">View on TCGplayer ↗</a>{commission}
            </p>
          ) : p.lorcana ? (
            <p className="hint">
              A Disney Lorcana card. Near Mint prices are TCGplayer&apos;s market prices, updated once a day; other conditions and graded copies
              keep the value you enter. Enchanted, Epic and Iconic versions are their own cards.{" "}
              <a href={p.tcgplayerUrl} target="_blank" rel="noopener noreferrer sponsored">View on TCGplayer ↗</a>{commission}
            </p>
          ) : p.memberAdded ? (
            <p className="hint">
              Added by a member from <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">this page ↗</a>. Graded values appear once sales are reported.{commission}
            </p>
          ) : <p className="hint">
            {p.source === "tcgcsv" ? "Near Mint prices are TCGplayer’s market prices, updated once a day; other raw conditions marked “est.” are estimated from Near Mint." : "Raw prices are TCGplayer’s sales from the last 30 days, plus eBay sales we verify ourselves in the same condition."} Graded values come from the last 90 days of sales (eBay and Fanatics Collect, plus eBay sales we verify ourselves), newer sales counting more: the middle sale with 8 or more, the average with fewer, leaving out sales far from the rest. CGC and BGS 10s are valued per slab label, from that label&apos;s own sales.{" "}
            <a href={p.tcgplayerUrl} target="_blank" rel="noopener noreferrer sponsored">View on TCGplayer ↗</a>{commission}
          </p>}
        </div>
      </div>
    </>
  );
}
