import "server-only";
import { cache } from "react";
import { cardMoney, money } from "@/lib/collection";
import { kindLabel, sharedPull, totals } from "@/lib/pulls";
import { firstName } from "@/lib/showcase";

// A shared opening, read once per request (the page, its metadata and its preview image all use it).
export const loadShared = cache(async (token) => {
  const o = await sharedPull(token);
  if (!o) return null;
  const t = totals(o.cards);
  const date = new Date(`${String(o.openedOn).slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const who = firstName(o.ownerName);
  const best = o.cards[0];
  const short = (n) => String(n || "").replace(/\s*\(.*\)$/, "");
  const summary = t.cards
    ? `${t.cards} card${t.cards === 1 ? "" : "s"} worth ${money(t.value)}${best?.unitValue ? `. Best pull: ${short(best.name)} (${cardMoney(best.unitValue)})` : ""}.`
    : "No cards added yet.";
  return { ...o, count: t.cards, value: t.value, date, who, kind: kindLabel(o.productKind, o.title), summary, short };
});
