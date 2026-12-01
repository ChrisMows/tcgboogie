import Link from "next/link";
import { notFound } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import CollectionView from "@/components/CollectionView";
import GradingBinderValues from "@/components/GradingBinderValues";
import { GRADING_BINDER, money, unitValue } from "@/lib/collection";
import { binderGradeCards } from "@/lib/grading";
import { loadCollection } from "@/lib/portfolio";
import { requireUser } from "@/lib/session";
import * as store from "@/lib/store";

export const metadata = { title: "Binder" };

/**
 * One binder on its own page (opened from Collection → Binders): its own header with a peek at its best cards, then
 * just its cards. The built-in Selected for Grading binder also gets what the cards would be worth graded
 * (components/GradingBinderValues.js). id: a binder's number, "grading" or "none" (cards not in a binder).
 */
export default async function BinderPage({ params }) {
  const { id } = await params;
  const user = await requireUser(`/app/collection/binders/${id}`);
  const c = await loadCollection(user);
  const grading = id === GRADING_BINDER.id;
  const binder = grading ? GRADING_BINDER : id === "none" ? { id: "none", name: "Not in a binder" } : c.binders.find((b) => String(b.id) === id);
  if (!binder) notFound();
  const items = c.owned.filter((it) => (grading ? it.forGrading : id === "none" ? !it.binderId : it.binderId === binder.id));
  const watches = await store.listWatches(user.id);

  const cards = items.reduce((n, it) => n + it.quantity, 0);
  const value = items.reduce((v, it) => v + (unitValue(it) ?? 0) * it.quantity, 0);
  const top = [...items].sort((a, b) => (unitValue(b) ?? 0) - (unitValue(a) ?? 0)).slice(0, 5);

  return (
    <>
      <div className="crumbs"><Link href="/app/collection">Collection</Link> / <Link href="/app/collection?tab=binders">Binders</Link> / {binder.name}</div>
      <section className={`binder-hero ${grading ? "built-in" : ""}`}>
        <div className="binder-hero-text">
          <Link href="/app/collection?tab=binders" className="binder-back">← All binders</Link>
          <h1>{binder.name}{grading && <span className="binder-badge">Built in</span>}</h1>
          <p className="muted">
            {grading ? "Every card you've marked for grading. Take a card out by pressing and holding it, then ✕ Not for grading."
              : id === "none" ? "Cards you haven't put in a binder." : "Pick this binder when you add or edit a card, or press and hold cards and tap ▤ Add to binder."}
          </p>
          <div className="binder-hero-stats">
            <div><b>{cards.toLocaleString("en-US")}</b><span>{cards === 1 ? "Card" : "Cards"}</span></div>
            <div><b className="sensitive">{money(value)}</b><span>Value</span></div>
          </div>
        </div>
        {top.length > 0 && (
          <div className="binder-hero-peek" aria-hidden="true">
            {top.map((it) => <CardThumb key={it.id} item={it} width={72} />)}
          </div>
        )}
      </section>

      {grading && items.length > 0 && <GradingBinderValues cards={binderGradeCards(items, c.products)} />}

      <h2 className="binder-cards-head">Cards</h2>
      <CollectionView key={id} tab="owned" items={items} binders={c.binders} products={c.products} watched={watches.map((w) => w.productId)} isDemo={user.demo}
        hideBinder empty={grading
          ? <>No cards selected for grading yet. On your <Link href="/app/collection">Collection</Link>, press and hold cards and tap <b>✓ For grading</b>, or tap the slab icon at the top of a card&apos;s page.</>
          : <>No cards in this binder yet. On your <Link href="/app/collection">Collection</Link>, press and hold cards and tap <b>▤ Add to binder</b>.</>} />
    </>
  );
}
