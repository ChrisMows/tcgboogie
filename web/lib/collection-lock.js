import "server-only";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { cache } from "react";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { LOCKED_MESSAGE, PIN_LENGTH, UNLOCK_MINUTES } from "@/lib/collection-lock-text";

// Collection lock: a member can lock their collection behind a short PIN, so nobody else using their phone or computer
// (a kid, a friend at a card show) can add, edit, delete or move cards. Viewing still works.
//   - The PIN is kept hashed (scrypt with its own salt) in app_setting "collection_lock:<userId>": no new column.
//     The record: { hash, setAt } — setAt is when the PIN was set, so changing it ends every earlier unlock.
//   - Unlocking sets a signed cookie that lasts UNLOCK_MINUTES, or until the browser is closed, whichever is first.
//   - Every collection write in lib/store.js calls assertUnlocked (the backstop); the server actions check first so
//     the member gets a friendly "locked" answer instead of an error.
//   - Forgot the PIN: Settings emails a link (valid an hour) that turns the lock off.
export { LOCKED_MESSAGE, PIN_LENGTH, UNLOCK_MINUTES };
const COOKIE = "tcgb_collection_unlock";
const RESET_MINUTES = 60;

const scrypt = promisify(crypto.scrypt);
const settingKey = (userId) => `collection_lock:${userId}`;
const g = globalThis;
const demoLocks = () => (g.__tcgDemoLocks ??= new Map()); // demo mode: kept in memory
const isDemo = (userId) => userId === "demo";

/** The signing key for unlock cookies and reset links (fails closed: no key, no unlock). */
function secret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  return process.env.DEMO_MODE === "1" ? "demo-collection-lock" : null;
}
const sign = (text) => {
  const s = secret();
  return s ? crypto.createHmac("sha256", s).update(text).digest("base64url") : null;
};
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const validPin = (pin) => new RegExp(`^\\d{${PIN_LENGTH}}$`).test(String(pin ?? ""));

async function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(pin), salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

async function pinMatches(lock, pin) {
  const [kind, salt, want] = String(lock?.hash || "").split("$");
  if (kind !== "scrypt" || !salt || !want || !validPin(pin)) return false;
  const got = (await scrypt(String(pin), Buffer.from(salt, "base64url"), 32)).toString("base64url");
  return same(got, want);
}

// ---------- the stored lock ----------
async function readLock(userId) {
  if (!userId) return null;
  if (isDemo(userId)) return demoLocks().get(userId) || null;
  if (!db) return null;
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, settingKey(userId))).limit(1);
  return row?.value?.hash ? row.value : null;
}
/** The member's lock record, or null. Read once per request. */
const getLock = cache(readLock);

async function saveLock(userId, value) {
  if (isDemo(userId)) return void demoLocks().set(userId, value);
  await db.insert(schema.appSettings).values({ key: settingKey(userId), value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date() } });
}

async function removeLockRow(userId) {
  if (isDemo(userId)) return void demoLocks().delete(userId);
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, settingKey(userId))); // one member's one row
}

// ---------- unlock cookie ----------
const cookieSig = (userId, lock, exp) => sign(`collock:${userId}:${lock.setAt}:${exp}`);

async function unlockedUntil(userId, lock) {
  let value;
  try { value = (await cookies()).get(COOKIE)?.value; } catch { return null; } // outside a request: stays locked
  const [exp, sig] = String(value || "").split(".");
  const until = Number(exp);
  if (!Number.isFinite(until) || until <= Date.now()) return null;
  return same(sig, cookieSig(userId, lock, until)) ? until : null;
}

/**
 * { enabled, locked, until }: whether the member has a lock, whether it's locked right now, and when an unlock ends
 * (epoch ms, or null).
 */
export async function lockState(userId) {
  const lock = await getLock(userId);
  if (!lock) return { enabled: false, locked: false, until: null };
  const until = await unlockedUntil(userId, lock);
  return { enabled: true, locked: !until, until };
}

export async function collectionLocked(userId) {
  return (await lockState(userId)).locked;
}

export class CollectionLockedError extends Error {
  constructor() { super(LOCKED_MESSAGE); this.name = "CollectionLockedError"; this.locked = true; }
}

/** The backstop in every collection write (lib/store.js): throws while the collection is locked. */
export async function assertUnlocked(userId) {
  if (await collectionLocked(userId)) throw new CollectionLockedError();
}

/** What a server action hands back while the collection is locked (fits both the `error` and `errors._` shapes). */
export const lockedResult = () => ({ ok: false, locked: true, error: LOCKED_MESSAGE, errors: { _: LOCKED_MESSAGE } });

// ---------- changes (call only from server actions, after requireUser) ----------
async function setUnlockCookie(userId, lock) {
  const exp = Date.now() + UNLOCK_MINUTES * 60000;
  const sig = cookieSig(userId, lock, exp);
  if (!sig) return null;
  // No maxAge: a browser-session cookie, so closing the browser locks it again even inside the hour.
  (await cookies()).set(COOKIE, `${exp}.${sig}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  return exp;
}

export async function clearUnlockCookie() {
  (await cookies()).delete(COOKIE);
}

/** Turn the lock on or give it a new PIN. Locks right away (any earlier unlock stops working). */
export async function setPin(userId, pin) {
  if (!validPin(pin)) return false;
  await saveLock(userId, { hash: await hashPin(pin), setAt: Date.now() });
  await clearUnlockCookie();
  return true;
}

/** Check a PIN against the stored lock: true, false, or null when there's no lock. */
export async function checkPin(userId, pin) {
  const lock = await readLock(userId);
  if (!lock) return null;
  return pinMatches(lock, pin);
}

/** Unlock for UNLOCK_MINUTES with the right PIN. Returns the end time (ms), false for a wrong PIN, null with no lock. */
export async function unlockWithPin(userId, pin) {
  const lock = await readLock(userId);
  if (!lock) return null;
  if (!(await pinMatches(lock, pin))) return false;
  return (await setUnlockCookie(userId, lock)) || false;
}

export async function removeLock(userId) {
  await removeLockRow(userId);
  await clearUnlockCookie();
}

/** Admin → Members: does this member have a lock? (No PIN details leave this file.) */
export async function hasLock(userId) {
  return Boolean(await readLock(userId));
}

/** Admin → Members "Turn off collection lock": the member's lock row only (the admin's own browser is untouched). */
export async function removeLockFor(userId) {
  if (!(await readLock(userId))) return false;
  await removeLockRow(userId);
  return true;
}

// ---------- forgot PIN: an emailed link that turns the lock off ----------
const resetSig = (userId, lock, exp) => sign(`collock-reset:${userId}:${lock.setAt}:${exp}`);

/** A one-hour token for this member's current lock (a new PIN or a used link makes it stop working). */
export async function resetToken(userId) {
  const lock = await readLock(userId);
  if (!lock) return null;
  const exp = Date.now() + RESET_MINUTES * 60000;
  const sig = resetSig(userId, lock, exp);
  return sig ? `${exp}.${sig}` : null;
}

export async function validResetToken(userId, token) {
  const lock = await readLock(userId);
  if (!lock) return false;
  const [exp, sig] = String(token || "").split(".");
  const until = Number(exp);
  if (!Number.isFinite(until) || until <= Date.now()) return false;
  return same(sig, resetSig(userId, lock, until));
}

export const RESET_LINK_MINUTES = RESET_MINUTES;
