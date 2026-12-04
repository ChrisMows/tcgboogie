import Link from "next/link";
import { notFound } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import { DeleteOpening, OpeningDetails, OpeningShare, PullAdder, PulledCards } from "@/components/Pulls";
import { deleteOpeningAction } from "../actions";
import { catalogLive } from "@/lib/catalog";
import { money, nmPrice } from "@/lib/collection";
import { loadProducts } from "@/lib/portfolio";
import { getOpening, kindLabel, patchPull, totals } from "@/lib/pulls";
import { requireUser } from "@/lib/session";
import { PullsOff, day } from "../parts";

export const metadata = { title: "Opening | Pulls" };
const SITE = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");

/**
 * Values catch up with the market from saved prices only (no new lookups: loadProducts with 0 live), and are written
 * back so the shared page shows them without reading prices itself.
 */
async function freshValues(userId, cards) {
  if (!cards.length) return cards;
  const products = await loadProducts(cards.map((c) => c.productId), 0).catch(() => ({}));
  return Promise.all(cards.map(async (c) => {
    const p = products[c.productId];
    const v = p ? (p.type === "sealed" ? p.prices?.market : nmPrice(p)) : null;
    if (v == null || Math.abs(v - (c.unitValue || 0)) < 0.005) return c;
    await patchPull(userId, c.id, { unitValue: v }).catch(() => {});
    return { ...c, unitValue: v };
  }));
}

/** One opening: its details, the cards pulled (add, change, remove), sharing, and delete. */
export default async function OpeningPage({ params, searchParams }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser(`/app/pulls/${id}`);
  if (!user.plan.pulls) return <PullsOff />;
  const opening = await getOpening(user.id, id);
  if (!opening) notFound();
  const cards = (await freshValues(user.id, opening.cards)).sort((a, b) => (b.unitValue || 0) - (a.unitValue || 0) || a.id - b.id);
  const t = totals(cards);
  const { cards: _c, ...details } = opening;

  return (
    <>
      <p className="crumbs"><Link href="/app/pulls">Pulls</Link> / {opening.title}</p>
      <OpeningDetails opening={{ ...details, openedOn: String(opening.openedOn).slice(0, 10) }}>
        <div className="pull-head">
          {opening.sealedImage && <span className="pull-sealed-pic pull-head-pic"><CardThumb item={{ image: opening.sealedImage, type: "sealed", name: opening.title }} width={88} /></span>}
          <div>
            <h1>{opening.title}</h1>
            <p className="muted">{[day(opening.openedOn), kindLabel(opening.productKind)].filter(Boolean).join(" · ")}{opening.sealedName && opening.sealedName !== opening.title ? ` · ${opening.sealedName}` : ""}</p>
            {opening.notes && <p className="pull-notes">{opening.notes}</p>}
          </div>
        </div>
      </OpeningDetails>

      <div className="pull-stats">
        <span><b>{t.cards}</b> card{t.cards === 1 ? "" : "s"} pulled</span>
        <span><b>{money(t.value)}</b> total value</span>
        {cards[0]?.unitValue ? <span>Best: <b>{cards[0].name.replace(/\s*\(.*\)$/, "")}</b></span> : null}
      </div>

      {sp?.new && !cards.length && <p className="notice good">Opening saved. Now search for each card you pulled and tap it to add it.</p>}

      <section className="panel">
        <h2>Add a card you pulled</h2>
        <PullAdder sessionId={opening.id} isDemo={user.demo || !catalogLive()} startOpen={Boolean(sp?.new)} sealed={Boolean(opening.sealedProductId)} />
      </section>

      <section className="panel">
        <h2>Your pulls</h2>
        <PulledCards cards={cards} />
      </section>

      <OpeningShare id={opening.id} url={opening.shareToken ? `${SITE}/pulls/${opening.shareToken}` : null} />

      <DeleteOpening id={opening.id} action={deleteOpeningAction} />
    </>
  );
}
