// "Never make them look for it": after a click opens a form, panel or message somewhere on the page, scroll just enough
// to show it, clear of the sticky header at the top and the phone tab bar at the bottom, and optionally put the cursor
// in its first field. Does nothing when it is already in view.

const GAP = 12;

function covers() {
  if (typeof document === "undefined") return { top: 0, bottom: 0 };
  const header = document.querySelector("header.top");
  const tabs = document.querySelector(".side nav.tabbar");
  const top = header && getComputedStyle(header).position !== "static" ? header.getBoundingClientRect().bottom : 0;
  const tabRect = tabs && getComputedStyle(tabs).position === "fixed" ? tabs.getBoundingClientRect() : null;
  const bottom = tabRect && tabRect.height ? window.innerHeight - tabRect.top : 0;
  return { top: Math.max(0, top), bottom: Math.max(0, bottom) };
}

/**
 * bringIntoView(el or ref, { focus: true | "selector", block: "nearest" | "start" })
 * Waits a frame so a just-opened element has its size, then scrolls the window. A tall element shows from its top.
 */
export function bringIntoView(target, { focus = false, block = "nearest", delay = 0 } = {}) {
  if (typeof window === "undefined") return;
  const run = () => {
    const el = target && "current" in target ? target.current : target;
    if (!el?.getBoundingClientRect) return;
    const fixed = getComputedStyle(el).position === "fixed"; // already on screen (a phone pop-up): just focus
    const { top: topCover, bottom: bottomCover } = covers();
    const r = el.getBoundingClientRect();
    const viewTop = topCover + GAP;
    const viewBottom = window.innerHeight - bottomCover - GAP;
    let dy = 0;
    if (block === "start" || r.top < viewTop || r.height > viewBottom - viewTop) dy = r.top - viewTop;
    else if (r.bottom > viewBottom) dy = r.bottom - viewBottom;
    if (fixed) dy = 0;
    if (Math.abs(dy) > 2) window.scrollBy({ top: dy, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (focus) {
      const field = typeof focus === "string" ? el.querySelector(focus)
        : el.matches?.("input, select, textarea, button, [tabindex]") ? el
        : el.querySelector("input:not([type=hidden]):not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])");
      field?.focus?.({ preventScroll: true });
    }
  };
  const later = () => requestAnimationFrame(() => requestAnimationFrame(run));
  if (delay) setTimeout(later, delay); else later();
}
