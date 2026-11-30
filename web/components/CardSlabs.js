"use client";

import { useRef, useState } from "react";
import CardThumb from "@/components/CardThumb";
import CardViewer3D from "@/components/CardViewer3D";
import { gradeName } from "@/lib/collection";

// Slabs to try the card in, after any you own: each grader's top label.
const SHOWCASE = [["PSA", "10"], ["CGC", "10"], ["BGS", "9.5"], ["SGC", "10"], ["TAG", "10"]];

/**
 * A card's picture you can swipe through: the raw card first (tap it to hold it in 3D), then your own slabs of it
 * with their cert numbers, then how it would look in each grader's slab. Swipe on phones; arrows and dots on desktop.
 */
export default function CardSlabs({ product, mine = [] }) {
  const own = mine.filter((it) => it.kind === "graded" && it.grader).slice(0, 3)
    .map((it) => ({ key: `own-${it.id}`, label: `Your ${gradeName(it.grader, it.grade)}`, item: { kind: "graded", grader: it.grader, grade: it.grade, certNumber: it.certNumber, image: product.image, name: product.name, number: product.number } }));
  const shown = new Set(own.map((s) => `${s.item.grader} ${s.item.grade}`));
  const slides = [
    { key: "raw", label: "Raw" },
    ...own,
    ...SHOWCASE.filter(([g, gr]) => !shown.has(`${g} ${gr}`)).map(([g, gr]) => ({ key: `${g}-${gr}`, label: gradeName(g, gr), item: { kind: "graded", grader: g, grade: gr, image: product.image, name: product.name, number: product.number } })),
  ];
  const [at, setAt] = useState(0);
  const track = useRef(null);
  const go = (i) => { const t = track.current; if (t) t.scrollTo({ left: Math.max(0, Math.min(slides.length - 1, i)) * t.clientWidth, behavior: "smooth" }); };
  const onScroll = () => { const t = track.current; if (t && t.clientWidth) setAt(Math.round(t.scrollLeft / t.clientWidth)); };

  return (
    <div className="cs">
      <div className="cs-track" ref={track} onScroll={onScroll} aria-label="The card raw and in slabs: swipe to see each">
        {slides.map((s, i) => (
          <div key={s.key} className="cs-slide" aria-hidden={i !== at}>
            {s.key === "raw"
              ? (product.image ? <CardViewer3D image={product.image} name={product.name}><CardThumb item={product} width={260} /></CardViewer3D> : <CardThumb item={product} width={260} />)
              : <CardThumb item={s.item} width={260} />}
          </div>
        ))}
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
