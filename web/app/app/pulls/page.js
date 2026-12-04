import Link from "next/link";
import CardThumb from "@/components/CardThumb";
import { cardMoney, money } from "@/lib/collection";
import { MAX_OPENINGS, kindLabel, listOpenings } from "@/lib/pulls";
import { requireUser } from "@/lib/session";
import { OpeningsSort } from "@/components/Pulls";
import { PullsOff, day } from "./parts";

export const metadata = { title: "Pulls" };

// The list's orders (?sort=): newest opened first unless the member picks another.
const byDate = (a, b) => String(b.openedOn).localeCompare(String(a.openedOn)) || b.id - a.id;
const SORTS = {
  newest: byDate,
  oldest: (a, b) => -byDate(a, b),
  value: (a, b) => (b.value || 0) - (a.value || 0) || byDate(a, b),
  best: (a, b) => (b.top[0]?.unitValue || 0) - (a.top[0]?.unitValue || 0) || byDate(a, b),
  cards: (a, b) => b.cards - a.cards || byDate(a, b),
  name: (a, b) => a.title.localeCompare(b.title) || byDate(a, b),
};

/** Pulls: every product the member opened (newest first, or another order), with its best cards and what they're worth. */
export default async function PullsPage({ searchParams }) {
  const user = await requireUser("/app/pulls");
  if (!user.plan.pulls) return <PullsOff />;
  const sp = await searchParams;
  const sort = SORTS[sp?.sort] ? sp.sort : "newest";
  const openings = (await listOpenings(user.id)).sort(SORTS[sort]);
  const all = openings.reduce((t, o) => ({ cards: t.cards + o.cards, value: t.value + o.value }), { cards: 0, value: 0 });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pulls</h1>
          <p>Log what you pull from every product you open, look back by date, and share any opening with a link.</p>
        </div>
        <Link href="/app/pulls/new" className="btn primary">+ Log an opening</Link>
      </div>
      {openings.length > 0 && (
        <div className="pull-stats">
          <span><b>{openings.length}</b> opening{openings.length === 1 ? "" : "s"}</span>
          <span><b>{all.cards}</b> card{all.cards === 1 ? "" : "s"} pulled</span>
          <span><b>{money(all.value)}</b> in pulls</span>
          {openings.length > 1 && <OpeningsSort value={sort} />}
        </div>
      )}
      {!openings.length ? (
        <div className="panel empty-state pull-first">
          <div className="pull-first-fan" aria-hidden="true"><span /><span /><span /></div>
          <h2>Log your first opening</h2>
          <p className="muted">Opened a box or a few packs? Add the hits you pulled, see what they&apos;re worth, and send friends one link instead of typing it all out.</p>
          <Link href="/app/pulls/new" className="btn primary">+ Log an opening</Link>
        </div>
      ) : (
        <ul className="pull-openings">
          {openings.map((o) => (
            <li key={o.id}>
              <Link href={`/app/pulls/${o.id}`} className="panel pull-opening">
                <span className="pull-opening-fan" aria-hidden="true">
                  {o.top.length
                    ? o.top.slice(0, 3).map((c) => <CardThumb key={c.id} item={c} width={58} />)
                    : <CardThumb item={{ image: o.sealedImage, name: o.title, type: "sealed" }} width={58} />}
                </span>
                <span className="pull-opening-text">
                  <b>{o.title}</b>
                  <span className="small muted">{[day(o.openedOn), kindLabel(o.productKind, o.title)].filter(Boolean).join(" · ")}{o.shareToken ? " · 🔗 Shared" : ""}</span>
                  <span className="small">
                    {o.cards ? <>{o.cards} card{o.cards === 1 ? "" : "s"} · <b className="pull-opening-value">{money(o.value)}</b></> : <span className="muted">No cards added yet</span>}
                    {o.top[0]?.unitValue ? <span className="muted"> · best: {o.top[0].name.replace(/\s*\(.*\)$/, "")} {cardMoney(o.top[0].unitValue)}</span> : null}
                  </span>
                </span>
                <span className="pull-opening-go" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {openings.length >= MAX_OPENINGS && <p className="notice warn">You can keep up to {MAX_OPENINGS} openings. Delete one to log another.</p>}
    </>
  );
}
