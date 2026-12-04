import Link from "next/link";
import { checkLegal, costToFinish, factKey } from "@/lib/deck-check";
import { cardInfo, legalNames, listPrices, matchList, metaArchetypes, ownedCards, LIST_PARTS } from "@/lib/meta";
import { MAX_SAVED, listDecks } from "@/lib/saved-decks";
import { requireUser } from "@/lib/session";
import { DecksOff } from "../parts";

export const metadata = { title: "My decks | Decks" };

const usd = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** My decks: the member's saved lists, each re-checked today (legal in Standard, how much they own, cost to finish). */
export default async function MyDecksPage({ searchParams }) {
  const sp = await searchParams;
  const user = await requireUser("/app/decks/mine");
  if (!user.plan.decks) return <DecksOff />;
  const decks = await listDecks(user.id);
  const all = decks.flatMap((d) => LIST_PARTS.flatMap(([p]) => (d.decklist?.[p] || []).map((c) => ({ ...c, part: p }))));
  const [info, prices, owned, archetypes] = all.length
    ? await Promise.all([cardInfo(all), listPrices(all), ownedCards(user.id), metaArchetypes()])
    : [new Map(), null, [], []];
  const rotated = all.filter((c) => info.get(factKey(c))?.legalStandard === false).map((c) => c.name);
  const legalSet = rotated.length ? await legalNames(rotated) : new Set();
  const byArchetype = new Map(archetypes.map((a) => [a.archetype, a]));
  const rows = decks.map((d) => {
    const match = matchList(d.decklist, owned, info);
    const cost = costToFinish(match, prices);
    const legal = checkLegal(d.decklist, info, legalSet);
    return { d, match, cost, legal, meta: d.archetype ? byArchetype.get(d.archetype) : null };
  });

  return (
    <>
      <p className="crumbs"><Link href="/app/decks">Decks</Link> / My decks</p>
      <div className="page-head">
        <div>
          <h1>My decks</h1>
          <p>Your saved lists, checked again against today&apos;s rules, tournament results and your collection.</p>
        </div>
        <Link href="/app/decks/check" className="btn primary">Check a new deck</Link>
      </div>
      {sp?.full && <p className="notice warn">You can keep up to {MAX_SAVED} decks. Delete one to save another.</p>}
      {!rows.length ? (
        <div className="panel empty-state">
          <h2>No saved decks yet</h2>
          <p className="muted">Paste a list into <Link href="/app/decks/check">Check a deck</Link> and save it, or save a top deck&apos;s list from its page.</p>
        </div>
      ) : (
        <ul className="my-decks">
          {rows.map(({ d, match, cost, legal, meta }) => (
            <li key={d.id}>
              <Link href={`/app/decks/check?deck=${d.id}`} className="panel my-deck">
                <span className="my-deck-head">
                  <b>{d.name}</b>
                  <span className={`my-deck-legal ${legal.ok ? "ok" : "bad"}`}>{legal.ok ? "✓ Legal" : legal.total !== 60 ? `${legal.total} cards` : "✗ Not legal"}</span>
                </span>
                <span className="muted">{meta ? `${meta.name} · ${(meta.share * 100).toFixed(1)}% of decks played` : "Not one of the decks played right now"} · saved {day(d.updatedAt)}</span>
                <span className={`deck-own${match.have === match.total ? " full" : ""}`}>
                  You own {match.have} of {match.total}{cost.total > 0 ? ` · about ${usd(cost.total)} to finish` : ""}
                  <span className="deck-own-bar"><span style={{ width: `${match.total ? (match.have / match.total) * 100 : 0}%` }} /></span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
