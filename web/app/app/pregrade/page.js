import Link from "next/link";
import PreGrade from "@/components/PreGrade";
import { pregradeReady } from "@/lib/pregrade";
import { quotaStatus } from "@/lib/quota";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Pre-grade" };

export default async function PregradePage() {
  const user = await requireUser("/app/pregrade");
  const allowed = Boolean(user.isAdmin || user.plan.preGrade);
  const quota = allowed && !user.isAdmin ? await quotaStatus("pregrade", user) : null;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pre-grade</h1>
          <p>Photograph a card and get a grade from 1 to 10 before you pay to have it graded.</p>
        </div>
      </div>
      {!allowed ? (
        <div className="panel pg-locked">
          <b>Pre-grade is coming to paid plans.</b>
          <p className="muted">Centering measured to a tenth of a percent, and every corner, edge and surface examined.</p>
          <Link href="/app/premium" className="btn primary">See plans</Link>
        </div>
      ) : (
        <>
          {user.isAdmin && !user.plan.preGrade && (
            <p className="small muted pg-admin-note">Admins only for now. Turn it on for paid plans in Admin → Plans when it&apos;s ready.</p>
          )}
          <PreGrade ready={pregradeReady()} left={quota ? quota.left : null} />
        </>
      )}
    </>
  );
}
