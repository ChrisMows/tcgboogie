/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { notFound } from "next/navigation";
import { costToFinish } from "@/lib/deck-check";
import { LIST_PARTS, META_DAYS, archetypeDetail, cardInfo, infoKey, listPrices, matchList, metaArchetypes, metaMatchups, metaStatus, ownedCards } from "@/lib/meta";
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
export default async function DeckPage({ params }) {
  const { id } = await params;
  const archetype = decodeURIComponent(id);
  const user = await requireUser(`/app/decks/${id}`);
  if (!user.plan.decks) return <DecksOff />;
  const [detail, owned, status, matchups] = await Promise.all([archetypeDetail(archetype), ownedCards(user.id), metaStatus(), metaMatchups(archetype)]);
  if (!detail) notFound();
  const { stats, rank, featured, core, lists, finishes } = detail;
  const list = featured?.decklist;
  const info = await cardInfo([...(list ? LIST_PARTS.flatMap(([p]) => list[p] || []) : []), ...core.slice(0, 40)]);
  const match = list ? matchList(list, owned, info) : null;
  const missing = match ? match.cards.filter((c) => c.have < c.count) : [];
  const prices = list ? await listPrices(LIST_PARTS.flatMap(([p]) => list[p] || [])) : null;
  const cost = match && prices ? costToFinish(match, prices) : null;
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
              {missing.length > 0 && <span className="muted">{match.total - match.have} cards to go{cost && cost.total > 0 ? <> · about <b className="deck-cost">{usd(cost.total)}</b> to finish{cost.unpriced ? ` (+${cost.unpriced} unpriced)` : ""}</> : ""}</span>}
            </div>
          </div>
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
