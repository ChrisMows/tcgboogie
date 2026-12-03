import Link from "next/link";
import DeckCheck from "@/components/DeckCheck";
import { requireUser } from "@/lib/session";
import { DecksOff } from "../parts";

export const metadata = { title: "Check a deck | Decks" };

/** Check a deck: paste a list for legality, opening odds, the closest top decks, what you own and the cost to finish. */
export default async function CheckDeckPage() {
  const user = await requireUser("/app/decks/check");
  if (!user.plan.decks) return <DecksOff />;
  return (
    <>
      <p className="crumbs"><Link href="/app/decks">Decks</Link> / Check a deck</p>
      <div className="page-head">
        <div>
          <h1>Check a deck</h1>
          <p>Paste a list to see if it&apos;s legal in Standard, its opening odds, how it compares with the decks winning tournaments, and what you&apos;d need to build it.</p>
        </div>
      </div>
      <DeckCheck />
    </>
  );
}
