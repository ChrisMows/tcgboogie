/**
 * The backs of cards and slabs, for the 3D viewer: what you see when you flip a copy over.
 *
 * CardBack draws the back of the card for its game: Pokémon (blue border for English, gold border with two logos and
 * the corner orbs for Japanese, Korean and Chinese cards), Lorcana, Star Wars Unlimited, or our own back for anything
 * else. SlabBack is the slab turned over: the back of the grader's label (PSA's blue band with its logo twice and a QR
 * code; the others in their label colors), the barcode and cert number, and the card's back through the case.
 */
import { gradeName } from "@/lib/collection";

/** Which back a product has: by game, and for Pokémon whether it's an English back or an Asian (gold) one. */
export function backFor(product) {
  const id = String(product?.id || "");
  if (id.startsWith("lcr-")) return "lorcana";
  if (id.startsWith("swu-")) return "swu";
  const lang = String(product?.language || "").toLowerCase();
  return lang && lang !== "english" ? "pokemon-asia" : "pokemon";
}

export function CardBack({ back = "pokemon" }) {
  if (back === "lorcana") return <LorcanaBack />;
  if (back === "swu") return <SwuBack />;
  if (back === "pokemon" || back === "pokemon-asia") return <PokemonBack asia={back === "pokemon-asia"} />;
  return (
    <div className="cb-ours">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="cv-back-logo" src="/brand/card.webp" alt="" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="cv-back-word" src="/brand/wordmark.webp" alt="TCG Boogie" draggable={false} />
    </div>
  );
}

function Wordmark({ x, y, size = 9, rotate = 0 }) {
  return (
    <text x={x} y={y} transform={rotate ? `rotate(${rotate} ${x} ${y})` : undefined} textAnchor="middle" fontSize={size} fontWeight="900"
      fontFamily="'Arial Black', 'Helvetica Neue', Arial, sans-serif" fill="#ffcb05" stroke="#2a5cab" strokeWidth={size * 0.12} paintOrder="stroke"
      letterSpacing="-0.3">Pokémon</text>
  );
}

function PokemonBack({ asia }) {
  const orb = (cx, cy, c) => <circle cx={cx} cy={cy} r="3.2" fill={`url(#cb-orb-${c})`} />;
  return (
    <svg className="cb-svg" viewBox="0 0 63 88" preserveAspectRatio="none" aria-label="Pokémon card back">
      <defs>
        <radialGradient id="cb-swirl" cx="50%" cy="52%" r="70%">
          <stop offset="0" stopColor="#f3f6ff" /><stop offset="0.18" stopColor="#9fb7ff" /><stop offset="0.45" stopColor="#3b5fc9" /><stop offset="1" stopColor="#14235e" />
        </radialGradient>
        <radialGradient id="cb-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <filter id="cb-soft"><feGaussianBlur stdDeviation="3" /></filter>
        {["g", "y", "r", "p", "b", "o"].map((k) => {
          const c = { g: "#5fbf6a", y: "#f2d64b", r: "#d9453b", p: "#a77fd6", b: "#4a8fe0", o: "#c97a45" }[k];
          return <radialGradient key={k} id={`cb-orb-${k}`} cx="35%" cy="35%" r="70%"><stop offset="0" stopColor="#fff" /><stop offset="0.5" stopColor={c} /><stop offset="1" stopColor="#333" /></radialGradient>;
        })}
      </defs>
      <rect width="63" height="88" rx="3" fill={asia ? "#c9a43a" : "#1f4ea3"} />
      <rect x="3.2" y="3.2" width="56.6" height="81.6" rx="1.6" fill="url(#cb-swirl)" />
      {/* the color bursts around the ball */}
      <g filter="url(#cb-soft)"><ellipse cx="22" cy="58" rx="10" ry="6" fill="#ff6fb5" opacity="0.45" />
      <ellipse cx="44" cy="40" rx="9" ry="6" fill="#6fffd2" opacity="0.3" />
      <ellipse cx="40" cy="60" rx="8" ry="5" fill="#ffe36f" opacity="0.4" /></g>
      <circle cx="31.5" cy="47" r="18" fill="url(#cb-glow)" opacity="0.55" />
      {/* the Poké Ball */}
      <g transform="translate(31.5 47)">
        <circle r="11" fill="#f4f4f4" />
        <path d="M -11 0 A 11 11 0 0 1 11 0 Z" fill="#d8352a" />
        <rect x="-11" y="-1.1" width="22" height="2.2" fill="#222" />
        <circle r="3.4" fill="#222" /><circle r="2.3" fill="#f4f4f4" /><circle r="1.2" fill="#ddd" />
        <circle r="11" fill="none" stroke="#222" strokeWidth="0.9" />
      </g>
      {asia ? (
        <>
          <Wordmark x={31.5} y={24} size={9.5} />
          <Wordmark x={31.5} y={70} size={9.5} rotate={180} />
          {orb(10, 10, "g")}{orb(53, 10, "y")}{orb(10, 47, "r")}{orb(53, 47, "p")}{orb(10, 78, "b")}{orb(53, 78, "o")}
        </>
      ) : (
        <>
          <Wordmark x={29} y={19} size={8.5} rotate={-10} />
          <path d="M 6 80 Q 31 66 57 80" stroke="#8fb1ff" strokeWidth="0.8" fill="none" opacity="0.6" />
        </>
      )}
    </svg>
  );
}

