import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

// Decks → My decks: a member's saved lists (schema saved_deck). Every read and write is scoped to one member, and
// deletes to one member and one deck. Demo mode keeps them in memory.
export const MAX_SAVED = 50;
const d = schema.savedDecks;
const g = globalThis;
const demoStore = () => (g.__tcgDemoDecks ||= { nextId: 1, rows: [] });
const isDemo = (userId) => userId === "demo" || (!db && process.env.DEMO_MODE === "1");
const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60) || "My deck";

/** The member's saved decks, newest change first. */
export async function listDecks(userId) {
  if (isDemo(userId)) return [...demoStore().rows].sort((a, b) => b.updatedAt - a.updatedAt);
  if (!db) return [];
  try { return await db.select().from(d).where(eq(d.userId, userId)).orderBy(desc(d.updatedAt)); } catch { return []; }
}

/** One saved deck, if it's the member's. */
export async function getDeck(userId, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (isDemo(userId)) return demoStore().rows.find((r) => r.id === n) || null;
  if (!db) return null;
  try { const [row] = await db.select().from(d).where(and(eq(d.userId, userId), eq(d.id, n))).limit(1); return row || null; } catch { return null; }
}

/** Save a new deck. Returns { id } or { error }. */
export async function createDeck(userId, { name, archetype, decklist }) {
  if (isDemo(userId)) {
    const s = demoStore();
    if (s.rows.length >= MAX_SAVED) return { error: `You can keep up to ${MAX_SAVED} decks. Delete one to save another.` };
    const row = { id: s.nextId++, userId, name: cleanName(name), archetype: archetype || null, decklist, createdAt: new Date(), updatedAt: new Date() };
    s.rows.push(row);
    return { id: row.id };
  }
  if (!db) return { error: "Saving isn't available right now." };
  const [{ n }] = await db.select({ n: sql`count(*)::int` }).from(d).where(eq(d.userId, userId));
  if (n >= MAX_SAVED) return { error: `You can keep up to ${MAX_SAVED} decks. Delete one to save another.` };
  const [row] = await db.insert(d).values({ userId, name: cleanName(name), archetype: archetype || null, decklist }).returning({ id: d.id });
  return { id: row.id };
}

/** Change a saved deck's name and/or list. */
export async function updateDeck(userId, id, { name, archetype, decklist }) {
  const set = { updatedAt: new Date() };
  if (name !== undefined) set.name = cleanName(name);
  if (archetype !== undefined) set.archetype = archetype || null;
  if (decklist !== undefined) set.decklist = decklist;
  if (isDemo(userId)) { const row = await getDeck(userId, id); if (row) Object.assign(row, set); return Boolean(row); }
  if (!db) return false;
  const rows = await db.update(d).set(set).where(and(eq(d.userId, userId), eq(d.id, Number(id)))).returning({ id: d.id });
  return rows.length > 0;
}

/** Delete one of the member's decks. */
export async function deleteDeck(userId, id) {
  if (isDemo(userId)) { const s = demoStore(); s.rows = s.rows.filter((r) => r.id !== Number(id)); return; }
  if (!db) return;
  await db.delete(d).where(and(eq(d.userId, userId), eq(d.id, Number(id))));
}
