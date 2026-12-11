import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { log } from "@/lib/log";
import { setLabel } from "@/lib/sets";

// Missing card pictures. TCGplayer (where card pictures come from) has no photo for some cards, often Japanese
// variants. A member who sees an empty slab taps "Missing picture?" on the card page and we:
//   1. look the card up on TCGdex (free card-image library: English by name + number + set, Japanese by set code +
//      number). An exact match is used at once, for that card everywhere, for every member (card_image table).
//   2. otherwise (nothing found, or only the regular version of a variant like "Master Ball Pattern") put it in
//      Admin -> Requests and DM the admin on Discord, who can paste a picture link there.
// A printing's own picture (a Reverse Holo with its set stamp, which TCGplayer and TCGdex don't have) is a card_image
// row keyed "<product ID>::<printing>" ("84432::Reverse Holofoil"): products carry them as printingImages, shown when
// that printing is picked or owned. An admin adds one on the card page (a link, or an uploaded photo kept in the row
// as a data: URL and served by /api/card-picture), or from a member's "No Reverse Holo photo?" request.
const { cardImages, cardRequests, users, accounts } = schema;
const SITE = (process.env.AUTH_URL || "https://tcgboogie.com").replace(/\/$/, "");
const TCGDEX = "https://api.tcgdex.net/v2";
const g = globalThis;
g.__tcgCardImages ??= { at: 0, map: new Map() };

export const PRINTING_KEY = "::";
/** The card_image key of a printing's own picture: "84432::Reverse Holofoil". */
export const printingKey = (productId, printing) => `${productId}${PRINTING_KEY}${printing}`;
/** Where an uploaded photo (a data: URL in its row) is served from; v changes when it's replaced. */
const servedAt = (key, at) => `/api/card-picture?k=${encodeURIComponent(key)}&v=${new Date(at).getTime().toString(36)}`;

/**
 * Every saved picture, read at most every 5 minutes (a handful of rows). Uploaded photos aren't read here, only their
 * address, so a page never carries one inline.
 */
// The local preview (no database): one printing picture to try it with.
const DEMO_PICTURES = [["84432::Reverse Holofoil", "/cards/corphish-ex-deoxys-057-reverse-holo.webp"]];

export async function loadPictures() {
  if (!db) { if (!g.__tcgCardImages.map.size) g.__tcgCardImages.map = new Map(DEMO_PICTURES); return g.__tcgCardImages.map; }
  if (Date.now() - g.__tcgCardImages.at < 5 * 60000) return g.__tcgCardImages.map;
  try {
    const rows = await db.select({
      productId: cardImages.productId, createdAt: cardImages.createdAt,
      image: sql`case when ${cardImages.image} like 'data:%' then null else ${cardImages.image} end`,
    }).from(cardImages);
    g.__tcgCardImages = { at: Date.now(), map: new Map(rows.map((r) => [r.productId, r.image || servedAt(r.productId, r.createdAt)])) };
  } catch { g.__tcgCardImages.at = Date.now(); /* table not there yet: no saved pictures */ }
  return g.__tcgCardImages.map;
}

/** An uploaded photo's bytes and type, for /api/card-picture, or null. */
export async function uploadedPicture(key) {
  if (!db || !key) return null;
  const [row] = await db.select({ image: cardImages.image }).from(cardImages).where(eq(cardImages.productId, String(key))).limit(1);
  const m = String(row?.image || "").match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  return m ? { type: m[1], bytes: Buffer.from(m[2], "base64") } : null;
}

/** A card's printing pictures, { "Reverse Holofoil": url } (call loadPictures() first). */
export function printingPictures(productId) {
  const head = `${productId}${PRINTING_KEY}`;
  const out = {};
  for (const [k, url] of g.__tcgCardImages.map) if (k.startsWith(head)) out[k.slice(head.length)] = url;
  return out;
}

/** Products with their printing pictures (printingImages), for search results. */
export async function withPrintingPictures(list) {
  await loadPictures();
  return list.map((p) => {
    if (!p?.id || p.type !== "card") return p;
    const pics = printingPictures(p.id);
    return Object.keys(pics).length ? { ...p, printingImages: pics } : p;
  });
}

/** The saved picture for a product, if any (call loadPictures() first). */
export const pictureFor = (productId) => g.__tcgCardImages.map.get(String(productId)) || null;

