import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { BACK, FRONT, clamp, lookup, measureSide, prepare } from "@/lib/pregrade-measure";
import { log } from "@/lib/log";
import { noteClaude } from "@/lib/usage";

// Pre-grade: 2 to 4 photos of one card (front and back, each optionally with a tilted shot for the surface) ->
// a grade from 1.0 to 10.0 with subgrades for centering, corners, edges and surface.
//
// Two halves, so the number people trust most is a measurement, not an opinion:
// - Claude Opus 5.5 looks at every photo and reports where the card's outer edge and printed border sit, and scores
//   each corner, edge and surface with the defects it finds (and where they are).
// - Centering is then measured in code from the pixels (measureCentering): Claude's border lines only say where to
//   look; the exact edges are found by scanning across each border at several points for the sharpest change.
//   Measuring the border's width at each point cancels a slightly crooked photo.
// Env: ANTHROPIC_API_KEY.
const MODEL = "claude-opus-5-5";
export const pregradeReady = () => Boolean(process.env.ANTHROPIC_API_KEY);

// ---------- the Claude half ----------

const box = { type: "object", additionalProperties: false, required: ["left", "right", "top", "bottom"],
  properties: { left: { type: "number" }, right: { type: "number" }, top: { type: "number" }, bottom: { type: "number" } } };
const defect = {
  type: "object", additionalProperties: false, required: ["image", "x", "y", "where", "kind", "severity", "note"],
  properties: {
    image: { type: "integer", description: "Which photo shows it best (1-4, as numbered)" },
    x: { type: "number", description: "Pixel x of the defect in that photo" },
    y: { type: "number", description: "Pixel y of the defect in that photo" },
    where: { type: "string", description: "e.g. 'front top-left corner', 'back bottom edge', 'front surface, holo area'" },
    kind: { type: "string", enum: ["whitening", "soft corner", "ding", "chip", "fraying", "nick", "scratch", "scuff", "print line", "dent", "crease", "stain", "indent", "print defect", "other"] },
    severity: { type: "string", enum: ["minor", "moderate", "major"] },
    note: { type: "string", description: "One short sentence a collector understands" },
  },
};
const four = (desc) => ({ type: "object", additionalProperties: false, required: ["a", "b", "c", "d"], description: desc,
  properties: { a: { type: "number" }, b: { type: "number" }, c: { type: "number" }, d: { type: "number" } } });
const sideSchema = {
  type: "object", additionalProperties: false,
  required: ["card_found", "outer", "inner", "border_measurable", "corners", "edges", "surface"],
  properties: {
    card_found: { type: "boolean" },
    outer: { ...box, description: "Pixel positions of the card's own cut edges in the straight-on photo (not a sleeve or slab): left x, right x, top y, bottom y" },
    inner: { ...box, description: "Pixel positions of the inside of the printed border (where the border meets the frame or artwork): left x, right x, top y, bottom y" },
    border_measurable: { type: "boolean", description: "false for borderless/full-bleed prints where no even border exists to measure" },
    corners: four("Score 1.0-10.0 for each corner: a top-left, b top-right, c bottom-right, d bottom-left"),
    edges: four("Score 1.0-10.0 for each edge: a top, b right, c bottom, d left"),
    surface: { type: "number", description: "Score 1.0-10.0 for this side's surface" },
  },
};
const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["usable", "problem", "card_name", "slabbed", "front", "back", "defects", "photo_quality", "summary"],
  properties: {
    usable: { type: "boolean", description: "false if the photos can't support a grade (no card, wrong card on one side, far too blurry or dark, card mostly cut off)" },
    problem: { type: "string", description: "When not usable: what to fix, in one sentence. Else empty" },
    card_name: { type: "string", description: "The card's name and number if readable, e.g. 'Umbreon VMAX 215/203'" },
    slabbed: { type: "boolean", description: "true if the card is already in a grading slab" },
    front: sideSchema,
    back: sideSchema,
    defects: { type: "array", items: defect, description: "Every defect found, worst first" },
    photo_quality: { type: "string", enum: ["good", "fair", "poor"], description: "How well these photos show condition (focus, glare, lighting, resolution)" },
    summary: { type: "string", description: "Two or three plain sentences on what holds the grade back, for a collector deciding whether to send it in" },
  },
};

const PROMPT = `You are a meticulous trading card condition examiner. A collector will decide whether to pay for professional grading (PSA, CGC, BGS) based on your findings, so be exact and conservative: never assume a corner, edge or surface is clean when the photo can't show it well, and never invent defects you can't see.

Score each corner, each edge and each side's surface from 1.0 to 10.0 with one decimal, on the professional scale:
10 = flawless under magnification; 9 = one tiny flaw (a pinpoint of whitening, one faint surface line); 8 = a few minor flaws (light whitening on two or three corners, light edge wear, a light scratch); 7 = clearly visible wear on several corners or edges, minor scuffing; 6 = obvious whitening, a soft corner, visible scratches; 5 or lower = rounded corners, chipping, creases, dents, heavy scratches, stains. A crease anywhere caps that side's surface at 5.0 or lower.

Look at each corner and each edge of both sides in turn, at full zoom. Whitening on the back shows as white specks along the blue border's edge. Use the tilted photos (when given) for the surface: scratches, scuffs, print lines and dents show as lines or dull patches in the reflection; holo and foil areas scratch most. Mark every defect with its pixel position in the photo that shows it best.

For centering, give the pixel positions of the card's cut edges (outer) and of the inside of its printed border (inner) in each side's straight-on photo, as exactly as you can: code measures the precise lines from there. Pixel coordinates are on the photo as given, origin top-left.

If the card is in a slab, examine the card inside it and ignore scratches on the plastic.`;

