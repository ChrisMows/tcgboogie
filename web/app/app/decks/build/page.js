/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { cardInfo, closestToBuild, infoKey, listPrices, metaArchetypes, metaStatus, ownedCards, winningLists, LIST_PARTS } from "@/lib/meta";
import { requireUser } from "@/lib/session";
import { DecksCredit, DecksOff, pctText } from "../parts";

export const metadata = { title: "Decks you can build | Decks" };

const TOP = 30; // decks compared
const PER = 8; // winning lists per deck: the one closest to the member's collection is shown
const usd = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Decks you can build: the top decks ranked by what's left to buy from the member's collection. For each, of its best
 * recent winning lists, the one they're closest to building (least money left, then fewest cards).
 */
export default async function BuildPage() {
  const user = await requireUser("/app/decks/build");
  if (!user.plan.decks) return <DecksOff />;
  const [archetypes, owned, status] = await Promise.all([metaArchetypes(), ownedCards(user.id), metaStatus()]);
  const top = archetypes.filter((a) => a.archetype !== "other").slice(0, TOP);
  const lists = await winningLists(top.map((a) => a.archetype), PER);
  const cards = [...lists.values()].flat().flatMap((l) => LIST_PARTS.flatMap(([p]) => (l.decklist?.[p] || []).map((c) => ({ ...c, part: p }))));
  const [info, prices] = await Promise.all([cardInfo(cards), listPrices(cards)]);
  const rows = top.map((a, i) => ({ a, rank: i + 1, best: lists.get(a.archetype)?.length ? closestToBuild(lists.get(a.archetype), owned, info, prices) : null }))
    .filter((r) => r.best)
    .sort((x, y) => x.best.cost.total - y.best.cost.total || (x.best.match.total - x.best.match.have) - (y.best.match.total - y.best.match.have));
  const ready = rows.filter((r) => r.best.match.have === r.best.match.total).length;

  return (
    <>
      <p className="crumbs"><Link href="/app/decks">Decks</Link> / Decks you can build</p>
      <div className="page-head">
        <div>
          <h1>Decks you can build</h1>
          <p>The {top.length} most played decks, cheapest to finish first. For each one we pick the winning list that&apos;s closest to your collection.</p>
        </div>
        <Link href="/app/decks/mine" className="btn">My decks</Link>
      </div>
      {!owned.length && <p className="notice warn">Your collection is empty, so every deck starts from zero. <Link href="/app/collection">Add your cards</Link> to see what you can build.</p>}
      {ready > 0 && <p className="notice good">You can build {ready === 1 ? "1 deck" : `${ready} decks`} right now with cards you already own.</p>}
      <ol className="build-list">
        {rows.map(({ a, rank, best }) => {
          const mon = best.list.decklist?.pokemon?.[0];
          const pic = mon && info.get(infoKey(mon))?.image;
          const left = best.match.total - best.match.have;
          return (
            <li key={a.archetype}>
              <Link href={`/app/decks/${encodeURIComponent(a.archetype)}?list=${best.list.id}`} className="panel build-row">
                <span className="deck-art small">{pic ? <img src={`${pic}/low.webp`} alt="" loading="lazy" /> : <span className="deck-noart">{a.name.slice(0, 1)}</span>}</span>
                <span className="build-body">
                  <b>{a.name}</b>
                  <span className="muted">#{rank} most played · {pctText(a.share)} of decks · {pctText(a.winRate)} wins</span>
                  <span className={`deck-own${left === 0 ? " full" : ""}`}>
                    You own {best.match.have} of {best.match.total}
                    <span className="deck-own-bar"><span style={{ width: `${(best.match.have / best.match.total) * 100}%` }} /></span>
                  </span>
                </span>
                <span className="build-cost">
                  {left === 0 ? <b className="build-ready">Ready to play</b> : <><b>{usd(best.cost.total)}</b><span className="muted">{left} card{left === 1 ? "" : "s"} to go{best.cost.unpriced ? ` (${best.cost.unpriced} unpriced)` : ""}</span></>}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="muted deck-note">Prices are TCGplayer market prices for the cheapest printing. Trainers and Energy count any copy with the same name; Pokémon count the same card.</p>
      <DecksCredit status={status} />
    </>
  );
}
