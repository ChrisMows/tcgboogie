import Link from "next/link";
import CardThumb from "@/components/CardThumb";
import { money } from "@/lib/collection";

const FIRST = 10; // the rest fold away (a set can have 50+ sealed products, cases included)

/**
 * A set's sealed products (booster boxes, ETBs, collections, tins...) as rows with TCGplayer's market price, for the
 * public set page and the collection's set page. owned: product IDs the member owns; hrefFor: where a row opens.
 */
export default function SetSealed({ items, owned = new Set(), hrefFor }) {
  const row = (p) => (
    <Link key={p.id} href={hrefFor(p.id)} className="sealed-row">
      <CardThumb item={p} width={52} />
      <span className="sealed-name"><b>{p.name}</b>{owned.has(p.id) && <span className="badge good">You own it</span>}</span>
      <b>{p.prices?.market ? money(p.prices.market) : "—"}</b>
    </Link>
  );
  return (
    <div className="sealed-list">
      {items.slice(0, FIRST).map(row)}
      {items.length > FIRST && (
        <details className="sealed-more">
          <summary className="btn ghost sm">Show {items.length - FIRST} more</summary>
          <div className="sealed-list">{items.slice(FIRST).map(row)}</div>
        </details>
      )}
    </div>
  );
}