function LorcanaBack() {
  return (
    <svg className="cb-svg" viewBox="0 0 63 88" preserveAspectRatio="none" aria-label="Lorcana card back">
      <defs>
        <radialGradient id="cb-lor" cx="50%" cy="45%" r="70%"><stop offset="0" stopColor="#5b3b78" /><stop offset="0.6" stopColor="#2b1a3d" /><stop offset="1" stopColor="#120b1c" /></radialGradient>
        <linearGradient id="cb-gold" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#f6dc8c" /><stop offset="0.5" stopColor="#c69a3e" /><stop offset="1" stopColor="#f1d27a" /></linearGradient>
      </defs>
      <rect width="63" height="88" rx="3" fill="#1b1027" />
      <rect x="2.6" y="2.6" width="57.8" height="82.8" rx="2" fill="url(#cb-lor)" stroke="url(#cb-gold)" strokeWidth="0.8" />
      <rect x="5" y="5" width="53" height="78" rx="1.5" fill="none" stroke="url(#cb-gold)" strokeWidth="0.35" />
      <circle cx="31.5" cy="40" r="16" fill="none" stroke="url(#cb-gold)" strokeWidth="1.2" />
      <circle cx="31.5" cy="40" r="12.5" fill="none" stroke="url(#cb-gold)" strokeWidth="0.4" />
      <path d="M 31.5 27 L 35 40 L 31.5 53 L 28 40 Z" fill="url(#cb-gold)" opacity="0.85" />
      <path d="M 18.5 40 L 31.5 36.5 L 44.5 40 L 31.5 43.5 Z" fill="url(#cb-gold)" opacity="0.6" />
      <text x="31.5" y="70" textAnchor="middle" fontSize="7" fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fill="url(#cb-gold)">Lorcana</text>
    </svg>
  );
}

function SwuBack() {
  return (
    <svg className="cb-svg" viewBox="0 0 63 88" preserveAspectRatio="none" aria-label="Star Wars Unlimited card back">
      <defs>
        <radialGradient id="cb-swu" cx="50%" cy="45%" r="75%"><stop offset="0" stopColor="#2a4a7a" /><stop offset="0.55" stopColor="#0d1a30" /><stop offset="1" stopColor="#04070d" /></radialGradient>
      </defs>
      <rect width="63" height="88" rx="3" fill="#05080e" />
      <rect x="2.4" y="2.4" width="58.2" height="83.2" rx="2" fill="url(#cb-swu)" stroke="#5a7fb8" strokeWidth="0.5" />
      {[...Array(40)].map((_, i) => <circle key={i} cx={(i * 37) % 59 + 2} cy={(i * 53) % 84 + 2} r={i % 5 ? 0.18 : 0.32} fill="#fff" opacity={0.4 + (i % 3) * 0.2} />)}
      <circle cx="31.5" cy="40" r="13" fill="none" stroke="#8fb4ea" strokeWidth="0.6" opacity="0.8" />
      <text x="31.5" y="38" textAnchor="middle" fontSize="6" fontWeight="900" fontFamily="Arial, sans-serif" fill="#e8eef8" letterSpacing="0.4">STAR</text>
      <text x="31.5" y="45" textAnchor="middle" fontSize="6" fontWeight="900" fontFamily="Arial, sans-serif" fill="#e8eef8" letterSpacing="0.4">WARS</text>
      <text x="31.5" y="70" textAnchor="middle" fontSize="3.6" fontWeight="700" fontFamily="Arial, sans-serif" fill="#8fb4ea" letterSpacing="0.9">UNLIMITED</text>
    </svg>
  );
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
export function SlabBack({ item, back }) {
  const g = String(item.grader || "").toLowerCase();
  return (
    <div className={`slab slab-${g} slab-rear`} aria-label={`Back of the ${gradeName(item.grader, item.grade)} slab`}>
      <div className="slab-case">
        <div className="sb-label">
          <div className="sb-band">
            <span className="sb-logo">{item.grader}</span>
            {item.grader === "PSA" && <span className="sb-logo sb-shield">PSA</span>}
            <Qr seed={item.certNumber || `${item.grader}${item.grade}${item.name}`} />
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
