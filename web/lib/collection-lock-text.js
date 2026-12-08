// Shared by the server (lib/collection-lock.js) and the browser (the toast's Unlock button, the lock bar).
export const PIN_LENGTH = 4;
export const UNLOCK_MINUTES = 60;
export const LOCKED_MESSAGE = "Your collection is locked. Unlock it with your PIN to make changes.";

/** Opens the PIN prompt in the lock bar at the top of member pages (components/CollectionLockBar.js). */
export const UNLOCK_EVENT = "tcgb:unlock-collection";
/** Sent once the PIN is right, so "Your collection is locked" lines go away (components/LockedErr.js). */
export const UNLOCKED_EVENT = "tcgb:collection-unlocked";
// auto: opened by itself after a locked change (not a tap on Unlock), so pages without the bar stay put.
export function openUnlock(auto = false) {
  if (typeof window === "undefined") return;
  const ev = new Event(UNLOCK_EVENT, { cancelable: true });
  window.dispatchEvent(ev);
  // Pages without the bar (public set pages): go to the collection with the PIN box open.
  if (!ev.defaultPrevented && auto !== true) window.location.assign("/app/collection?unlock=1");
}
