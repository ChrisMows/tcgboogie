/**
 * A card or sealed product picture at card proportions, with a tidy placeholder when there's no image. Graded copies
 * show slabbed: the card inside a clear case under the grader's label (PSA, BGS, CGC, SGC, TAG) with its grade, so a
 * raw copy and a graded copy of the same card look different side by side.
 */
import CardPicture from "@/components/CardPicture";
import { gradeName, normGrade } from "@/lib/collection";

export default function CardThumb({ item, width = 64, className = "" }) {
  const style = { width, minWidth: width };
  if (item?.kind === "graded" && item.grader) return <Slab item={item} style={style} className={className} />;
  const placeholder = <Placeholder item={item} width={width} style={style} className={className} />;
  if (item?.sealedPromo && item.kind !== "graded") return <Sealed item={item} style={style} className={className} />;
  return <CardPicture className={`thumb ${className}`} style={style} src={item?.image} alt="" fallback={placeholder} />;
}

/**
 * A promo still in its sealed pack: the card a little inset inside clear film, with a soft sheen and the crimped seals
 * at the top and bottom. Same size as a loose card, so tiles line up.
 */
function Sealed({ item, style, className }) {
  return (
    <div className={`thumb sealed-wrap ${className}`} style={style} title="Sealed promo" aria-label="Promo card, still sealed">
      <CardPicture className="sealed-card" src={item.image} alt="" fallback={<Placeholder item={item} width={Number(style.width) || 64} style={{}} className="sealed-card" />} />
      <span className="sealed-film" aria-hidden="true" />
      <span className="sealed-crimp top" aria-hidden="true" />
      <span className="sealed-crimp bottom" aria-hidden="true" />
    </div>
  );
}

function Placeholder({ item, width, style, className = "" }) {
  return (
    <div className={`thumb thumb-ph ${item?.type === "sealed" || item?.productType === "sealed" ? "sealed" : ""} ${className}`} style={style} aria-hidden="true">
      {width >= 40 && <span className="ph-num">{item?.number ? `#${item.number.split("/")[0].replace(/^0+(?=\d)/, "")}` :item?.productType === "sealed" || item?.type === "sealed" ? "Sealed" : ""}</span>}
      {width >= 90 && <span className="ph-name">{item?.name?.replace(/\s*\(.*\)$/, "")}</span>}
    </div>
  );
}

// The short condition each grader prints next to the number. Half grades take the whole grade's words plus "+".
const WORDS = {
  PSA: { 10: "GEM MT", 9: "MINT", 8: "NM-MT", 7: "NM", 6: "EX-MT", 5: "EX", 4: "VG-EX", 3: "VG", 2: "GOOD", 1.5: "FR", 1: "PR" },
  BGS: { 10: "PRISTINE", 9.5: "GEM MINT", 9: "MINT", 8: "NM-MT", 7: "NM", 6: "EX-MT", 5: "EX", 4: "VG-EX", 3: "VG", 2: "GOOD", 1: "POOR" },
  CGC: { 10: "GEM MINT", 9.5: "MINT+", 9: "MINT", 8: "NM/MINT", 7: "NM", 6: "EX/NM", 5: "EX", 4: "VG/EX", 3: "VG", 2: "GOOD", 1: "POOR" },
  SGC: { 10: "GEM MINT", 9.5: "MINT+", 9: "MINT", 8: "NM/MT", 7: "NM", 6: "EX/NM", 5: "EX", 4: "VG/EX", 3: "VG", 2: "GOOD", 1: "POOR" },
  TAG: { 10: "GEM MINT", 9: "MINT", 8: "NM-MT", 7: "NM", 6: "EX-MT", 5: "EX", 4: "VG-EX", 3: "VG", 2: "GOOD", 1: "POOR" },
};
export function gradeWords(grader, grade) {
  if (/pristine|black label/i.test(String(grade))) return "PRISTINE";
  const n = Number(String(grade).replace(/[^\d.]/g, ""));
  const table = WORDS[grader] || WORDS.PSA;
  if (table[n]) return table[n];
  return table[Math.floor(n)] ? `${table[Math.floor(n)]}+` : "";
}

// The strip across the top of each company's label (their name as it reads on the slab, no logos).
const BAND = { CGC: "CERTIFIED GUARANTY CO.", BGS: "BECKETT GRADING", SGC: "SGC GRADING", TAG: "TAG GRADING" };

/**
 * A graded copy in its slab, drawn in each grading company's style: the clear case with its silver rails, the black
 * insert the card sits on, and the company's label (PSA's red-framed white label with the mark at the bottom; CGC's
 * banded white label, cream and black-and-gold for Pristine 10; BGS silver, gold for 9.5 and 10, black and gold for the
 * Black Label 10; SGC black;
 * TAG). Slabs are taller than cards, so it's drawn a little narrower to stand the same height as a raw card next to it.
 */
function Slab({ item, style, className }) {
  const exact = normGrade(item.grader, item.grade); // however the grade was written
  const grade = exact.replace(" Pristine", "").replace(" Black Label", "");
  const pristine = /pristine/i.test(exact);
  const blackLabel = item.grader === "BGS" && /black label/i.test(exact);
  // The special labels: black and gold for CGC Pristine 10 and Beckett's Black Label 10; gold for BGS 10 and 9.5.
  const tier = (item.grader === "CGC" && pristine) || blackLabel ? "slab-black"
    : item.grader === "BGS" && Number(grade) >= 9.5 ? "slab-gold" : "";
  const w = typeof style.width === "number" ? Math.round(style.width * 0.82) : style.width;
  return (
    <div className={`slab slab-${String(item.grader).toLowerCase()} ${tier} ${className}`} style={{ width: w, minWidth: w }}
      title={gradeName(item.grader, item.grade)} aria-label={`${gradeName(item.grader, item.grade)} slab`}>
      <div className="slab-case">
        <div className="slab-label">
          {BAND[item.grader] && <div className="slab-band"><b>{item.grader}</b><span>{BAND[item.grader]}</span></div>}
          <div className="slab-body">
            <div className="slab-left">
              <span className="slab-words">{gradeWords(item.grader, item.grade)}</span>
              <span className="slab-barcode" />
              {/* The member's cert number, where the grader prints it: under the barcode. */}
              {item.certNumber && <span className="slab-cert">{String(item.certNumber).slice(0, 20)}</span>}
            </div>
            <div className="slab-score">{tier === "slab-black" && <small>{blackLabel ? "BLACK LABEL" : "PRISTINE"}</small>}<b>{grade}</b></div>
          </div>
          {item.grader === "PSA" && <span className="slab-mark">PSA</span>}
        </div>
        <div className="slab-window">
          <CardPicture src={item.image} alt="" fallback={<span className="slab-noimg">
            {item.number ? `#${String(item.number).split("/")[0]}` : String(item.name || "").replace(/\s*\(.*\)$/, "").replace(/\s+-\s+\S+$/, "")}</span>} />
        </div>
      </div>
    </div>
  );
}
