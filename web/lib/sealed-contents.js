import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { matchPromos, promoNames } from "@/lib/sealed-promos";
import { setLabel } from "@/lib/sets";

// The promo cards a sealed product comes with, read from its TCGplayer listing. TCGCSV (tcgcsv.com) keeps a free daily
// copy of TCGplayer's catalog, descriptions included; its product IDs are our catalog IDs. The answer is kept in
// app_setting ("sealed_promos:<id>"), shared by everyone. New products need no setup: the first member to log one
// looks it up. Once every promo the listing names is found, the answer is kept for good (a product's contents don't
// change). New releases often go up before TCGplayer fills in the description or lists the promo cards, so until then
// it's read again: the next day when a named promo isn't listed yet, a week later when the listing names none.

const TCGCSV = "https://tcgcsv.com/tcgplayer/3"; // category 3: Pokémon
const UA = process.env.TCGCSV_USER_AGENT || "card-collection-sync/1.0";
const DAY = 86400000;
const fresh = (v) => v && Array.isArray(v.ids) && (v.complete || Date.now() - v.at < (v.names?.length ? DAY : 7 * DAY));
const GROUPS_MS = DAY;

const mem = globalThis.__tcgSealedPromos ?? (globalThis.__tcgSealedPromos = { groups: null, groupsAt: 0, products: new Map() });

async function csv(path) {
  await new Promise((w) => setTimeout(w, 120)); // TCGCSV asks for a pause between requests
  const r = await fetch(`${TCGCSV}${path}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000), cache: "no-store" });
  if (!r.ok) throw new Error(`TCGCSV ${path} answered ${r.status}`);
  return (await r.json()).results || [];
}

async function groupId(name) {
  if (!mem.groups || Date.now() - mem.groupsAt > GROUPS_MS) {
    mem.groups = new Map((await csv("/groups")).map((g) => [String(g.name).toLowerCase(), g.groupId]));
    mem.groupsAt = Date.now();
  }
  return mem.groups.get(String(name || "").toLowerCase()) ?? null;
}

const extra = (p, key) => p.extendedData?.find((e) => e.name === key)?.value ?? null;

const key = (id) => `sealed_promos:${id}`;

async function saved(id) {
  const m = mem.products.get(id);
  if (fresh(m)) return m;
  if (!db) return null;
  try {
    const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, key(id))).limit(1);
    const v = row?.value;
    if (fresh(v)) { mem.products.set(id, v); return v; }
  } catch { /* read it again */ }
  return null;
}

async function save(id, value) {
  mem.products.set(id, value);
  if (!db) return;
  await db.insert(schema.appSettings).values({ key: key(id), value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } }).catch(() => {});
}

/**
 * The promo set's card IDs that the sealed product's listing says it comes with ("1 foil promo card featuring Umbreon
 * ex"): [] when the listing names none, null when it couldn't be read (TCGCSV down, product or set not there).
 * sealed: { id, name, setName } from the catalog; promoSet: the era's promo set name ("ME: Mega Evolution Promo").
 */
export async function promosInSealed(sealed, promoSet) {
  const id = String(sealed?.id || "");
  if (!/^\d+$/.test(id) || !sealed.setName || !promoSet) return null;
  const known = await saved(id);
  if (known) return known.ids;
  try {
    const g = await groupId(sealed.setName);
    if (!g) return null;
    const product = (await csv(`/${g}/products`)).find((p) => String(p.productId) === id);
    if (!product) return null;
    const names = promoNames(extra(product, "Description") || extra(product, "CardText") || "");
    let ids = [];
    let complete = false;
    if (names.length) {
      const pg = await groupId(promoSet);
      if (!pg) return null;
      const promos = (await csv(`/${pg}/products`)).filter((p) => extra(p, "Number"))
        .map((p) => ({ id: String(p.productId), name: p.name, number: extra(p, "Number") }));
      const opts = { setName: setLabel(sealed.setName).name, sealedId: id, productName: product.name };
      ids = matchPromos(names, promos, opts);
      complete = names.every((n) => matchPromos([n], promos, opts).length > 0);
    }
    const value = { ids, names: names.map((n) => n.name), complete, at: Date.now() };
    await save(id, value);
    return ids;
  } catch {
    return null;
  }
}
