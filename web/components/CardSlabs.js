"use client";

import { useEffect, useRef, useState } from "react";
import CardThumb from "@/components/CardThumb";
import CardViewer3D from "@/components/CardViewer3D";
import { gradeName, printingShort } from "@/lib/collection";
import { backFor } from "@/components/CardBack";

/**
 * A card's picture: the raw card, plus each slab of it you own (with its cert number), swipeable. It opens on your most
 * valuable copy (`mine` comes most valuable first): that slab, or the raw card if your best copy is raw. Tap any of
 * them to hold it in 3D. Without slabs it's just the raw card, with nothing to swipe. A printing with its own picture
 * (a Reverse Holo with its set stamp: product.printingImages, lib/card-images.js) is a slide of its own, right after
 * the main one, and slabs of that printing use its picture. A promo you keep sealed in its pack shows wrapped
 * (CardThumb's sealed look), one slide per printing, and the page opens on it unless your best copy is a slab.
 */
export default function CardSlabs({ product, mine = [] }) {
  const owned = mine.filter((it) => it.list === "owned" || !it.list);
  const printings = Object.keys(product.prices || {});
  const main = printings[0] || null;
  const pics = Object.fromEntries(Object.entries(product.printingImages || {}).filter(([k]) => printings.includes(k) && k !== main));
  const imageOf = (printing) => pics[printing] || product.image;
  const slabs = owned.filter((it) => it.kind === "graded" && it.grader).slice(0, 6).map((it) => ({
    key: `own-${it.id}`, label: `Your ${gradeName(it.grader, it.grade)}${pics[it.printing] ? ` ${printingShort(it.printing)}` : ""}`, image: imageOf(it.printing),
    item: { kind: "graded", grader: it.grader, grade: it.grade, certNumber: it.certNumber, image: imageOf(it.printing), name: product.name, number: product.number },
  }));
  // Sealed promos: one wrapped slide per printing you keep sealed.
  const sealedPrintings = [...new Set(owned.filter((it) => it.sealedPromo && it.kind !== "graded").map((it) => it.printing || main))];
  const sealed = sealedPrintings.map((pr) => ({
    key: `sealed-${pr}`, label: `Your sealed promo${pics[pr] ? ` ${printingShort(pr)}` : ""}`, image: imageOf(pr),
    item: { kind: "raw", sealedPromo: true, image: imageOf(pr), name: product.name, number: product.number },
  }));
  const ownsRaw = (printing) => owned.some((it) => it.kind !== "graded" && !it.sealedPromo && (it.printing || main) === printing);
  const own = Object.keys(pics);
  // With printing pictures, the main slide is named for its printing ("Normal"); without, "Raw" as before.
  const mainOwned = own.length ? ownsRaw(main) : owned.some((it) => it.kind !== "graded" && !it.sealedPromo);
  const mainName = own.length ? printingShort(main) : null;
  const slides = [
    { key: "raw", image: product.image, label: mainOwned ? (mainName ? `Your ${mainName}` : "Your raw card") : mainName || "Raw" },
    ...own.map((k) => ({ key: `printing-${k}`, image: pics[k], label: ownsRaw(k) ? `Your ${printingShort(k)}` : printingShort(k) })),
    ...sealed,
    ...slabs,
  ];
  // Your most valuable copy first: its slab if it's graded, else its printing's picture (else the raw card).
  const best = owned[0];
  // A sealed promo opens wrapped (your most valuable sealed one), unless your best copy is a slab.
  const bestSealed = owned.find((it) => it.sealedPromo && it.kind !== "graded");
  const start = best?.kind === "graded" ? Math.max(0, slides.findIndex((s) => s.key === `own-${best.id}`))
    : bestSealed ? Math.max(0, slides.findIndex((s) => s.key === `sealed-${bestSealed.printing || main}`))
    : best && pics[best.printing] ? Math.max(0, slides.findIndex((s) => s.key === `printing-${best.printing}`)) : 0;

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
    if (s.key === "raw" || s.key.startsWith("printing-")) {
      const item = { ...product, image: s.image };
      const name = s.key === "raw" ? product.name : `${product.name}, ${s.label.replace(/^Your /, "")}`;
      return s.image ? <CardViewer3D image={s.image} name={name} back={back}><CardThumb item={item} width={260} /></CardViewer3D> : <CardThumb item={item} width={260} />;
    }
    if (s.key.startsWith("sealed-")) {
      return s.image ? <CardViewer3D image={s.image} name={`${product.name}, ${s.label.replace(/^Your /, "")}`} back={back}><CardThumb item={s.item} width={260} /></CardViewer3D> : <CardThumb item={s.item} width={260} />;
    }
    return <CardViewer3D image={s.image} name={`${product.name}, ${s.label.replace(/^Your /, "")}`} slab={s.item} back={back}><CardThumb item={s.item} width={260} /></CardViewer3D>;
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
