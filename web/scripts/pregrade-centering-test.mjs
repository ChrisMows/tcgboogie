// Checks the pre-grade centering measurement (lib/pregrade-measure.js) on made-up cards with known centering:
// a card drawn with set border widths, photographed slightly crooked, with rough guesses like Claude's.
// Run from web/: node scripts/pregrade-centering-test.mjs
import sharp from "sharp";
import { measureSide, prepare } from "../lib/pregrade-measure.js";

const W = 1260, H = 1760; // card, in the "photo"
const CW = 2400, CH = 3000; // photo

async function photo({ left, right, top, bottom, angle, bg = "#34404c", border = "#e9c84a", art = "#6d3b2e" }) {
  const x0 = (CW - W) / 2, y0 = (CH - H) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}">
    <rect width="100%" height="100%" fill="${bg}"/>
    <rect x="${x0}" y="${y0}" width="${W}" height="${H}" rx="36" fill="${border}"/>
    <rect x="${x0 + left}" y="${y0 + top}" width="${W - left - right}" height="${H - top - bottom}" fill="${art}"/>
    ${Array.from({ length: 30 }, (_, i) => `<line x1="${x0 + left + 20}" y1="${y0 + top + 40 + i * 50}" x2="${x0 + W - right - 20}" y2="${y0 + top + 60 + i * 50}" stroke="#a0603a" stroke-width="6"/>`).join("")}
  </svg>`;
  let img = sharp(Buffer.from(svg)).rotate(angle, { background: bg });
  const buf = await img.jpeg({ quality: 90 }).toBuffer();
  return { buf, x0, y0 };
}

const cases = [
  { name: "60/40 left-right, 50/50 top-bottom, 1.5° crooked", left: 72, right: 48, top: 60, bottom: 60, angle: 1.5 },
  { name: "55/45 both ways, straight", left: 66, right: 54, top: 66, bottom: 54, angle: 0 },
  { name: "70/30 top-bottom, -1° crooked", left: 60, right: 60, top: 84, bottom: 36, angle: -1 },
];
let fails = 0;
for (const c of cases) {
  const { buf, x0, y0 } = await photo(c);
  const img = await prepare(buf);
  const meta = await sharp(buf).metadata();
  const sx = img.width / meta.width, sy = img.height / meta.height;
  const ox = (meta.width - CW) / 2, oy = (meta.height - CH) / 2; // rotation grows the canvas
  const jitter = () => (Math.random() - 0.5) * 16; // Claude's guesses are a few pixels out
  const outer = { left: (x0 + ox) * sx + jitter(), right: (x0 + ox + W) * sx + jitter(), top: (y0 + oy) * sy + jitter(), bottom: (y0 + oy + H) * sy + jitter() };
  const inner = { left: (x0 + ox + c.left) * sx + jitter(), right: (x0 + ox + W - c.right) * sx + jitter(), top: (y0 + oy + c.top) * sy + jitter(), bottom: (y0 + oy + H - c.bottom) * sy + jitter() };
  const m = measureSide(img, outer, inner);
  const want = { lr: [100 * c.left / (c.left + c.right), 100 * c.right / (c.left + c.right)], tb: [100 * c.top / (c.top + c.bottom), 100 * c.bottom / (c.top + c.bottom)] };
  const err = m ? Math.max(Math.abs(m.lr[0] - want.lr[0]), Math.abs(m.tb[0] - want.tb[0])) : null;
  const ok = err != null && err <= 1.5;
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${c.name}: measured ${m ? `${m.lr.join("/")} L/R, ${m.tb.join("/")} T/B (${m.points.length} points)` : "nothing"}; off by ${err?.toFixed(2) ?? "-"} points (photo ${img.width}x${img.height})`);
}
process.exit(fails ? 1 : 0);
