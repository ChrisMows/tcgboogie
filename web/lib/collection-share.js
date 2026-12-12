import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { loadPictures, pictureFor, printingKey } from "@/lib/card-images";
import { gradeName, itemLabel, marketValue, unitValue } from "@/lib/collection";
import { cardSearchQuery, ebaySearch } from "@/lib/ebay-link";
import { itemRangeChanges, loadProducts, rangeChanges } from "@/lib/portfolio";
import { firstName } from "@/lib/showcase";
import * as store from "@/lib/store";
import { gradeWords } from "@/components/CardThumb";

// Collection for sale: a private link (/binder/<token>) to a member's whole collection or one binder, for a buyer to
// flip through like a real binder and check every card's value (app/binder/[token]). Only what a buyer needs: the
// owner's first name, the cards, today's values and where they come from, links to check them, and the seller's
// asking price and note. Never what they paid, their own notes or their email.

const t = schema.collectionShares;
const g = globalThis;
const demoShares = () => (g.__tcgDemoShares ||= { nextId: 1, rows: [] });
const isDemo = (userId) => userId === "demo" || (!db && process.env.DEMO_MODE === "1");
const newToken = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 8);
const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n) || null;

/** The member's sale links, one per binder (binderId null = the whole collection). */
export async function listShares(userId) {
  if (isDemo(userId)) return demoShares().rows.filter((r) => r.userId === userId);
  if (!db) return [];
  return db.select().from(t).where(eq(t.userId, userId));
}

/** The seller's settings, cleaned: { title, askingPrice, askingPct, note, showValues }. */
export function cleanShare(input = {}) {
  const price = Number(String(input.askingPrice ?? "").replace(/[$,\s]/g, ""));
  const pct = Math.round(Number(input.askingPct));
  const byPct = input.askingMode === "pct";
  return {
    title: clip(input.title, 60),
    askingPrice: !byPct && Number.isFinite(price) && price > 0 && price <= 10_000_000 ? Math.round(price * 100) / 100 : null,
    askingPct: byPct && Number.isFinite(pct) && pct >= 1 && pct <= 200 ? pct : null,
    note: clip(input.note, 500),
    showValues: input.showValues !== false,
  };
}

/**
 * Switch on (or update) the sale link for the whole collection (binderId null) or one of the member's binders.
 * Returns the row, or null when the binder isn't theirs.
 */
export async function saveShare(userId, binderId, input) {
  const bid = binderId === null || binderId === undefined || binderId === "" || binderId === "all" ? null : Number(binderId);
  if (bid !== null && !(await store.listBinders(userId)).some((b) => b.id === bid)) return null;
  const fields = cleanShare(input);
  if (isDemo(userId)) {
    const d = demoShares();
    let row = d.rows.find((r) => r.userId === userId && (r.binderId ?? null) === bid);
    if (row) Object.assign(row, fields);
    else { row = { id: d.nextId++, userId, binderId: bid, token: newToken(), views: 0, createdAt: new Date(), ...fields }; d.rows.push(row); }
    return row;
  }
  const scope = bid === null ? isNull(t.binderId) : eq(t.binderId, bid);
  const [existing] = await db.select().from(t).where(and(eq(t.userId, userId), scope)).limit(1);
  if (existing) {
    const [row] = await db.update(t).set(fields).where(and(eq(t.userId, userId), eq(t.id, existing.id))).returning();
    return row;
  }
  const [row] = await db.insert(t).values({ userId, binderId: bid, token: newToken(), ...fields }).returning();
  return row;
}

/** Switch a sale link off: the link stops working at once (scoped to the member and the one link). */
export async function stopShare(userId, id) {
  if (isDemo(userId)) { const d = demoShares(); d.rows = d.rows.filter((r) => !(r.userId === userId && r.id === Number(id))); return; }
  if (!db) return;
  await db.delete(t).where(and(eq(t.userId, userId), eq(t.id, Number(id))));
}

/** One more look from someone other than the seller. */
export async function countView(share) {
  if (isDemo(share.userId)) { share.views = (share.views || 0) + 1; return; }
  if (!db) return;
  await db.update(t).set({ views: sql`${t.views} + 1` }).where(eq(t.id, share.id)).catch(() => {});
}

async function findShare(token) {
  if (!/^[a-f0-9]{24,64}$/.test(String(token || ""))) return null;
  if (!db || process.env.DEMO_MODE === "1") {
    const row = demoShares().rows.find((r) => r.token === token);
    if (row) return { share: row, ownerName: "Demo Collector" };
    if (!db) return null;
  }
  const [row] = await db.select({ share: t, ownerName: schema.users.name }).from(t)
    .innerJoin(schema.users, eq(schema.users.id, t.userId)).where(eq(t.token, token)).limit(1);
  return row || null;
}

