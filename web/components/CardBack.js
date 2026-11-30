/**
 * The backs of cards and slabs, for the 3D viewer: what you see when you flip a copy over.
 *
 * CardBack is the real back of the card for its game and language, one saved picture per kind of back
 * (public/card-backs): English Pokémon, and the Japanese back for Japanese cards (Korean and Chinese cards use it too,
 * as the nearest match). A game or language without a saved back gets our own TCG Boogie back. SlabBack is the slab
 * turned over: the back of the grader's label (PSA's blue band with its logo twice and a QR code; the others in their
 * label colors), the barcode and cert number, and the card's back through the case.
 */
import { gradeName, normGrade } from "@/lib/collection";

// The saved backs. Add a game here (and its picture) to give its cards a real back. Pictures are cached for a week, so
// a changed picture gets a new file name (-2, -3...) rather than replacing the old one.
const BACKS = {
  pokemon: "/card-backs/pokemon-english-2.webp",
  "pokemon-japanese": "/card-backs/pokemon-japanese-2.webp",
};
const OURS = "/card-backs/tcgboogie.webp";

/** Which back a product has: by game, and for Pokémon by language. Anything we have no back for gets ours. */
export function backFor(product) {
  const id = String(product?.id || "");
  if (id.startsWith("lcr-")) return "lorcana";
  if (id.startsWith("swu-")) return "swu";
  const lang = String(product?.language || "english").toLowerCase();
  return lang === "english" ? "pokemon" : "pokemon-japanese";
}

export function CardBack({ back }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="cb-img" src={BACKS[back] || OURS} alt="" draggable={false} onError={(e) => { if (!e.currentTarget.src.endsWith(OURS)) e.currentTarget.src = OURS; }} />;
}

// A QR-style square drawn from the cert number (the look of the code on the label; it isn't meant to be scanned).
function Qr({ seed }) {
  const n = 21;
  let h = 2166136261;
  for (const ch of String(seed || "0")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
  const finder = (x, y) => x < 8 && y < 8 || x >= n - 8 && y < 8 || x < 8 && y >= n - 8;
  const cells = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && rnd() < 0.48) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />);
  const eye = (x, y) => <g key={`e${x}${y}`}><rect x={x} y={y} width="7" height="7" /><rect x={x + 1} y={y + 1} width="5" height="5" fill="#fff" /><rect x={x + 2} y={y + 2} width="3" height="3" /></g>;
  return (
    <svg className="sb-qr" viewBox="-1 -1 23 23" aria-hidden="true">
      <rect x="-1" y="-1" width="23" height="23" fill="#fff" />
      <g fill="#111">{cells}{eye(0, 0)}{eye(n - 7, 0)}{eye(0, n - 7)}</g>
    </svg>
  );
}

/** A slab turned over: the back of the grader's label, then the card's back through the case. */
// CGC's hologram sticker: the scales of justice and CGC on a blue holographic square, with the verify address under it.
function CgcHologram() {
  return (
    <span className="sb-holo" aria-hidden="true">
      <span className="sb-holo-mark">
        <svg viewBox="0 0 24 20" className="sb-scales"><g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M12 2v16M6 18h12M4 5h16" /><path d="M4 5l-3 7h6zM20 5l-3 7h6z" /></g></svg>
        CGC
      </span>
      <small>CGCcards.com/verify</small>
    </span>
  );
}

export function SlabBack({ item, back }) {
  const g = String(item.grader || "").toLowerCase();
  const seed = item.certNumber || `${item.grader}${item.grade}${item.name}`;
  // CGC's back is one label (white, or gold for a Pristine 10): the hologram on the left, the QR code beside it, no barcode strip.
  const pristine = /pristine/i.test(normGrade(item.grader, item.grade));
  if (item.grader === "CGC") return (
    <div className="slab slab-cgc slab-rear" aria-label={`Back of the ${gradeName(item.grader, item.grade)} slab`}>
      <div className="slab-case">
        <div className={`sb-label sb-cgc ${pristine ? "sb-pristine" : ""}`}><CgcHologram /><Qr seed={seed} /></div>
        <div className="slab-window"><div className="sb-card"><CardBack back={back} /></div></div>
      </div>
    </div>
  );
  return (
    <div className={`slab slab-${g} slab-rear`} aria-label={`Back of the ${gradeName(item.grader, item.grade)} slab`}>
      <div className="slab-case">
        <div className="sb-label">
          <div className="sb-band">
            <span className="sb-logo">{item.grader}</span>
            {item.grader === "PSA" && <span className="sb-logo sb-shield">PSA</span>}
            <Qr seed={seed} />
          </div>
          <div className="sb-strip">
            <span className="slab-barcode" />
            <span className="sb-cert">{item.certNumber ? String(item.certNumber).slice(0, 20) : ""}</span>
          </div>
        </div>
        <div className="slab-window"><div className="sb-card"><CardBack back={back} /></div></div>
      </div>
    </div>
  );
}
