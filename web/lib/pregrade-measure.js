import sharp from "sharp";

// Pre-grade measuring (lib/pregrade.js): photos at Claude's size, and centering measured from the pixels.
// No server-only imports, so scripts/pregrade-centering-test.mjs can check it on a made-up card.

// Claude 4.7+ sees images up to 2576 px on the long edge and 4784 visual tokens (28x28 px each). Photos are resized to
// exactly the size it would use, so the pixel coordinates it returns match our copy with no conversion.
const MAX_EDGE = 2576, MAX_TOKENS = 4784;
function claudeSize(width, height) {
  const fits = (w, h) => Math.ceil(w / 28) * 28 <= MAX_EDGE && Math.ceil(h / 28) * 28 <= MAX_EDGE && Math.ceil(w / 28) * Math.ceil(h / 28) <= MAX_TOKENS;
  if (fits(width, height)) return [width, height];
  if (height > width) { const [h, w] = claudeSize(height, width); return [w, h]; }
  const aspect = width / height;
  let lo = 1, hi = width;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (fits(mid, Math.max(Math.round(mid / aspect), 1))) lo = mid; else hi = mid; }
  return [lo, Math.max(Math.round(lo / aspect), 1)];
}

/** One photo, upright (EXIF), at Claude's size: { jpeg (Buffer), gray (Uint8Array), width, height }. */
export async function prepare(buffer) {
  const upright = sharp(buffer, { failOn: "none" }).rotate();
  const meta = await upright.clone().metadata();
  const [ow, oh] = (meta.orientation || 1) >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
  if (!ow || !oh) throw new Error("not an image");
  const [width, height] = claudeSize(ow, oh);
  const sized = upright.resize(width, height, { fit: "fill" });
  const jpeg = await sized.clone().jpeg({ quality: 92 }).toBuffer();
  const gray = await sized.clone().greyscale().raw().toBuffer();
  return { jpeg, gray: new Uint8Array(gray), width, height };
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/**
 * Where the sharpest light/dark change sits near `guess` along a line across the border. axis "x" scans along a row
 * (for left/right borders), "y" along a column. Averaged over a strip `band` px thick; sub-pixel by fitting a parabola
 * to the peak. Returns null when there's no clear edge.
 */
function snapEdge(img, axis, guess, at, reach, band = 6) {
  const { gray, width, height } = img;
  const len = axis === "x" ? width : height;
  const lo = Math.round(clamp(guess - reach, 2, len - 3)), hi = Math.round(clamp(guess + reach, 2, len - 3));
  if (hi - lo < 4) return null;
  const val = (p, q) => (axis === "x" ? gray[clamp(q, 0, height - 1) * width + p] : gray[p * width + clamp(q, 0, width - 1)]);
  const profile = [];
  for (let p = lo - 1; p <= hi + 1; p++) {
    let s = 0;
    for (let q = at - band; q <= at + band; q++) s += val(p, q);
    profile.push(s / (2 * band + 1));
  }
  let best = -1, bestG = 0, sum = 0;
  const grad = [];
  for (let i = 1; i < profile.length - 1; i++) { const g = Math.abs(profile[i + 1] - profile[i - 1]) / 2; grad.push(g); sum += g; }
  grad.forEach((g, i) => { if (g > bestG) { bestG = g; best = i; } });
  const mean = sum / grad.length;
  if (best < 0 || bestG < 6 || bestG < mean * 2.5) return null; // no edge that stands out
  const l = grad[best - 1] ?? bestG, r = grad[best + 1] ?? bestG;
  const denom = l - 2 * bestG + r;
  const shift = denom ? clamp((l - r) / (2 * denom), -0.5, 0.5) : 0;
  return lo + best + shift;
}

/**
 * Centering of one side from its straight-on photo: the border's width on each side, measured at 5 points along it
 * and taken as the median. Returns { lr: [left%, right%], tb: [top%, bottom%], worst, measured, points } or null.
 */
export function measureSide(img, outer, inner) {
  if (!outer || !inner) return null;
  const cw = outer.right - outer.left, ch = outer.bottom - outer.top;
  if (!(cw > 100 && ch > 100)) return null;
  const reach = (n) => Math.max(4, n * 0.025);
  const widths = { left: [], right: [], top: [], bottom: [] };
  const lines = [];
  for (const f of [0.25, 0.375, 0.5, 0.625, 0.75]) {
    const y = Math.round(outer.top + ch * f), x = Math.round(outer.left + cw * f);
    for (const [side, axis, at, o, i, r] of [
      ["left", "x", y, outer.left, inner.left, reach(cw)], ["right", "x", y, outer.right, inner.right, reach(cw)],
      ["top", "y", x, outer.top, inner.top, reach(ch)], ["bottom", "y", x, outer.bottom, inner.bottom, reach(ch)],
    ]) {
      // The inner line is searched no further than halfway to the outer one, so the two can't snap to the same edge.
      const so = snapEdge(img, axis, o, at, r);
      const si = snapEdge(img, axis, i, at, Math.min(r, Math.abs(i - o) / 2));
      if (so == null || si == null) continue;
      const w = Math.abs(si - so);
      if (w < 2) continue;
      widths[side].push(w);
      lines.push({ side, axis, at, outer: so, inner: si });
    }
  }
  const W = Object.fromEntries(Object.entries(widths).map(([k, v]) => [k, v.length >= 3 ? median(v) : null]));
  if (Object.values(W).some((v) => v == null)) return null;
  const pct = (a, b) => [Math.round((a / (a + b)) * 1000) / 10, Math.round((b / (a + b)) * 1000) / 10];
  const lr = pct(W.left, W.right), tb = pct(W.top, W.bottom);
  return { lr, tb, worst: Math.max(...lr, ...tb) / 100, points: lines };
}

// Worst-side share of the border -> centering score, following the professional limits (PSA 10 needs 55/45 or better on
// the front and 75/25 on the back), with steps in between so it reads to one decimal.
export const FRONT = [[0.5, 10], [0.53, 10], [0.55, 9.5], [0.6, 9], [0.65, 8], [0.7, 7], [0.8, 6], [0.85, 5], [0.9, 3], [0.97, 1]];
export const BACK = [[0.5, 10], [0.65, 10], [0.75, 9.5], [0.85, 9], [0.9, 8], [0.95, 6], [0.98, 3], [1, 1]];
export function lookup(table, s) {
  if (s <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i - 1], [x2, y2] = table[i];
    if (s <= x2) return y1 + ((s - x1) / (x2 - x1)) * (y2 - y1);
  }
  return table[table.length - 1][1];
}

