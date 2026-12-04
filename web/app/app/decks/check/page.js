import Link from "next/link";
import DeckCheck from "@/components/DeckCheck";
import { parseList, toPtcgl } from "@/lib/deck-check";
import { runCheck } from "@/lib/deck-run";
import { getDeck } from "@/lib/saved-decks";
import { requireUser } from "@/lib/session";
import { DecksOff } from "../parts";

export const metadata = { title: "Check a deck | Decks" };

/**
 * Check a deck: paste a list for legality, opening odds, the closest top decks, swaps from your own cards, what you
 * own and the cost to finish. ?deck=<id> opens one of the member's saved decks (My decks) already checked.
 */
export default async function CheckDeckPage({ searchParams }) {
  const sp = await searchParams;
  const user = await requireUser("/app/decks/check");
  if (!user.plan.decks) return <DecksOff />;
  const deck = sp?.deck ? await getDeck(user.id, sp.deck) : null;
  let initial = null;
  if (deck) {
    const text = toPtcgl(deck.decklist);
    initial = { ...(await runCheck(user.id, parseList(text).cards, text)), deckId: deck.id, deckName: deck.name };
  }
  return (
    <>
      <p className="crumbs"><Link href="/app/decks">Decks</Link> / {deck ? <><Link href="/app/decks/mine">My decks</Link> / {deck.name}</> : "Check a deck"}</p>
      <div className="page-head">
        <div>
          <h1>{deck ? deck.name : "Check a deck"}</h1>
          <p>{deck
            ? "Your saved deck, checked against today's tournament results and your collection. Edit the list and check it again, then save your changes."
            : "Paste a list to see if it's legal in Standard, its opening odds, how it compares with the decks winning tournaments, and what you'd need to build it."}</p>
        </div>
        <Link href="/app/decks/mine" className="btn">My decks</Link>
      </div>
      {sp?.saved && deck && <p className="notice good">Saved to My decks.</p>}
      <DeckCheck key={deck?.id || "new"} initial={initial} />
    </>
  );
}
