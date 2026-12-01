import Link from "next/link";
import GradingCheck, { GradingTile } from "@/components/GradingCheck";
import { binderCandidates, gradingCandidates } from "@/lib/grading";
import { findGradingGaps } from "@/lib/grading-gap";
import { PLANS } from "@/lib/plans";
import { loadCollection } from "@/lib/portfolio";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Worth grading?" };

const money = (v) => `$${Math.round(v).toLocaleString("en-US")}`;

/**
 * ?binder=grading (the Selected for Grading binder's "Worth grading?" button): only the cards marked for grading, slabs
 * included. Without it, every raw Near Mint card, as always.
 */
export default async function GradingPage({ searchParams }) {
  const fromBinder = (await searchParams)?.binder === "grading";
  const user = await requireUser(fromBinder ? "/app/collection/grading?binder=grading" : "/app/collection/grading");
  const [c, finder] = await Promise.all([
    loadCollection(user),
    // Grade & Flip's PSA search, safe bets only (cheapest level, modern), for the prompt below: what's out there now.
    findGradingGaps({ safeOnly: true, limit: 1 }).catch(() => ({ cards: [], total: 0 })),
  ]);
  const candidates = fromBinder ? binderCandidates(c.owned, c.products) : gradingCandidates(c.owned, c.products);
  const marked = c.owned.filter((it) => it.forGrading && it.productType === "card" && it.kind !== "sealed");
  const rawCards = fromBinder ? candidates.length : new Set(c.owned.filter((it) => it.kind === "raw" && it.productType === "card" && it.condition === "Near Mint").map((it) => `${it.productId}:${it.printing || ""}`)).size;
  const ultra = Boolean(user.plan.gradingFinder);
  // New cards are listed apart from the rest, so the best one may be in either list.
  const best = [...(finder.fresh || []), ...finder.cards].sort((a, b) => b.flip.score - a.flip.score || b.profit10 - a.profit10)[0];
  return (
    <>
      <div className="crumbs"><Link href="/app/collection">Collection</Link> / {fromBinder && <><Link href="/app/collection/binders/grading">Selected for Grading</Link> / </>}Worth grading?</div>
      <div className="page-head">
        <div>
          <h1>Worth grading?</h1>
          <p>{fromBinder ? "Which of the cards you've selected for grading would make money graded, slabs included." : "Which of your raw cards would make money if you got them graded."}</p>
        </div>
      </div>
      {fromBinder && (
        <div className="notice gr-scope">
          <span>Showing the {marked.reduce((n, it) => n + it.quantity, 0)} {marked.length === 1 && marked[0].quantity === 1 ? "card" : "cards"} in your <Link href="/app/collection/binders/grading">Selected for Grading</Link> binder.</span>
          <Link href="/app/collection/grading">Check all my raw cards →</Link>
        </div>
      )}
      <GradingCheck candidates={candidates} rawCards={rawCards} ownedCards={c.owned.length} full={Boolean(user.plan.gradingCheck)} binder={fromBinder} />

      {finder.total > 0 && (ultra ? (
        <Link href="/app/grade-and-flip?safe=1" className="panel gf-promo gf-promo-link">
          <span className="gf-promo-icon" aria-hidden="true">💎</span>
          <span><b>Find cards worth buying to grade</b><span className="muted small"> · Grade & Flip has {finder.total.toLocaleString("en-US")} modern cards where a PSA 9 still pays right now, beyond your own cards.</span></span>
          <span className="gf-promo-go" aria-hidden="true">→</span>
        </Link>
      ) : (
        <section className="panel gf-promo">
          <div className="gf-promo-text">
            <span className="badge accent">Ultra</span>
            <h2>Grade & Flip: cards worth buying raw to grade</h2>
            <p className="muted">
              Beyond your own collection, we&apos;re tracking <b>{finder.total.toLocaleString("en-US")} modern cards</b> right now that would make money
              bought raw and graded with PSA, even as a 9. Filter by grading company, budget and profit, English or Japanese.
              {best && <> Today&apos;s top pick: <b>{best.name.replace(/\s*\(.*\)$/, "")}</b>, raw {money(best.raw)}, PSA 10 {money(best.top)}, about <b className="up">{money(best.profit10)}</b> profit.</>}
            </p>
            <div className="gf-promo-actions">
              <Link href="/app/ultra?from=grading-finder" className="btn primary">See Ultra · ${PLANS.ultra.price}/mo</Link>
            </div>
          </div>
          {best && <div className="gf-promo-card"><GradingTile c={best} /></div>}
        </section>
      ))}
    </>
  );
}
