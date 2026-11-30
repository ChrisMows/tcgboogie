"use client";

import { useEffect, useRef, useState } from "react";
import CardThumb from "@/components/CardThumb";
import CardViewer3D from "@/components/CardViewer3D";
import { gradeName } from "@/lib/collection";
import { backFor } from "@/components/CardBack";

/**
 * A card's picture: the raw card, plus each slab of it you own (with its cert number), swipeable. It opens on your most
 * valuable copy (`mine` comes most valuable first): that slab, or the raw card if your best copy is raw. Tap any of
 * them to hold it in 3D. Without slabs it's just the raw card, with nothing to swipe.
 */
export default function CardSlabs({ product, mine = [] }) {
  const owned = mine.filter((it) => it.list === "owned" || !it.list);
  const slabs = owned.filter((it) => it.kind === "graded" && it.grader).slice(0, 6).map((it) => ({
    key: `own-${it.id}`, label: `Your ${gradeName(it.grader, it.grade)}`,
    item: { kind: "graded", grader: it.grader, grade: it.grade, certNumber: it.certNumber, image: product.image, name: product.name, number: product.number },
  }));
  const ownsRaw = owned.some((it) => it.kind !== "graded");
  const slides = [{ key: "raw", label: ownsRaw ? "Your raw card" : "Raw" }, ...slabs];
  // Your most valuable copy first: its slab if it's graded, else the raw card.
  const best = owned[0];
  const start = best?.kind === "graded" ? Math.max(0, slides.findIndex((s) => s.key === `own-${best.id}`)) : 0;

  const [at, setAt] = useState(start);
  const track = useRef(null);
  useEffect(() => {
    const t = track.current;
    if (t && start) t.scrollTo({ left: start * t.clientWidth, behavior: "instant" });
  }, [start]);
  const go = (i) => { const t = track.current; if (t) t.scrollTo({ left: Math.max(0, Math.min(slides.length - 1, i)) * t.clientWidth, behavior: "smooth" }); };
  const onScroll = () => { const t = track.current; if (t && t.clientWidth) setAt(Math.round(t.scrollLeft / t.clientWidth)); };

  const back = backFor(product);
  const face = (s) => {
    if (s.key === "raw") return product.image
      ? <CardViewer3D image={product.image} name={product.name} back={back}><CardThumb item={product} width={260} /></CardViewer3D>
      : <CardThumb item={product} width={260} />;
    return <CardViewer3D image={product.image} name={`${product.name}, ${s.label.replace(/^Your /, "")}`} slab={s.item} back={back}><CardThumb item={s.item} width={260} /></CardViewer3D>;
  };

  if (slides.length === 1) return <div className="cs">{face(slides[0])}</div>;
  return (
    <div className="cs">
      <div className="cs-track" ref={track} onScroll={onScroll} aria-label="Your copies of this card: swipe to see each">
        {slides.map((s, i) => <div key={s.key} className="cs-slide" aria-hidden={i !== at}>{face(s)}</div>)}
      </div>
      <div className="cs-foot">
        <button type="button" className="cs-arrow" aria-label="Previous" disabled={at === 0} onClick={() => go(at - 1)}>‹</button>
        <div className="cs-mid">
          <span className="cs-label">{slides[at]?.label}</span>
          <span className="cs-dots">
            {slides.map((s, i) => <button key={s.key} type="button" className={i === at ? "on" : ""} aria-label={s.label} onClick={() => go(i)} />)}
          </span>
        </div>
        <button type="button" className="cs-arrow" aria-label="Next" disabled={at === slides.length - 1} onClick={() => go(at + 1)}>›</button>
      </div>
    </div>
  );
}
