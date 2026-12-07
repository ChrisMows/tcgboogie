import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";

// The Forgot PIN email's link (lib/collection-lock-mail.js). It changes nothing by itself (link scanners open every URL
// in an email): it opens Settings at the reset step, where the member taps "Turn off the lock". On a device that isn't
// signed in it goes through sign-in first and comes back to the same step (the login page keeps `next`).
export async function GET(req) {
  const token = String(new URL(req.url).searchParams.get("t") || "").slice(0, 200);
  if (!/^\d+\.[\w-]+$/.test(token)) return NextResponse.redirect(new URL("/app/account?lockreset=bad#collection-lock", req.url));
  const step = `/app/account?lockreset=${token}`;
  const user = await getCurrentUser().catch(() => null);
  if (user) return NextResponse.redirect(new URL(`${step}#collection-lock`, req.url));
  return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(step)}`, req.url));
}
