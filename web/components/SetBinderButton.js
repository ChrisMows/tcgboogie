"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { makeSetBinder } from "@/app/app/collection/actions";

/**
 * The set page's "Make a binder" (or "Open your binder" once there is one): a set binder that holds every card in the
 * set in order, your copies in their pockets and empty pockets for the ones you're missing (lib/binder-view.js).
 */
export default function SetBinderButton({ setName, binderId }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (binderId) return <Link href={`/app/collection/binders/${binderId}`} className="btn sm">▦ Open your binder</Link>;
  return (
    <span className="set-binder-btn">
      <button type="button" className="btn sm primary" disabled={pending} title="A binder with every card in this set, in order: yours in their pockets, empty pockets for the rest"
        onClick={() => start(async () => {
          setError("");
          const r = await makeSetBinder(setName);
          if (!r?.ok) { setError(r?.error || "That didn't work. Please try again."); return; }
          router.push(`/app/collection/binders/${r.id}`);
        })}>
        {pending ? "Making your binder…" : "▦ Make a binder"}
      </button>
      {error && <span className="err">{error}</span>}
    </span>
  );
}