/** Ask Claude about the photos. photos: { front, back, frontAngle?, backAngle? }, each from prepare(). */
async function examine(photos) {
  const order = [["front", "FRONT, straight-on"], ["back", "BACK, straight-on"], ["frontAngle", "FRONT, tilted to show the surface"], ["backAngle", "BACK, tilted to show the surface"]]
    .filter(([k]) => photos[k]);
  const content = [];
  order.forEach(([k, label], i) => {
    content.push({ type: "text", text: `Photo ${i + 1}: ${label} (${photos[k].width} x ${photos[k].height} px)` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: photos[k].jpeg.toString("base64") } });
  });
  content.push({ type: "text", text: PROMPT });
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 48000,
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [{ role: "user", content }],
  });
  const response = await stream.finalMessage();
  noteClaude(response); // Admin -> Usage
  if (response.stop_reason === "refusal") throw new Error("refused");
  const text = response.content.find((b) => b.type === "text")?.text || "";
  return { report: JSON.parse(text), usage: response.usage, imageKeys: order.map(([k]) => k) };
}

const one = (n) => Math.round(clamp(n, 1, 10) * 10) / 10;
const vals = (o) => [o.a, o.b, o.c, o.d].map(Number).filter(Number.isFinite);
// A grade follows the worst flaw: a subgrade is mostly its worst spot, a little of the rest.
const blend = (xs) => (xs.length ? 0.65 * Math.min(...xs) + 0.35 * (xs.reduce((s, v) => s + v, 0) / xs.length) : null);

/** Grade one card. photos: { front, back, frontAngle?, backAngle? } as Buffers. */
export async function pregradeCard(input, userId) {
  const photos = {};
  for (const k of ["front", "back", "frontAngle", "backAngle"]) if (input[k]) photos[k] = await prepare(input[k]);
  const { report: r, usage, imageKeys } = await examine(photos);
  await log("website", "info", "Pre-grade: photos examined", { photos: imageKeys.length, inputTokens: usage?.input_tokens, outputTokens: usage?.output_tokens, usable: r.usable }, userId);
  if (!r.usable || !r.front?.card_found || !r.back?.card_found) {
    return { ok: false, error: r.problem || "We couldn't see the whole card on both sides. Retake the photos with the card flat and filling most of the frame." };
  }

  // Centering: measured where the card has a border, Claude's lines otherwise (said so on the result).
  const centering = {};
  for (const side of ["front", "back"]) {
    const s = r[side];
    const m = s.border_measurable ? measureSide(photos[side], s.outer, s.inner) : null;
    if (m) centering[side] = { ...m, measured: true };
    else if (s.border_measurable) {
      const o = s.outer, i = s.inner;
      const L = i.left - o.left, R = o.right - i.right, T = i.top - o.top, B = o.bottom - i.bottom;
      if ([L, R, T, B].every((v) => v > 0)) {
        const lr = [Math.round((L / (L + R)) * 1000) / 10, Math.round((R / (L + R)) * 1000) / 10];
        const tb = [Math.round((T / (T + B)) * 1000) / 10, Math.round((B / (T + B)) * 1000) / 10];
        centering[side] = { lr, tb, worst: Math.max(...lr, ...tb) / 100, measured: false, points: [] };
      }
    }
  }
  const cf = centering.front ? lookup(FRONT, centering.front.worst) : null;
  const cb = centering.back ? lookup(BACK, centering.back.worst) : null;
  const centeringScore = cf != null || cb != null ? Math.min(cf ?? 10, cb ?? 10) : null;

  const corners = blend([...vals(r.front.corners), ...vals(r.back.corners)]);
  const edges = blend([...vals(r.front.edges), ...vals(r.back.edges)]);
  const surface = blend([Number(r.front.surface), Number(r.back.surface)].filter(Number.isFinite));
  const subs = { centering: centeringScore, corners, edges, surface };
  const parts = [[centeringScore, 0.2], [corners, 0.27], [edges, 0.23], [surface, 0.3]].filter(([v]) => v != null);
  const weight = parts.reduce((s, [, w]) => s + w, 0);
  const mean = parts.reduce((s, [v, w]) => s + v * w, 0) / weight;
  const lowest = Math.min(...parts.map(([v]) => v));
  const grade = one(Math.min(mean, lowest + 1)); // one bad area holds the whole card back, as it does at the graders

  return {
    ok: true,
    grade,
    subgrades: Object.fromEntries(Object.entries(subs).map(([k, v]) => [k, v == null ? null : one(v)])),
    centering: Object.fromEntries(Object.entries(centering).map(([k, v]) => [k, { lr: v.lr, tb: v.tb, measured: v.measured, points: v.points }])),
    detail: {
      front: { corners: r.front.corners, edges: r.front.edges, surface: one(r.front.surface), outer: r.front.outer, inner: r.front.inner },
      back: { corners: r.back.corners, edges: r.back.edges, surface: one(r.back.surface), outer: r.back.outer, inner: r.back.inner },
    },
    defects: (r.defects || []).slice(0, 30).map((d) => ({ ...d, photo: imageKeys[d.image - 1] || null })),
    photos: Object.fromEntries(Object.entries(photos).map(([k, p]) => [k, { src: `data:image/jpeg;base64,${p.jpeg.toString("base64")}`, width: p.width, height: p.height }])),
    cardName: r.card_name || "",
    slabbed: Boolean(r.slabbed),
    photoQuality: r.photo_quality,
    summary: r.summary || "",
  };
}

