import Link from "next/link";
import { notFound } from "next/navigation";
import CardThumb from "@/components/CardThumb";
import { cardMoney, money } from "@/lib/collection";
import { getCurrentUser } from "@/lib/session";
import { X_HANDLE } from "@/lib/social";
import { loadShared } from "./data";

// A shared opening (Pulls → Share this opening): what was opened, when, and every card pulled with its value, at a
// private link the member hands out (texts, Discord). Nothing else from the account: first name only. Not for search
// engines (noindex), but link previews (iMessage, Discord, X) read the Open Graph tags and the picture beside this file.
const SITE = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");

export async function generateMetadata({ params }) {
  const { token } = await params;
  const o = await loadShared(token);
  if (!o) return { title: "Opening not found", robots: { index: false, follow: false } };
  const title = `${o.who}'s ${o.title} pulls`;
  const description = `Opened ${o.date}. ${o.summary}`;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", title, description, url: `${SITE}/pulls/${token}`, siteName: "TCG Boogie" },
    twitter: { card: "summary_large_image", site: X_HANDLE, title, description },
  };
}

export default async function SharedPulls({ params }) {
  const { token } = await params;
  const o = await loadShared(token);
  if (!o) notFound();
  const [best, ...rest] = o.cards;
  // The member looking at their own shared page ("View" beside the link): a way back, which a phone's home-screen
  // app doesn't otherwise have.
  const me = await getCurrentUser().catch(() => null);
  const mine = Boolean(me && me.id === o.userId);

  return (
    <div className="wrap pulls-pub">
      {mine && (
        <div className="pulls-pub-owner">
          <Link href={`/app/pulls/${o.id}`} className="btn sm">← Back to this opening</Link>
          <span className="small muted">This is what people with the link see.</span>
        </div>
      )}
      <header className="pulls-pub-head">
        <span className="pulls-pub-kicker">{o.who}&apos;s pulls</span>
        <h1>{o.title}</h1>
        <p className="pulls-pub-meta">📅 {o.date}{o.kind ? ` · ${o.kind}` : ""}</p>
        {o.cards.length > 0 && (
          <div className="pulls-pub-stats">
            <span><b>{o.count}</b>{o.count === 1 ? "card" : "cards"}</span>
            <span><b>{money(o.value)}</b>total value</span>
          </div>
        )}
        {o.notes && <p className="pulls-pub-notes">“{o.notes}”</p>}
      </header>

      {!best ? (
        <p className="panel empty-state">{o.who} hasn&apos;t added the cards from this opening yet.</p>
      ) : (
        <>
          <section className="pulls-pub-best" aria-label="Best pull">
            <div className="pulls-pub-best-art">
              <CardThumb item={best} width={320} />
            </div>
            <div className="pulls-pub-best-text">
              <span className="pulls-pub-tag">★ Best pull</span>
              <h2>{best.name}</h2>
              <span className="muted">{best.setName}{best.number ? ` · ${best.number}` : ""}</span>
              {best.rarity && <span className="muted small">{best.rarity}</span>}
              {best.unitValue ? <span className="pulls-pub-price">{cardMoney(best.unitValue)}{best.quantity > 1 ? <small> × {best.quantity}</small> : null}</span> : null}
            </div>
          </section>

          {rest.length > 0 && (
            <ul className="pulls-pub-grid">
              {rest.map((c) => (
                <li key={c.id} className="pulls-pub-card">
                  <div className="pulls-pub-card-art">
                    <CardThumb item={c} width={240} />
                    {c.quantity > 1 && <span className="pulls-pub-qty">×{c.quantity}</span>}
                  </div>
                  <b>{c.name}</b>
                  <span className="small muted">{c.setName}{c.number ? ` · ${c.number}` : ""}</span>
                  <span className="pulls-pub-card-value">{c.unitValue ? cardMoney(c.unitValue) : "—"}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="small muted pulls-pub-note">Values are Near Mint market prices, updated when {o.who} last looked.</p>
        </>
      )}

      <div className="panel shared-prof-cta">
        <div>
          <b>Log your own pulls</b>
          <p className="small muted">TCG Boogie tracks what you pull, values your Pokémon cards every day and finds you deals on eBay. Free to start.</p>
        </div>
        <Link href="/" className="btn primary">See TCG Boogie</Link>
      </div>
    </div>
  );
}
