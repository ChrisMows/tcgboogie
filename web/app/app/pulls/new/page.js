import Link from "next/link";
import { OpeningForm } from "@/components/Pulls";
import { requireUser } from "@/lib/session";
import { PullsOff } from "../parts";

export const metadata = { title: "Log an opening | Pulls" };

/** Log an opening: what was opened and when; the cards come next, on the opening's page. */
export default async function NewOpeningPage() {
  const user = await requireUser("/app/pulls/new");
  if (!user.plan.pulls) return <PullsOff />;
  return (
    <>
      <p className="crumbs"><Link href="/app/pulls">Pulls</Link> / New opening</p>
      <div className="page-head"><div><h1>Log an opening</h1><p>What did you open? Next you&apos;ll add the cards you pulled.</p></div></div>
      <div className="panel pull-new"><OpeningForm /></div>
    </>
  );
}
