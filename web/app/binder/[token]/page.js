import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import SaleBinder, { CopyLink } from "@/components/SaleBinder";
import { countView, loadSharedCollection } from "@/lib/collection-share";
import { money } from "@/lib/collection";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { X_HANDLE } from "@/lib/social";

// A collection for sale (Collection → Binders → For sale): the member's whole collection or one binder at a private
// link, shown as a binder the buyer flips through, with a table of every card's details, value and links to check
// it (components/SaleBinder.js). First name only; not for search engines (noindex). Read only: saved prices, no
// price-service lookups (lib/collection-share.js).
const SITE = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");
const load = cache((token) => loadSharedCollection(token).catch(() => null));

export async function generateMetadata({ params }) {
  const { token } = await params;
  const s = await load(token);
  if (!s) return { title: "Collection not found", robots: { index: false, follow: false } };
  const title = `${s.title} · ${s.cards} card${s.cards === 1 ? "" : "s"} for sale`;
  const description = [
    s.asking ? `Asking ${money(s.asking)}.` : null,
    s.share.showValues ? `Market value ${money(s.value)}.` : null,
    `Flip through every card from ${s.owner}, with values and links to check them.`,
  ].filter(Boolean).join(" ");
  return {
    title, description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", title, description, url: `${SITE}/binder/${token}`, siteName: "TCG Boogie" },
    twitter: { card: "summary", site: X_HANDLE, title, description },
  };
}

export default async function SharedBinder({ params }) {
  const { token } = await params;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  if (!await allow("sharedBinder", ip)) {
    return <div className="wrap sale-pub"><div className="panel empty-state">{SLOW_DOWN}</div></div>;
  }
  const s = await load(token);
  if (!s) notFound();
  const me = await getCurrentUser().catch(() => null);
  const mine = Boolean(me && me.id === s.share.userId);
  if (!mine) await countView(s.share);
  const pct = s.share.askingPct;
  const updated = s.updated ? new Date(s.updated).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;

  return (
    <div className="wrap sale-pub">
      {mine && (
        <div className="pulls-pub-owner">
          <Link href="/app/collection?tab=binders" className="btn sm">← Back to your binders</Link>
          <span className="small muted">This is what people with the link see.{s.share.views ? ` Opened ${s.share.views} time${s.share.views === 1 ? "" : "s"} by others.` : ""}</span>
        </div>
      )}
      <header className="sale-head">
        <div>
          <span className="salepub-kicker">For sale · from {s.owner}</span>
          <h1>{s.title}</h1>
          <p className="sale-count">{s.cards.toLocaleString("en-US")} card{s.cards === 1 ? "" : "s"}{s.set ? ` · ${s.set.have} of ${s.set.total} in the set` : s.rows.length !== s.cards ? ` · ${s.rows.length} different` : ""}</p>
        </div>
        <div className="sale-head-right">
          <CopyLink text={`${SITE}/binder/${token}`} className="btn sm sale-copy" />
          {s.asking ? (
            <div className="sale-total">
              <span>Asking price</span>
              <b>{money(s.asking)}</b>
              {s.share.showValues && <small>{pct ? `${pct}% of ` : ""}{money(s.value)} market value</small>}
            </div>
          ) : s.share.showValues ? (
            <div className="sale-total"><span>Collection value</span><b>{money(s.value)}</b></div>
          ) : null}
        </div>
      </header>
      {s.share.note && <p className="sale-note"><b>From {s.owner}:</b> {s.share.note}</p>}

      {s.rows.length ? (
        <SaleBinder slots={s.slots} showValues={s.share.showValues} />
      ) : (
        <div className="panel empty-state">No cards in here yet.</div>
      )}

      <p className="small muted sale-source">
        {s.share.showValues ? <>Values are today&apos;s market prices: TCGplayer for raw cards and sealed product, recent graded sales for slabs{updated ? `, last updated ${updated}` : ""}. Check any card with its eBay sold listings, TCGplayer page or cert lookup. </> : null}
        Shared with <Link href="/">TCG Boogie</Link>, the collection tracker for Pokémon cards.
      </p>
    </div>
  );
}
