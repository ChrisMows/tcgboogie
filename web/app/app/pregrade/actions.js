"use server";

import { randomUUID } from "crypto";
import { logError } from "@/lib/log";
import { pregradeCard, pregradeReady } from "@/lib/pregrade";
import { checkQuota, useQuota } from "@/lib/quota";
import { SLOW_DOWN, allow } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

// A pre-grade takes a minute or more (Claude Opus examines up to 4 photos at high resolution), longer than a request
// should hang open. So startPregrade kicks it off and returns at once; the page asks pregradeStatus every few seconds.
// Jobs live in this server's memory for an hour (one Node process on Hostinger); a deploy mid-grade loses the job,
// and its allowance isn't used, because that's only taken when a grade comes back.
const jobs = globalThis.__tcgPregradeJobs ?? (globalThis.__tcgPregradeJobs = new Map());
const HOUR = 60 * 60 * 1000;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const SLOTS = ["front", "back", "frontAngle", "backAngle"];

const allowedFor = (user) => Boolean(user.isAdmin || user.plan.preGrade);

export async function startPregrade(formData) {
  const user = await requireUser();
  if (!allowedFor(user)) return { ok: false, error: "Pre-grade isn't part of your plan yet." };
  if (!pregradeReady()) return { ok: false, error: "Pre-grade isn't switched on yet." };
  for (const [id, j] of jobs) if (Date.now() - j.at > HOUR) jobs.delete(id);
  if ([...jobs.values()].some((j) => j.userId === user.id && j.status === "running")) return { ok: false, error: "Your last card is still being graded. Give it a minute." };
  if (!user.isAdmin) {
    const q = await checkQuota("pregrade", user);
    if (!q.ok) return { ok: false, error: q.message };
  }
  if (!await allow("pregrade", user.id)) return { ok: false, error: SLOW_DOWN };

  const input = {};
  for (const k of SLOTS) {
    const f = formData.get(k);
    if (!f || typeof f === "string" || !f.size) continue;
    if (!TYPES.includes(f.type)) return { ok: false, error: "Those photos aren't in a format we can read. Try JPEG or PNG." };
    if (f.size > 8 * 1024 * 1024) return { ok: false, error: "A photo is too large. Try again (the app shrinks them for you)." };
    input[k] = Buffer.from(await f.arrayBuffer());
  }
  if (!input.front || !input.back) return { ok: false, error: "Add a photo of the front and the back." };

  const id = randomUUID();
  const job = { userId: user.id, status: "running", at: Date.now(), result: null };
  jobs.set(id, job);
  pregradeCard(input, user.id)
    .then(async (res) => {
      if (res.ok && !user.isAdmin) { const q = await useQuota("pregrade", user); res.left = q.left; }
      job.result = res;
      job.status = res.ok ? "done" : "failed";
    })
    .catch(async (e) => {
      await logError("website", "Pre-grade failed", e, {}, user.id);
      job.result = { ok: false, error: "Something went wrong grading that card, and it didn't count. Try again in a minute." };
      job.status = "failed";
    });
  return { ok: true, id };
}

/** { status: "running" | "done" | "failed", result } for the member's own job. */
export async function pregradeStatus(id) {
  const user = await requireUser();
  const job = jobs.get(String(id || ""));
  if (!job || job.userId !== user.id) return { status: "failed", result: { ok: false, error: "That grade has expired. Start again." } };
  return { status: job.status, result: job.status === "running" ? null : job.result, seconds: Math.round((Date.now() - job.at) / 1000) };
}
