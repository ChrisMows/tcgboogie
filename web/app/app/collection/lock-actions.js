"use server";

import { revalidatePath } from "next/cache";
import {
  PIN_LENGTH, RESET_LINK_MINUTES, checkPin, clearUnlockCookie, removeLock, resetToken, setPin, unlockWithPin, validPin, validResetToken,
} from "@/lib/collection-lock";
import { sendLockNotice, sendResetEmail } from "@/lib/collection-lock-mail";
import { log } from "@/lib/log";
import { SLOW_DOWN, allow, limitEndsAt, refund } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

// Collection lock (lib/collection-lock.js): turn it on, unlock, lock again, change the PIN, turn it off, forgot PIN.
// Every function here works on the signed-in member only. Turning the lock off or changing the PIN, by any route,
// emails the member a heads-up (lib/collection-lock-mail.js).

const WRONG = "That PIN didn't match. Try again.";
const BAD_FORMAT = `Use ${PIN_LENGTH} digits.`;
const pinOf = (formData, name) => String(formData?.get?.(name) ?? "").trim();

function refreshAll() {
  revalidatePath("/app", "layout"); // the lock bar shows on every member page
}

/**
 * Count a PIN try; a right PIN gives it back, so unlocking every day never runs into the limit. Over the limit:
 * { error, retryAt, forgot } — the browser shows when they can try again (in their own time) and offers Forgot PIN.
 */
async function tryPin(userId, check) {
  for (const bucket of ["pinTry", "pinTryDay"]) {
    if (!(await allow(bucket, userId))) {
      const retryAt = limitEndsAt(bucket, userId);
      return { limited: { error: "Too many wrong PINs, so PIN entry is paused for now.", retryAt, forgot: true } };
    }
  }
  const result = await check();
  if (result) { await refund("pinTry", userId); await refund("pinTryDay", userId); }
  return { result };
}

/** Unlock with the PIN (useActionState). Lasts an hour, or until the browser is closed. */
export async function unlockCollectionAction(_prev, formData) {
  const user = await requireUser();
  const pin = pinOf(formData, "pin");
  if (!validPin(pin)) return { error: BAD_FORMAT };
  const { limited, result } = await tryPin(user.id, () => unlockWithPin(user.id, pin));
  if (limited) return limited;
  if (result === null) { refreshAll(); return { ok: true, until: null }; } // no lock any more
  if (!result) {
    await log("website", "warn", "Collection lock: wrong PIN", null, user.id);
    return { error: WRONG, forgot: true };
  }
  refreshAll();
  return { ok: true, until: result };
}

/** Lock again now (ends this browser's unlock). */
export async function lockNowAction() {
  await requireUser();
  await clearUnlockCookie();
  refreshAll();
  return { ok: true };
}

/** Turn the lock on, or change the PIN (needs the current one). Locks right away. */
export async function savePinAction(_prev, formData) {
  const user = await requireUser();
  const pin = pinOf(formData, "pin");
  const confirm = pinOf(formData, "confirm");
  if (!validPin(pin)) return { error: `Choose a PIN of ${PIN_LENGTH} digits.` };
  if (pin !== confirm) return { error: "The two PINs don't match." };
  const changing = formData.get("changing") === "1";
  if (changing) {
    const current = pinOf(formData, "current");
    if (!validPin(current)) return { error: `Enter your current PIN (${PIN_LENGTH} digits).` };
    const { limited, result } = await tryPin(user.id, () => checkPin(user.id, current));
    if (limited) return limited;
    if (result === false) return { error: "Your current PIN didn't match.", forgot: true };
  }
  await setPin(user.id, pin);
  await log("website", "info", changing ? "Collection lock: PIN changed" : "Collection lock turned on", null, user.id);
  if (changing) await sendLockNotice(user, "changed", "settings");
  refreshAll();
  return { ok: true, message: changing ? "PIN changed. Your collection is locked." : "Lock is on. Your collection is locked." };
}

/** Turn the lock off (needs the PIN). */
export async function removeLockAction(_prev, formData) {
  const user = await requireUser();
  const current = pinOf(formData, "current");
  if (!validPin(current)) return { error: `Enter your PIN (${PIN_LENGTH} digits).` };
  const { limited, result } = await tryPin(user.id, () => checkPin(user.id, current));
  if (limited) return limited;
  if (result === false) return { error: WRONG, forgot: true };
  await removeLock(user.id);
  await log("website", "info", "Collection lock turned off", null, user.id);
  await sendLockNotice(user, "off", "settings");
  refreshAll();
  return { ok: true, message: "Lock is off. Anyone using this account can edit your collection." };
}

/** Forgot PIN: email a link (valid an hour, any device) that turns the lock off. In demo mode the link is shown instead. */
export async function sendPinResetAction() {
  const user = await requireUser();
  if (!(await allow("pinResetEmail", user.id))) return { error: `${SLOW_DOWN} Still stuck? Email support@tcgboogie.com and we'll turn the lock off for you.` };
  const token = await resetToken(user.id);
  if (!token) return { error: "Your collection isn't locked." };
  if (user.demo) {
    return { ok: true, message: "Demo: here's the link that would be emailed.", demoLink: `/api/collection-lock/reset?t=${encodeURIComponent(token)}` };
  }
  if (!user.email) return { error: "There's no email address on your account. Email support@tcgboogie.com and we'll turn the lock off for you." };
  try {
    if (!(await sendResetEmail(user, token))) throw new Error("email isn't set up");
  } catch (e) {
    await log("website", "error", `Collection lock: couldn't email a reset link: ${e?.message || e}`, null, user.id);
    return { error: "We couldn't send the email just now. Try again in a few minutes, or email support@tcgboogie.com for help." };
  }
  await log("website", "info", "Collection lock: reset link emailed", null, user.id);
  return { ok: true, message: `We emailed a link to ${user.email}. It works for ${RESET_LINK_MINUTES} minutes, on any device. Check spam if it isn't there in a minute.` };
}

/** The emailed link's button: turns the lock off when the link is still good. */
export async function resetLockAction(_prev, formData) {
  const user = await requireUser();
  const token = String(formData.get("token") || "");
  if (!(await validResetToken(user.id, token))) {
    return { error: "That link has expired or was already used. Use Forgot PIN again for a new one (and make sure you're signed in to the same account)." };
  }
  await removeLock(user.id);
  await log("website", "info", "Collection lock turned off by emailed link", null, user.id);
  await sendLockNotice(user, "off", "link");
  refreshAll();
  return { ok: true, message: "Lock is off. Set a new PIN below whenever you like." };
}
