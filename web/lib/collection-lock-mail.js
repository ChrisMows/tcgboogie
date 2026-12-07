import "server-only";
import { RESET_LINK_MINUTES } from "@/lib/collection-lock";
import { BRAND, emailButton, emailLayout, emailText, esc } from "@/lib/email-layout";
import { log } from "@/lib/log";
import { countEmail, emailConfigured, emailFrom, mailer, retryUnsent } from "@/lib/mail";

// Collection lock emails (lib/collection-lock.js): the Forgot PIN link, and a heads-up whenever the lock is turned off
// or the PIN changes by any route, so a change the member didn't make doesn't go unnoticed. Account emails: they go
// out even when the daily member-email allowance is used up, like sign-in links.
const SITE = process.env.AUTH_URL || "https://tcgboogie.com";

/** The emailed link: opens Settings with the reset step, through sign-in first on a device that isn't signed in. */
export const resetLinkUrl = (token) => `${SITE}/api/collection-lock/reset?t=${encodeURIComponent(token)}`;

const line = () => `<div style="border-top:1px solid ${BRAND.line};margin:22px 0 16px"></div>`;

async function send(member, { subject, heading, preheader, content, text, notes }) {
  if (!member?.email || member.demo || member.id === "demo") {
    await log("website", "info", `Collection lock email not sent (demo or no email address): ${subject}`, null, member?.id === "demo" ? null : member?.id);
    return false;
  }
  if (!emailConfigured()) return false;
  const html = emailLayout({ site: SITE, heading, preheader, content, notes });
  await retryUnsent(() => mailer().sendMail({ from: `TCG Boogie <${emailFrom()}>`, to: member.email, subject, text, html }));
  void countEmail();
  return true;
}

/** Forgot PIN: the reset link (throws when the email couldn't go out). */
export function sendResetEmail(member, token) {
  const url = resetLinkUrl(token);
  return send(member, {
    subject: "Reset your TCG Boogie collection lock",
    heading: "Reset your collection lock",
    preheader: "A link to turn off the PIN on your collection.",
    content: [
      emailText("Someone (hopefully you) tapped Forgot PIN on your TCG Boogie collection lock. This button turns the lock off, so you can set a new PIN."),
      emailButton("Turn off my collection lock", url),
      emailText(`The link works for ${RESET_LINK_MINUTES} minutes, on any device. If you're not signed in there, you'll sign in first and then come straight back to this step.`, { size: 13, color: BRAND.muted }),
      line(),
      emailText("Button not working? Copy this link into your browser:", { size: 13, color: BRAND.muted }),
      emailText(`<a href="${esc(url)}" style="color:${BRAND.accent};word-break:break-all;text-decoration:none">${esc(url)}</a>`, { size: 12 }),
    ].join(""),
    text: `Reset your collection lock\n\nOpen this link to turn off the PIN on your TCG Boogie collection. It works for ${RESET_LINK_MINUTES} minutes, on any device (sign in first if asked):\n${url}\n\nDidn't ask for this? Ignore this email: your lock stays on.`,
    notes: ["Didn't ask for this? Ignore this email: your lock stays on."],
  });
}

const HOW = {
  settings: "with your PIN in Settings",
  link: "with the reset link we emailed you",
  support: "by TCG Boogie support, at your request",
};

/**
 * Heads-up after a change: kind "off" (the lock was turned off) or "changed" (a new PIN). `how`: settings, link or
 * support. Returns true when it went out. Never throws: a failed heads-up is logged, and the change itself stands.
 */
export async function sendLockNotice(member, kind, how) {
  const off = kind === "off";
  const what = off ? `Your collection lock was turned off ${HOW[how] || ""}`.trim() : `The PIN on your collection lock was changed ${HOW[how] || ""}`.trim();
  const after = off ? "Anyone using your signed-in account can now add, edit or remove cards. You can turn the lock back on in Settings anytime."
    : "Your collection is locked with the new PIN.";
  const warn = "Wasn't you? Open Settings → Collection lock to set a new PIN, and email support@tcgboogie.com so we can help secure your account.";
  try {
    return await send(member, {
      subject: off ? "Your TCG Boogie collection lock was turned off" : "Your TCG Boogie collection PIN was changed",
      heading: off ? "Collection lock turned off" : "Collection PIN changed",
      preheader: `${what}.`,
      content: [
        emailText(`${esc(what)}.`),
        emailText(esc(after)),
        emailButton("Open Settings", `${SITE}/app/account#collection-lock`),
        line(),
        emailText(esc(warn), { size: 13, color: BRAND.muted }),
      ].join(""),
      text: `${what}.\n\n${after}\n\nSettings: ${SITE}/app/account#collection-lock\n\n${warn}`,
      notes: ["You get this email whenever your collection lock is turned off or its PIN changes."],
    });
  } catch (e) {
    await log("website", "error", `Collection lock: couldn't email the "${kind}" notice: ${e?.message || e}`, null, member?.id);
    return false;
  }
}
