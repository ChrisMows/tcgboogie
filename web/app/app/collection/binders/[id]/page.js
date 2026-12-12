import Link from "next/link";
import { notFound } from "next/navigation";
import CollectionView from "@/components/CollectionView";
import GradingBinder from "@/components/GradingBinder";
import SaleBinder from "@/components/SaleBinder";
import { binderRow, copySlots, inSet, setSlots } from "@/lib/binder-view";
import { setLabel } from "@/lib/sets";
import { allow } from "@/lib/rate-limit";
import { GRADING_BINDER, money, unitValue } from "@/lib/collection";
import { binderGradeCards } from "@/lib/grading";
import { loadCollection } from "@/lib/portfolio";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";

export const metadata = { title: "Binder" };

/**
 * One binder on its own page (opened from Collection → Binders): its own heading, then its cards as a binder you flip
 * through with a details table below (components/SaleBinder.js), or as the collection list (?view=list) to edit them.
 * A set binder (Sets → Make a binder) holds every card in its set in order, with empty pockets for the missing ones.
 * The built-in Selected for Grading binder gets grading scenarios and a list with each card's graded values
 * (components/GradingBinder.js). id: a binder's number, "grading" or "none" (cards not in a binder).
 */
export default async function BinderPage({ params, searchParams }) {
  const { id } = await params;
  const list = (await searchParams)?.view === "list";
  const user = await requireUser(`/app/collection/binders/${id}`);
  const c = await loadCollection(user);
  const grading = id === GRADING_BINDER.id;
  const binder = grading ? GRADING_BINDER : id === "none" ? { id: "none", name: "Not in a binder" } : [...c.binders, ...c.setBinders].find((b) => String(b.id) === id);
  if (!binder) notFound();
  const items = binder.setName ? inSet(c.owned, binder.setName)
    : c.owned.filter((it) => (grading ? it.forGrading : id === "none" ? !it.binderId : it.binderId === binder.id));
  const watches = await store.listWatches(user.id);

  const cards = items.reduce((n, it) => n + it.quantity, 0);
  const value = items.reduce((v, it) => v + (unitValue(it) ?? 0) * it.quantity, 0);
  const view = { items, binders: c.binders, products: c.products, watched: watches.map((w) => w.productId), isDemo: user.demo };
  const toCollection = <Link href="/app/collection">Collection</Link>;
  // The binder view: the set's card list for a set binder (shared, saved for days; under the set-list limit).
  const rows = grading || list ? [] : items.map((it) => binderRow(it, c.products[it.productId], it.changes));
  const set = binder.setName && !list ? await setSlots(binder.setName, rows, { savedOnly: !await allow("setLoad", user.id) }) : null;
  const slots = set?.slots || copySlots(rows);
  const here = `/app/collection/binders/${id}`;

  return (
    <>
      <div className="crumbs"><Link href="/app/collection">Collection</Link> / <Link href="/app/collection?tab=binders">Binders</Link> / <span className="crumbs-here">{binder.name}</span></div>
      <header className="binder-head">
        <div>
          <h1>{binder.name}</h1>
          <p>{grading ? "Compare possible grades for your selected cards." : id === "none" ? "Cards you haven't put in a binder."
            : binder.setName ? <>Every card in <Link href={`/app/collection/sets/${encodeURIComponent(binder.setName)}`}>{setLabel(binder.setName).name}</Link>, in order. Cards you add from this set fill their pockets.</>
              : "Your cards in this binder."}</p>
        </div>
        <div className="binder-head-count">
          {set ? <>{set.have} / {set.total} cards · {Math.round((set.have / set.total) * 100)}% complete</> : <>{cards.toLocaleString("en-US")} {cards === 1 ? "card" : "cards"}</>}
          {!grading && <span className="sensitive"> · {money(value)}</span>}
          {set && set.toComplete > 0 && <span className="small muted binder-head-sub sensitive">{money(set.toComplete)} to finish in Near Mint</span>}
        </div>
      </header>
      {!grading && (
        <div className="seg binder-view-seg" role="group" aria-label="View">
          <Link href={here} className={list ? "" : "on"} aria-current={list ? undefined : "page"}>▦ Binder</Link>
          <Link href={`${here}?view=list`} className={list ? "on" : ""} aria-current={list ? "page" : undefined}>☰ List</Link>
        </div>
      )}

      {grading ? (
        <GradingBinder cards={binderGradeCards(items, c.products)} {...view}
          empty={<>No cards selected for grading yet. On your {toCollection}, press and hold cards and tap <b>✓ For grading</b>, or tap the slab icon at the top of a card&apos;s page.</>} />
      ) : !list ? (
        slots.length ? <SaleBinder slots={slots} showValues owner />
          : <div className="panel empty-state">No cards in this binder yet. On your {toCollection}, press and hold cards and tap <b>▤ Add to binder</b>.</div>
      ) : (
        <CollectionView key={id} tab="owned" {...view} hideBinder
          empty={<>No cards in this binder yet. On your {toCollection}, press and hold cards and tap <b>▤ Add to binder</b>.</>} />
      )}
    </>
  );
}
