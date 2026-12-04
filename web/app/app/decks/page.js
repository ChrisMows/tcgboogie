/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { META_DAYS, cardInfo, featuredLists, infoKey, matchList, metaArchetypes, metaStatus, ownedCards } from "@/lib/meta";
import { requireUser } from "@/lib/session";
import { DecksCredit, DecksOff, pctText, ShareBar } from "./parts";

export const metadata = { title: "Decks" };

const SHOWN = 24; // decks with tiles; the rest are listed by name

/** Decks: the most played Standard decks in recent online tournaments, and how much of each one you own. */
export default async function DecksPage() {
  const user = await requireUser("/app/decks");
  if (!user.plan.decks) return <DecksOff />;
  const [archetypes, status, owned] = await Promise.all([metaArchetypes(), metaStatus(), ownedCards(user.id)]);
  const top = archetypes.filter((a) => a.archetype !== "other").slice(0, SHOWN);
  const featured = await featuredLists(top.map((a) => a.archetype));
  const firstMon = (a) => featured.get(a.archetype)?.decklist?.pokemon?.[0];
  const info = await cardInfo([...featured.values()].flatMap((f) => [...(f.decklist?.pokemon || []), ...(f.decklist?.trainer || []), ...(f.decklist?.energy || [])]));
  const rest = archetypes.filter((a) => !top.includes(a) && a.archetype !== "other");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Decks</h1>
          <p>The most played Standard decks in online tournaments over the last {META_DAYS} days, and how much of each you already own.</p>
        </div>
        <div className="deck-head-actions">
          <Link href="/app/decks/build" className="btn primary">Decks you can build</Link>
          <Link href="/app/decks/check" className="btn">Check a deck</Link>
          <Link href="/app/decks/mine" className="btn">My decks</Link>
        </div>
      </div>

      {!top.length ? (
        <div className="panel empty-state">
          <h2>Tournament results are on their way</h2>
          <p className="muted">We collect finished Standard tournaments every few hours. The first decks show here soon.</p>
        </div>
      ) : (
        <>
          <div className="stat-row deck-stats three">
            <div className="stat"><b>{status?.events ?? 0}</b><span>tournaments</span></div>
            <div className="stat"><b>{(status?.players ?? 0).toLocaleString("en-US")}</b><span>decks played</span></div>
            <div className="stat"><b>{archetypes.length}</b><span>different decks</span></div>
          </div>
          <ol className="deck-grid">
            {top.map((a, i) => {
              const f = featured.get(a.archetype);
              const mon = firstMon(a);
              const pic = mon && info.get(infoKey(mon))?.image;
              const m = f?.decklist ? matchList(f.decklist, owned, info) : null;
              return (
                <li key={a.archetype}>
                  <Link href={`/app/decks/${encodeURIComponent(a.archetype)}`} className="deck-tile">
                    <span className="deck-art">{pic ? <img src={`${pic}/low.webp`} alt="" loading="lazy" /> : <span className="deck-noart">{a.name.slice(0, 1)}</span>}</span>
                    <span className="deck-body">
                      <span className="deck-rank">#{i + 1}</span>
                      <b className="deck-name">{a.name}</b>
                      <ShareBar share={a.share} max={top[0].share} />
                      <span className="deck-nums">
                        <span><b>{pctText(a.share)}</b> of decks</span>
                        <span><b>{pctText(a.winRate)}</b> wins</span>
                        <span><b>{a.top8}</b> top 8s</span>
                      </span>
                      {m && (
                        <span className={`deck-own${m.have === m.total ? " full" : ""}`}>
                          You own {m.have} of {m.total}
                          <span className="deck-own-bar"><span style={{ width: `${(m.have / m.total) * 100}%` }} /></span>
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          {rest.length > 0 && (
            <div className="panel">
              <h2 className="deck-h2">Also played</h2>
              <ul className="deck-rest">
                {rest.map((a) => (
                  <li key={a.archetype}>
                    <Link href={`/app/decks/${encodeURIComponent(a.archetype)}`}>{a.name}</Link>
                    <span className="muted"> {pctText(a.share)} · {pctText(a.winRate)} wins · {a.decks} played</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <DecksCredit status={status} />
    </>
  );
}
