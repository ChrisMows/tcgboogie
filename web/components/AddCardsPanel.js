"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

// Collection page → "Add cards": the panel opens right here in the browser, at once (no trip to the server to rebuild
// the whole page). The address still says ?add=1, so a refresh or a shared link opens it too.
export const ADD_CARDS_EVENT = "tcgb:add-cards";

/** Opens (true) or closes (false) the Add cards panel on the collection page. */
export function setAddCards(open) {
  window.dispatchEvent(new CustomEvent(ADD_CARDS_EVENT, { detail: open }));
  try {
    const u = new URL(window.location.href);
    if (open) u.searchParams.set("add", "1"); else u.searchParams.delete("add");
    window.history.replaceState(window.history.state, "", u);
  } catch { /* fine */ }
}

/** Whether the panel is open, kept in step with every button that opens or closes it. */
export function useAddCardsOpen(start) {
  const [open, setOpen] = useState(start);
  useEffect(() => {
    const on = (e) => setOpen(Boolean(e.detail));
    window.addEventListener(ADD_CARDS_EVENT, on);
    return () => window.removeEventListener(ADD_CARDS_EVENT, on);
  }, []);
  return open;
}

/** The panel: the server prepares what's in it with the page; it shows when opened (the search box mounts focused). */
export default function AddCardsPanel({ startOpen = false, children }) {
  const open = useAddCardsOpen(startOpen);
  if (!open) return null;
  return (
    <div className="panel">
      <h2>Add cards</h2>
      {children}
    </div>
  );
}

/** A link elsewhere on the page ("Add a few cards" in Get set up) that opens the panel in place. */
export function AddCardsLink({ children }) {
  return (
    <Link href="/app/collection?add=1" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); setAddCards(true); }}>
      {children}
    </Link>
  );
}
