"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseList, toDecklist } from "@/lib/deck-check";
import { runCheck } from "@/lib/deck-run";
import { cardInfo, deckListById, metaArchetypes } from "@/lib/meta";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { createDeck, deleteDeck, getDeck, updateDeck } from "@/lib/saved-decks";
import { requireUser } from "@/lib/session";

const MAX_TEXT = 8000;

/** Check a deck: read the pasted list and run every check on it (lib/deck-run.js). Database reads only. */
export async function checkDeck(prev, formData) {
  const user = await requireUser("/app/decks/check");
  if (!user.plan.decks) return { error: "Decks isn't part of your plan." };
  const text = String(formData.get("list") || "").slice(0, MAX_TEXT);
  const deckId = prev?.deckId || null;
  if (!text.trim()) return { error: "Paste a deck list first.", text, deckId, deckName: prev?.deckName };
  if (!await allow("deckCheck", user.id)) return { error: SLOW_DOWN, text, deckId, deckName: prev?.deckName };
  const { cards, skipped } = parseList(text);
  if (!cards.length) return { error: "We couldn't read any cards. Each line should look like “4 Dreepy TWM 128”.", text, deckId, deckName: prev?.deckName };
  return { ...(await runCheck(user.id, cards, text, skipped)), deckId, deckName: prev?.deckName };
}

/** Save the list in the Check a deck box as a new deck, or update the saved deck it came from. */
export async function saveDeck(prev, formData) {
  return saveList(formData, false);
}
/** "Save as a new deck": a copy, leaving the saved deck it came from as it was. */
export async function saveDeckAsNew(prev, formData) {
  return saveList(formData, true);
}

async function saveList(formData, asNew) {
  const user = await requireUser("/app/decks/mine");
  if (!user.plan.decks) return { error: "Decks isn't part of your plan." };
  const text = String(formData.get("list") || "").slice(0, MAX_TEXT);
  const { cards } = parseList(text);
  if (!cards.length) return { error: "There's no list to save yet." };
  const decklist = toDecklist(cards, await cardInfo(cards));
  const name = String(formData.get("name") || "");
  const archetype = String(formData.get("archetype") || "") || null;
  const id = Number(formData.get("id")) || null;
  if (id && !asNew) {
    if (!await updateDeck(user.id, id, { name, archetype, decklist })) return { error: "That deck isn't in your decks any more." };
    revalidatePath("/app/decks/mine");
    redirect(`/app/decks/check?deck=${id}&saved=1`);
  }
  const res = await createDeck(user.id, { name, archetype, decklist });
  if (res.error) return { error: res.error };
  revalidatePath("/app/decks/mine");
  redirect(`/app/decks/check?deck=${res.id}&saved=1`);
}

/** Save a top deck's tournament list (deck page) to the member's decks. */
export async function saveTopDeck(formData) {
  const user = await requireUser("/app/decks");
  if (!user.plan.decks) redirect("/app/decks");
  const archetype = String(formData.get("archetype") || "");
  const list = await deckListById(archetype, formData.get("list"));
  if (!list) redirect(`/app/decks/${encodeURIComponent(archetype)}`);
  const name = (await metaArchetypes()).find((a) => a.archetype === archetype)?.name || "Top deck";
  const res = await createDeck(user.id, { name, archetype, decklist: list.decklist });
  if (res.error) redirect(`/app/decks/mine?full=1`);
  revalidatePath("/app/decks/mine");
  redirect(`/app/decks/check?deck=${res.id}&saved=1`);
}

/** Delete one of the member's saved decks. */
export async function removeDeck(formData) {
  const user = await requireUser("/app/decks/mine");
  const id = Number(formData.get("id"));
  if (await getDeck(user.id, id)) await deleteDeck(user.id, id);
  revalidatePath("/app/decks/mine");
  redirect("/app/decks/mine");
}

