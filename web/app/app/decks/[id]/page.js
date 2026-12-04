/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { notFound } from "next/navigation";
import { costToFinish, suggestSwaps } from "@/lib/deck-check";
import { saveTopDeck } from "../actions";
import { LIST_PARTS, META_DAYS, archetypeDetail, cardInfo, closestToBuild, deckListById, infoKey, listPrices, matchList, metaArchetypes, metaMatchups, metaStatus, ownedByName, ownedCards, winningLists } from "@/lib/meta";
import { requireUser } from "@/lib/session";
import { DecksCredit, DecksOff, pctText } from "../parts";

export async function generateMetadata({ params }) {
  const { id } = await params;
  const deck = (await metaArchetypes()).find((a) => a.archetype === decodeURIComponent(id));
  return { title: `${deck?.name || "Deck"} | Decks` };
}

const day = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const record = (r) => `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
const usd = (v) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const eventLink = (id) => `https://play.limitlesstcg.com/tournament/${encodeURIComponent(id)}/standings`;

/** One deck: how it's doing, the list to build, which of its cards you own, its core cards and best finishes. */
export default async function DeckPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const archetype = decodeURIComponent(id);
  const user = await requireUser(`/app/decks/${id}`);
  if (!user.plan.decks) return <DecksOff />;
  const [detail, owned, status, matchups, chosen, winning] = await Promise.all([archetypeDetail(archetype), ownedCards(user.id), metaStatus(), metaMatchups(archetype),
    sp?.list ? deckListById(archetype, sp.list) : null, winningLists([archetype], 40)]);
  if (!detail) notFound();
  const { stats, rank, core, lists, finishes } = detail;
  const featured = chosen || detail.featured;
  const list = featured?.decklist;
  const cardsOf = (l) => LIST_PARTS.flatMap(([p]) => (l?.[p] || []).map((c) => ({ ...c, part: p })));
  const others = winning.get(archetype) || [];
  const every = [...cardsOf(list), ...others.flatMap((l) => cardsOf(l.decklist)), ...core.slice(0, 60)];
  const [info, prices] = await Promise.all([cardInfo(every), listPrices(every)]);
  const match = list ? matchList(list, owned, info) : null;
  const missing = match ? match.cards.filter((c) => c.have < c.count) : [];
  const cost = match ? costToFinish(match, prices) : null;
  // A winning list the member is closer to building than the one shown: worth showing from $5 and 15% less, or 4 fewer cards to get.
  const closest = match && owned.length ? closestToBuild(others, owned, info, prices) : null;
  const better = closest && closest.list.id !== featured.id && ((cost.total - closest.cost.total >= 5 && closest.cost.total <= cost.total * 0.85) || (match.total - match.have) - (closest.match.total - closest.match.have) >= 4) ? closest : null;
  const swaps = match ? suggestSwaps(match, core, ownedByName(owned), prices, info) : [];
  const priceOf = (c) => cost?.cards.find((x) => x.name === c.name && x.set === c.set && x.number === c.number)?.each ?? null;
  const shownMatchups = matchups.filter((m) => m.games >= 4).slice(0, 12);

  return (
    <>
      <p className="crumbs"><Link href="/app/decks">Decks</Link> / {stats.name}</p>
      <div className="page-head">
        <div>
          <h1>{stats.name}</h1>
          <p>#{rank} most played Standard deck over the last {META_DAYS} days.</p>
        </div>
      </div>
      <div className="stat-row deck-stats">
        <div className="stat"><b>{pctText(stats.share)}</b><span>of decks played ({stats.decks.toLocaleString("en-US")})</span></div>
        <div className="stat"><b>{pctText(stats.winRate)}</b><span>of games won</span></div>
        <div className="stat"><b>{stats.top8}</b><span>top 8 finishes · {stats.wonEvents} won</span></div>
        <div className="stat"><b>{stats.events}</b><span>tournaments</span></div>
      </div>

      {list && match && (
        <section className="panel">
          <div className="deck-list-head">
            <div>
              <h2 className="deck-h2">The list to build</h2>
              <p className="muted">
                {ordinal(featured.placing)} of {featured.players} ({record(featured)}) at{" "}
                <a href={eventLink(featured.tournamentId)} target="_blank" rel="noopener noreferrer">{featured.event}</a>, {day(featured.date)}.
              </p>
            </div>
            <div className={`deck-own big${match.have === match.total ? " full" : ""}`}>
              <b>You own {match.have} of {match.total}</b>
              <span className="deck-own-bar"><span style={{ width: `${(match.have / match.total) * 100}%` }} /></span>
              <form action={saveTopDeck} className="deck-save-top">
                <input type="hidden" name="archetype" value={archetype} />
                <input type="hidden" name="list" value={featured.id} />
                <button type="submit" className="btn">Save to My decks</button>
              </form>
              {missing.length > 0 && <span className="muted">{match.total - match.have} cards to go{cost && cost.total > 0 ? <> · about <b className="deck-cost">{usd(cost.total)}</b> to finish{cost.unpriced ? ` (+${cost.unpriced} unpriced)` : ""}</> : ""}</span>}
            </div>
          </div>
          {better && (
            <p className="notice accent-note deck-better">
              <b>A winning list closer to your collection:</b> {ordinal(better.list.placing)} of {better.list.players} at {better.list.event}. You own {better.match.have} of {better.match.total}
              {better.cost.total > 0 ? `, about ${usd(better.cost.total)} to finish` : ", nothing to buy"}{cost.total - better.cost.total >= 1 ? ` (${usd(cost.total - better.cost.total)} less)` : ""}.{" "}
              <Link href={`/app/decks/${encodeURIComponent(archetype)}?list=${better.list.id}`}>Show that list</Link>
            </p>
          )}
          {chosen && <p className="muted deck-chosen">Showing a list picked for your collection. <Link href={`/app/decks/${encodeURIComponent(archetype)}`}>Show the best finish instead</Link></p>}
          {LIST_PARTS.map(([part, label]) => {
            const cards = match.cards.filter((c) => c.part === part);
            if (!cards.length) return null;
            return (
              <div key={part} className="deck-part">
                <h3>{label} <span className="muted">{cards.reduce((s, c) => s + c.count, 0)}</span></h3>
                <ul className="deck-cards">
                  {cards.map((c) => {
                    const pic = info.get(infoKey(c))?.image;
                    const state = c.have >= c.count ? "have" : c.have + c.other >= c.count ? "other" : "need";
                    return (
                      <li key={`${c.set}-${c.number}-${c.name}`} className={`deck-card ${state}`}>
                        <span className="deck-card-art">{pic ? <img src={`${pic}/low.webp`} alt="" loading="lazy" /> : null}<b className="deck-count">{c.count}</b></span>
                        <span className="deck-card-text">
                          <b>{c.name}</b>
                          <span className="muted">{c.set} {c.number}</span>
                          <span className="deck-card-own">
                            {state === "have" ? "✓ You have them"
                              : c.have > 0 || c.other > 0 ? `You have ${c.have}${c.other ? ` + ${c.other} other version${c.other > 1 ? "s" : ""}` : ""}`
                              : "Need " + c.count}
                            {state !== "have" && priceOf(c) !== null ? ` · ${usd(priceOf(c))} each` : ""}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          <p className="muted deck-note">Trainers and Energy count any copy with the same name. Pokémon count the same card (set and number); other versions with the same name are shown separately, since their attacks can differ.</p>
        </section>
      )}

      {swaps.length > 0 && (
        <section className="panel">
          <h2 className="deck-h2">Swaps from your collection</h2>
          <p className="muted">Flex cards in this list you&apos;d have to buy, and cards you already own that other winning {stats.name} lists play instead.</p>
          <ul className="deck-swaps">
            {swaps.map((w) => (
              <li key={w.out.name}>
                <span className="deck-swap-out"><b>{w.out.need}× {w.out.name}</b><span className="muted">{w.out.inclusion ? `in ${pctText(w.out.inclusion, 0)} of lists` : "rarely played"}{w.out.each != null ? ` · ${usd(w.out.each)} each` : ""}</span></span>
                <span className="deck-swap-arrow" aria-label="swap for">→</span>
                <span className="deck-swap-in"><b>{w.out.need}× {w.in.name}</b><span className="muted">you own {w.in.owned} · in {pctText(w.in.inclusion, 0)} of lists</span></span>
                {w.saves > 0 && <b className="deck-swap-save">saves {usd(w.saves)}</b>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {shownMatchups.length > 0 && (
        <section className="panel">
          <h2 className="deck-h2">Matchups</h2>
          <p className="muted">How {stats.name} did against the decks it played most, game by game in tournament rounds (mirror matches left out).</p>
          <ul className="deck-matchups">
            {shownMatchups.map((m) => (
              <li key={m.opponent}>
                <Link href={`/app/decks/${encodeURIComponent(m.opponent)}`}>{m.name}</Link>
                <span className={`deck-mu-bar ${m.winRate >= 0.55 ? "good" : m.winRate <= 0.45 ? "bad" : ""}`}><span style={{ width: pctText(m.winRate, 0) }} /></span>
                <b>{pctText(m.winRate, 0)}</b>
                <span className="muted">{m.wins}-{m.losses}{m.ties ? `-${m.ties}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {core.length > 0 && (
        <section className="panel">
          <h2 className="deck-h2">Core cards</h2>
          <p className="muted">How many of the {lists} winning lists play each card, and the usual number of copies.</p>
          <div className="table-wrap">
            <table className="list deck-core">
              <thead><tr><th>Card</th><th className="num">Played in</th><th className="num">Copies</th></tr></thead>
              <tbody>
                {core.slice(0, 40).map((c) => (
                  <tr key={`${c.part}-${c.name}`}>
                    <td><b>{c.name}</b> <span className="muted">{c.set} {c.number}</span></td>
                    <td className="num">{pctText(c.inclusion, 0)}</td>
                    <td className="num">{c.usual}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {finishes.length > 0 && (
        <section className="panel">
          <h2 className="deck-h2">Top 8 finishes</h2>
          <ul className="deck-finishes">
            {finishes.map((f, i) => (
              <li key={`${f.tournamentId}-${i}`}>
                <b>{ordinal(f.placing)}</b> of {f.players}
                <span className="muted"> · {record(f)} · </span>
                <a href={eventLink(f.tournamentId)} target="_blank" rel="noopener noreferrer">{f.event}</a>
                <span className="muted"> · {day(f.date)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <DecksCredit status={status} />
    </>
  );
}