/** A product with its saved picture in place of TCGplayer's (which is missing when there's a saved one), and its printings'. */
export async function withPicture(p) {
  if (!p?.id) return p;
  const img = (await loadPictures()).get(String(p.id));
  const pics = p.type === "card" ? printingPictures(String(p.id)) : {};
  return { ...p, ...(img ? { image: img } : {}), ...(Object.keys(pics).length ? { printingImages: pics } : {}) };
}

/** Does this address really serve a picture? (TCGplayer answers 403 for a missing one.) */
export async function pictureLoads(url) {
  if (!url) return false;
  if (url.startsWith("/")) return true; // one of ours (public/cards)
  try {
    const r = await fetch(url, { method: "GET", headers: { Range: "bytes=0-1023" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    return (r.ok || r.status === 206) && /^image\//.test(r.headers.get("content-type") || "");
  } catch { return false; }
}

const tcgdex = async (path) => {
  try {
    const r = await fetch(`${TCGDEX}${path}`, { signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};
const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const localOf = (number) => String(number || "").split("/")[0].trim();
const noZeros = (n) => n.replace(/^0+(?=\d)/, "");
// "Zorua (Master Ball Pattern)" -> base "Zorua", variant "Master Ball Pattern". Plain printings aren't variants.
function splitName(name) {
  const m = String(name || "").match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  return m ? { base: m[1], variant: m[2] } : { base: String(name || ""), variant: null };
}

/**
 * Find a picture for a product on TCGdex. Returns { image, exact, where } or null. exact is false when only the
 * regular version of a variant was found (same art, different foil pattern): not used without an admin.
 */
export async function findPicture(p) {
  const { base, variant } = splitName(p.name);
  const local = localOf(p.number);
  if (!local) return null;
  let hit = null;
  if ((p.language || "english") === "japanese") {
    const code = setLabel(p.setName).code || String(p.setName || "").split(":")[0].trim();
    for (const id of [...new Set([`${code}-${local}`, `${code}-${noZeros(local)}`])]) {
      const c = code && (await tcgdex(`/ja/cards/${encodeURIComponent(id)}`));
      if (c?.image) { hit = { image: c.image, where: `TCGdex ${c.id}` }; break; }
    }
  } else {
    const list = (await tcgdex(`/en/cards?name=${encodeURIComponent(base)}`)) || [];
    const same = list.filter((c) => c.image && norm(c.name) === norm(base) && noZeros(c.localId) === noZeros(local)).slice(0, 8);
    // The same set by name: an exact match wins over a partial one ("Base Set" must not take "Base Set 2").
    const setWanted = norm(setLabel(p.setName).name);
    const sets = [];
    for (const c of same) {
      const full = await tcgdex(`/en/cards/${encodeURIComponent(c.id)}`);
      if (full?.set?.name) sets.push({ c, name: full.set.name, n: norm(full.set.name) });
    }
    const pick = sets.find((s) => s.n === setWanted)
      || (sets.filter((s) => setWanted.includes(s.n) || s.n.includes(setWanted)).length === 1 ? sets.find((s) => setWanted.includes(s.n) || s.n.includes(setWanted)) : null);
    if (setWanted && pick) hit = { image: pick.c.image, where: `TCGdex ${pick.c.id} (${pick.name})` };
  }
  if (!hit) return null;
  const image = `${hit.image}/high.webp`;
  if (!(await pictureLoads(image))) return null;
  return { image, exact: !variant || /^(holo(foil)?|normal|reverse holo(foil)?|1st edition)$/i.test(variant), where: hit.where };
}

/** Save a picture for a product (everywhere, every member). */
export async function savePicture(productId, image, { source, note = null, by = null }) {
  await db.insert(cardImages).values({ productId: String(productId), image, source, note, createdBy: by })
    .onConflictDoUpdate({ target: cardImages.productId, set: { image, source, note, createdBy: by, createdAt: new Date() } });
  g.__tcgCardImages.at = 0; // read again on the next page
}

/** The admin's Discord user ID (an admin who connected Discord), for a DM from BoogieBot. */
async function adminDiscordId() {
  const admins = String(process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!admins.length || !process.env.DISCORD_BOT_TOKEN) return null;
  const rows = await db.select({ email: users.email, id: accounts.providerAccountId }).from(accounts)
    .innerJoin(users, eq(users.id, accounts.userId)).where(eq(accounts.provider, "discord"));
  return rows.find((r) => admins.includes(String(r.email || "").toLowerCase()))?.id || null;
}

/**
 * A member's "Missing picture?" on a card page. Returns { status, message }:
 *   fixed    - found on TCGdex and saved; the page shows it after a refresh
 *   ok       - the picture loads for us (a hiccup on their side)
 *   queued   - couldn't be fixed automatically; it's in Admin -> Requests and the admin got a DM
 *   already  - someone reported it already and it's waiting for the admin
 */
export async function reportMissingPicture(user, p) {
  const productId = String(p.id);
  const pageUrl = `${SITE}/app/cards/${encodeURIComponent(productId)}${p.language === "japanese" ? "?lang=japanese" : ""}`;
  const saved = (await loadPictures()).get(productId);
  if (saved && (await pictureLoads(saved.startsWith("/") ? `${SITE}${saved}` : saved))) {
    return { status: "ok", message: "This card has a picture now. Refresh the page to see it." };
  }
  if (!saved && p.image && (await pictureLoads(p.image))) {
    return { status: "ok", message: "The picture loads for us. Refresh the page; if it's still blank, it may be your connection or an ad blocker." };
  }

  const found = await findPicture(p).catch(() => null);
  if (found?.exact) {
    await savePicture(productId, found.image, { source: "tcgdex", note: found.where, by: user.id });
    await log("website", "info", `Missing picture fixed automatically: ${p.name} (${productId}) from ${found.where}`, { image: found.image }, user.id);
    return { status: "fixed", message: "Found it! We added the picture for this card. Refresh the page to see it." };
  }

  // Already waiting for the admin? Don't ask twice.
  const waiting = (await db.select({ id: cardRequests.id, card: cardRequests.card }).from(cardRequests)
    .where(and(eq(cardRequests.kind, "picture"), eq(cardRequests.productId, productId), eq(cardRequests.status, "pending")))).some((r) => !r.card?.printing);
  if (waiting) return { status: "already", message: "Thanks! This one's already on our list, and we'll add a picture soon." };

  const reason = found ? `TCGdex only has the regular version (${found.where}), not "${splitName(p.name).variant}"` : "No picture on TCGplayer or TCGdex";
  await db.insert(cardRequests).values({ userId: user.id, kind: "picture", query: `${p.name}${p.number ? ` ${p.number}` : ""}`, link: pageUrl,
    status: "pending", productId, language: p.language || "english", reason, card: { name: p.name, setName: p.setName || null, number: p.number || null, suggestion: found?.image || null } });
  await log("website", "info", `Missing picture reported: ${p.name} (${productId}). ${reason}`, null, user.id);
  try {
    const id = await adminDiscordId();
    if (id) {
      const { sendDiscordDM } = await import("@/lib/notify");
      await sendDiscordDM(id, {
        title: `📷 Missing picture: ${p.name}`,
        description: `${[p.setName, p.number && `#${p.number}`, p.language === "japanese" && "Japanese"].filter(Boolean).join(" · ")}\n${reason}.\nAdd one in Admin → Requests → Pictures (paste an image link).${found ? `\nThe regular version, if that's close enough: ${found.image}` : ""}`,
        url: `${SITE}/app/admin?tab=requests&kind=picture`,
      });
    }
  } catch (e) { await log("website", "warn", `Couldn't DM the admin about a missing picture: ${e.message}`); }
  return { status: "queued", message: "Thanks! We couldn't find this one automatically, so we've asked a person to add it. It usually takes a day or two." };
}

/** Admin -> Requests: set a picture from a link (checked first) and close the request. Returns an error or null. */
export async function setPictureFromRequest(admin, requestId, image) {
  const url = String(image || "").trim();
  if (!/^https:\/\/\S+$/.test(url)) return "Paste a picture link that starts with https://";
  if (!(await pictureLoads(url))) return "That link didn't load as a picture. Open it in a new tab, right-click the image, and copy the image address.";
  const [req] = await db.select().from(cardRequests).where(eq(cardRequests.id, Number(requestId))).limit(1);
  if (!req?.productId) return "That request is gone.";
  const printing = req.card?.printing || null;
  await savePicture(printing ? printingKey(req.productId, printing) : req.productId, url, { source: "admin", note: `Request ${req.id}`, by: admin.email });
  const same = await db.select({ id: cardRequests.id, card: cardRequests.card }).from(cardRequests)
    .where(and(eq(cardRequests.kind, "picture"), eq(cardRequests.productId, req.productId), eq(cardRequests.status, "pending")));
  for (const r of same.filter((r) => (r.card?.printing || null) === printing)) {
    await db.update(cardRequests).set({ status: "added", reason: `Picture added by ${admin.email}`, reviewedBy: admin.email, reviewedAt: new Date() })
      .where(eq(cardRequests.id, r.id));
  }
  return null;
}

const MAX_UPLOAD = 600 * 1024; // an uploaded photo, after the browser shrinks it (lib/shrink-image.js)
/**
 * Admin, on a card page: a printing's own picture, from a link or an uploaded photo ({ type, base64 }). Closes that
 * printing's waiting requests. Returns an error message or null.
 */
export async function savePrintingPicture(admin, product, printing, { link = "", upload = null } = {}) {
  if (!product?.id || product.type !== "card") return "That card is gone.";
  if (!Object.keys(product.prices || {}).includes(printing)) return "This card doesn't come in that printing.";
  let image = String(link || "").trim();
  if (upload?.base64) {
    if (!/^image\/(jpeg|png|webp)$/.test(upload.type || "")) return "Upload a JPEG, PNG or WebP photo.";
    if (upload.base64.length * 0.75 > MAX_UPLOAD) return "That photo is too big. Crop it closer to the card and try again.";
    image = `data:${upload.type};base64,${upload.base64}`;
  } else {
    if (!/^https:\/\/\S+$/.test(image)) return "Paste a picture link that starts with https://, or upload a photo.";
    if (!(await pictureLoads(image))) return "That link didn't load as a picture. Open it in a new tab, right-click the image, and copy the image address.";
  }
  await savePicture(printingKey(product.id, printing), image, { source: "admin", note: `${printing} picture`, by: admin.email });
  const waiting = await db.select({ id: cardRequests.id, card: cardRequests.card }).from(cardRequests)
    .where(and(eq(cardRequests.kind, "picture"), eq(cardRequests.productId, String(product.id)), eq(cardRequests.status, "pending")));
  for (const r of waiting.filter((r) => r.card?.printing === printing)) {
    await db.update(cardRequests).set({ status: "added", reason: `Picture added by ${admin.email}`, reviewedBy: admin.email, reviewedAt: new Date() })
      .where(eq(cardRequests.id, r.id));
  }
  await log("website", "info", `${printing} picture added for ${product.name} (${product.id})`, { upload: Boolean(upload?.base64) }, admin.id);
  return null;
}

/** Admin: take a printing's own picture away (the card shows its regular picture for that printing again). */
export async function removePrintingPicture(productId, printing) {
  await db.delete(cardImages).where(eq(cardImages.productId, printingKey(productId, printing)));
  g.__tcgCardImages.at = 0;
}

/**
 * A member's "No Reverse Holo photo?" on a card page: put it in Admin -> Requests (once) and DM the admin. TCGdex has
 * one picture per card, so there's nothing to look up. Returns { status, message } like reportMissingPicture.
 */
export async function reportMissingPrintingPicture(user, p, printing) {
  const productId = String(p.id);
  await loadPictures();
  if (printingPictures(productId)[printing]) return { status: "ok", message: `This card has a ${printing} picture now. Refresh the page to see it.` };
  const waiting = (await db.select({ id: cardRequests.id, card: cardRequests.card }).from(cardRequests)
    .where(and(eq(cardRequests.kind, "picture"), eq(cardRequests.productId, productId), eq(cardRequests.status, "pending")))).some((r) => r.card?.printing === printing);
  if (waiting) return { status: "already", message: "Thanks! This one's already on our list, and we'll add a picture soon." };
  const pageUrl = `${SITE}/app/cards/${encodeURIComponent(productId)}${p.language === "japanese" ? "?lang=japanese" : ""}`;
  const reason = `No ${printing} picture (TCGplayer and TCGdex only have the regular card)`;
  await db.insert(cardRequests).values({ userId: user.id, kind: "picture", query: `${p.name}${p.number ? ` ${p.number}` : ""} · ${printing}`, link: pageUrl,
    status: "pending", productId, language: p.language || "english", reason, card: { name: p.name, setName: p.setName || null, number: p.number || null, printing } });
  await log("website", "info", `Missing ${printing} picture reported: ${p.name} (${productId})`, null, user.id);
  try {
    const id = await adminDiscordId();
    if (id) {
      const { sendDiscordDM } = await import("@/lib/notify");
      await sendDiscordDM(id, {
        title: `📷 Missing ${printing} picture: ${p.name}`,
        description: `${[p.setName, p.number && `#${p.number}`].filter(Boolean).join(" · ")}\nAdd one on the card page (Admin: printing pictures) or in Admin → Requests → Pictures.`,
        url: pageUrl,
      });
    }
  } catch (e) { await log("website", "warn", `Couldn't DM the admin about a missing ${printing} picture: ${e.message}`); }
  return { status: "queued", message: `Thanks! We've asked a person to add a ${printing} picture. It usually takes a day or two.` };
}
