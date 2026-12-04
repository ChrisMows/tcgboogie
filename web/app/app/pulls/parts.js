import Link from "next/link";

// Pieces shared by the Pulls pages (app/app/pulls).

export const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Shown when an admin has switched Pulls off for the member's plan (Admin → Features). */
export function PullsOff() {
  return (
    <>
      <div className="page-head"><div><h1>Pulls</h1><p>Log the cards you pull from every product you open.</p></div></div>
      <div className="panel empty-state">
        <h2>🔒 Pulls isn&apos;t part of your plan</h2>
        <Link href="/app/premium?from=pulls" className="btn primary">See plans</Link>
      </div>
    </>
  );
}