// Where a grader lets anyone look a cert number up (others show the number only).
const CERT_LOOKUP = {
  PSA: (n) => `https://www.psacard.com/cert/${encodeURIComponent(n)}`,
  CGC: (n) => `https://www.cgccards.com/certlookup/${encodeURIComponent(n)}/`,
};

/** "PSA 10" + "GEM MT", "Raw" + "NM", "Sealed promo", "Sealed": the Grade / Condition column. */
function gradeCell(it) {
  if (it.kind === "graded") return { main: gradeName(it.grader, it.grade), sub: gradeWords(it.grader, it.grade) || null, graded: true };
  if (it.kind === "sealed") return { main: "Sealed", sub: null };
  if (it.sealedPromo) return { main: "Sealed promo", sub: it.printing || null };
  return { main: itemLabel(it), sub: null };
}

/**
 * A shared collection for its public page: { share, owner, title, binderName, rows, cards, value, asking, updated },
 * or null when the link is off or wrong. Read only: saved prices of any age, no live price lookups (a public page
 * mustn't spend price-service credits), nothing written but the view count (by the page).
 */
export async function loadSharedCollection(token) {
  const found = await findShare(token);
  if (!found) return null;
  const { share } = found;
  const owner = firstName(found.ownerName);
  const [items, binders] = await Promise.all([store.listItems(share.userId), store.listBinders(share.userId)]);
  const binder = share.binderId ? binders.find((b) => b.id === share.binderId) : null;
  if (share.binderId && !binder) return null;
  const owned = items.filter((it) => it.list === "owned" && (!binder || it.binderId === binder.id));
  const products = await loadProducts(owned.map((it) => it.productId), 0);
  await loadPictures();
  const hist = await store.itemHistories(owned.filter((it) => it.kind === "graded").map((it) => it.id)).catch(() => ({}));

  const rows = owned.map((it) => {
    const p = products[it.productId];
    const mv = p ? marketValue(p, it) : null;
    const value = mv ?? unitValue(it);
    const changes = it.kind === "graded" ? itemRangeChanges(hist[it.id], value) : rangeChanges(p);
    const sealedProduct = it.kind === "sealed" || it.productType === "sealed";
    const grade = it.kind === "graded" ? ` ${it.grader} ${it.grade}` : "";
    const query = sealedProduct ? it.name : `${cardSearchQuery({ name: it.name, number: it.number || " ", setName: it.setName, language: p?.language })}${grade}`.trim();
    const cert = it.kind === "graded" && it.certNumber ? String(it.certNumber) : null;
    return {
      id: it.id, productId: it.productId, name: it.name, setName: it.setName || null, number: it.number || null,
      image: (it.printing && pictureFor(printingKey(it.productId, it.printing))) || pictureFor(it.productId) || it.image || p?.image || null,
      kind: it.kind, productType: it.productType, printing: it.printing || null, condition: it.condition || null,
      grader: it.grader || null, grade: it.grade || null, certNumber: cert, sealedPromo: Boolean(it.sealedPromo),
      quantity: it.quantity, value, own: mv === null && it.customValue !== null && it.customValue !== undefined && it.unitValue == null,
      change30: changes?.[30] ?? null, cell: gradeCell(it),
      links: {
        ebaySold: ebaySearch(query, { sold: true, sealed: sealedProduct, source: "shared-binder" }),
        tcgplayer: it.tcgplayerUrl || p?.tcgplayerUrl || null,
        cert: cert && CERT_LOOKUP[it.grader] ? CERT_LOOKUP[it.grader](cert) : null,
      },
    };
  }).sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name));

  const cards = rows.reduce((n, r) => n + r.quantity, 0);
  const value = Math.round(rows.reduce((v, r) => v + (r.value ?? 0) * r.quantity, 0) * 100) / 100;
  const asking = share.askingPrice ?? (share.askingPct ? Math.round(value * share.askingPct) / 100 : null);
  const updated = owned.reduce((d, it) => (it.valueUpdatedAt && (!d || new Date(it.valueUpdatedAt) > d) ? new Date(it.valueUpdatedAt) : d), null);
  const title = share.title || (binder ? binder.name : `${owner}'s Collection`);
  return { share, owner, title, binderName: binder?.name || null, rows, cards, value, asking, updated: updated ? updated.toISOString() : null };
}
