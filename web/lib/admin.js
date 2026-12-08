import "server-only";
import os from "node:os";
import { and, count, desc, eq, gte, ilike, max, ne, or, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { compActive, effectiveTier, signupOpen } from "@/lib/access";
import { catalogLive, pingPriceService, pokemonImportStatus, pokemonSource, priceServiceStatus } from "@/lib/catalog";
import { db, schema } from "@/lib/db";
import { billingLive, billingStatus } from "@/lib/billing";
import { epnLive } from "@/lib/ebay-link";
import { botStatus } from "@/lib/deals";
import { GRADING_PRICES_CHECKED, GRADING_PRICES_STALE_DAYS } from "@/lib/grading";
import { log } from "@/lib/log";
import { channelsReady } from "@/lib/notify";
import { emailCap, emailSender, mailer } from "@/lib/mail";
import { getCurrentUser } from "@/lib/session";

const { users, accounts, collectionItems, priceWatches, profiles, alertLog, adminLog, appSettings } = schema;

/** Admin pages and actions: the signed-in member must be an admin (ADMIN_EMAILS), else the page doesn't exist. */
/** An admin change that isn't about one member (e.g. Features), for the Admin log. */
export async function logAdminAction(admin, action, details) {
  if (!db) return;
  await db.insert(adminLog).values({ adminEmail: admin.email, action, details });
}

export async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user?.isAdmin) notFound();
  return user;
}

// ---------- demo (local preview only): a few fake members so the panel can be tried without a database ----------
const g = globalThis;
function demoUsers() {
  if (!g.__tcgDemoUsers) {
    const day = 86400000;
    g.__tcgDemoUsers = [
      { id: "demo", name: "Demo Collector", email: "demo@tcgboogie.com", tier: "premium", createdAt: new Date(Date.now() - 40 * day) },
      { id: "u-ash", name: "Ash Ketchum", email: "ash@example.com", tier: "free", createdAt: new Date(Date.now() - 12 * day), compUntil: new Date(Date.now() + 20 * day), compNote: "Beta tester" },
      { id: "u-misty", name: "Misty Waters", email: "misty@example.com", tier: "premium", subscriptionStatus: "active", createdAt: new Date(Date.now() - 30 * day) },
      { id: "u-brock", name: "Brock Harrison", email: "brock@example.com", tier: "free", createdAt: new Date(Date.now() - 3 * day) },
    ].map((u) => ({ compUnlimited: false, compUntil: null, compNote: null, phone: null, phoneVerifiedAt: null, ...u }));
    g.__tcgDemoLog = [];
  }
  return g.__tcgDemoUsers;
}

// ---------- status ----------
const timed = async (fn) => {
  const t = Date.now();
  try { const r = await fn(); return { ...r, ms: r?.ms ?? Date.now() - t }; } catch (e) { return { ok: false, detail: String(e.message).slice(0, 160), ms: Date.now() - t }; }
};

/**
 * The "Alerts sent (24 h)" check. sent: [{ channel, ok, member, n, last }] with last the newest send in that row.
 * passed: [{ channel, at }] the newest passing admin test per channel. A passing test settles a channel's earlier
 * failures: they stay listed but no longer turn the check amber. A failure after the test still does.
 */
function alertsSentCheck(sent, passed) {
  const passedAt = new Map(passed.map((t) => [t.channel, new Date(t.at)]));
  const settled = (x) => passedAt.has(x.channel) && passedAt.get(x.channel) > new Date(x.last);
  const open = sent.some((x) => !x.ok && !x.member && !settled(x));
  const line = (x) => {
    if (x.ok) return `${x.channel}: ${x.n}`;
    if (x.member) return `${x.channel} not reachable (member's Discord settings, they've been told): ${x.n}`;
    return `${x.channel} failed: ${x.n}${settled(x) ? ` (test passed since, ${ago(passedAt.get(x.channel))})` : ""}`;
  };
  return {
    state: open ? "warn" : "ok",
    detail: sent.length ? `${sent.map(line).join(" · ")}${open ? " · send yourself a test alert to recheck" : ""}` : "None in the last 24 hours",
  };
}

/** Health of every service the site depends on. Nothing here sends a message or costs money (the price ping is 1 credit, on request). */
export async function systemStatus({ pingPrices = false } = {}) {
  const ready = channelsReady();
  const checks = [];
  const add = (group, name, state, detail) => checks.push({ group, name, state, detail }); // state: ok | warn | down | off

  add("Website", "Web server", "ok", `Up ${Math.round(process.uptime() / 3600 * 10) / 10} h · Node ${process.version} · ${Math.round(process.memoryUsage().rss / 1048576)} MB in use · ${os.platform()}`);

  if (!db) add("Website", "Database", "down", "DATABASE_URL isn't set");
  else {
    const r = await timed(async () => { const [{ n }] = await db.select({ n: count() }).from(users); return { ok: true, detail: `${n} members` }; });
    add("Website", "Database", r.ok ? (r.ms > 1500 ? "warn" : "ok") : "down", r.ok ? `${r.detail} · answered in ${r.ms} ms` : r.detail);
  }

  if (!catalogLive()) add("Data", "Price service (PokemonPriceTracker)", "off", "No PPT_API_KEY: using the sample catalog");
  else {
    const r = pingPrices ? await timed(pingPriceService) : null;
    const s = priceServiceStatus();
    const ok = r ? r.ok : s.ok;
    const credits = (r?.creditsLeft ?? s.creditsLeft);
    // A 429 with credits left is the per-minute limit (shared with the deal bot): busy for a minute, not down.
    const busy = ok === false && (r?.code ?? s.code) === 429 && credits > 0;
    add("Data", "Price service (PokemonPriceTracker)", busy ? "warn" : ok === false ? "down" : credits !== null && credits < 200 ? "warn" : "ok",
      [busy ? `Busy: too many lookups in one minute (the plan allows about 60, shared with the deal bot); lookups pause a minute and pages use saved prices · last call ${ago(s.at)}`
        : r ? `Test: ${r.ok ? "OK" : `failed (${r.code ?? r.detail})`} in ${r.ms} ms` : s.at ? `Last call ${ago(s.at)} (${s.code})` : "Key set · no calls since the last restart (use Test to check)",
        credits !== null ? `${credits.toLocaleString()} credits left today` : null].filter(Boolean).join(" · "));
  }

  // Every Pokémon card and sealed product from TCGCSV (lib/pokemon-catalog.js), and which source the site reads.
  if (db) {
    const [imp, source] = await Promise.all([pokemonImportStatus().catch(() => null), pokemonSource().catch(() => "ppt")]);
    const overdue = imp?.at && Date.now() - new Date(imp.at).getTime() > 30 * 3600 * 1000;
    const ready = (imp?.rounds || 0) > 0;
    add("Data", "Pokémon catalog (TCGCSV)", !imp ? "warn" : overdue ? "warn" : "ok",
      [!imp ? "Not imported yet: the price-alert job imports 30 sets a run" : `Prices of ${imp.day} · ${imp.sets} sets${imp.products ? ` · ${imp.products.toLocaleString()} products` : ""}`,
        imp?.left ? `this round: ${imp.left} sets to go` : imp ? `last full round ${ago(imp.roundDoneAt)}` : null,
        overdue ? "no new sets imported for over a day" : null,
        `Site reads Pokémon from ${source === "tcgcsv" ? "this catalog (PPT only for graded values and gaps)" : `the price service${ready ? "" : " (switch after the first full round)"}`}`]
        .filter(Boolean).join(" · "));
  }

  // Typed in by hand from the graders' sites, and members decide on them (lib/grading.js).
  const pricesChecked = `${GRADING_PRICES_CHECKED}T12:00:00Z`;
  const pricesDue = (Date.now() - new Date(pricesChecked).getTime()) / 86400000 > GRADING_PRICES_STALE_DAYS;
  add("Data", "Grading prices", pricesDue ? "warn" : "ok",
    `Last compared with the graders' pricing pages ${ago(pricesChecked)}${pricesDue ? ": check them, then update GRADING_PRICES_CHECKED in lib/grading.js" : ""}`);

  if (db) {
    // Copies stuck on a member's own value while their card has a market price (lib/stuck-values.js, run with the price-alert job).
    const [stuckRow] = await db.select().from(appSettings).where(eq(appSettings.key, "stuck_values")).limit(1).catch(() => []);
    const sv = stuckRow?.value;
    add("Data", "Collection values", !sv ? "ok" : sv.stuckCount ? "warn" : "ok",
      !sv ? "Checked with the price-alert job: no run yet"
        : sv.stuckCount ? `${sv.stuckCount} ${sv.stuckCount === 1 ? "copy needs" : "copies need"} a look (checked ${ago(sv.at)}): ${sv.stuck.slice(0, 5).map((s) => `${s.card}: ${s.why}`).join(" · ")}${sv.stuckCount > 5 ? ` · and ${sv.stuckCount - 5} more` : ""}`
          : `Checked ${ago(sv.at)}: every copy with a market price is using it${sv.fixed ? ` (${sv.fixed} fixed by itself)` : ""}`);
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, "price_alerts_last_run")).limit(1);
    const v = row?.value;
    const age = v?.at ? Date.now() - new Date(v.at).getTime() : null;
    add("Alerts", "Price-alert job", !v ? "warn" : v.error ? "down" : age > 6 * 3600 * 1000 ? "warn" : "ok",
      !v ? "Hasn't run yet: add the Hostinger cron job" : v.error ? `Last run failed ${ago(v.at)}: ${v.error}`
        : `Last run ${ago(v.at)} · ${v.checked ?? 0} alerts checked · ${v.fired ?? 0} fired${age > 6 * 3600 * 1000 ? " · overdue: is the cron job set up?" : ""}`);
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    // A Discord DM that bounced because the member isn't in our server or has DMs off is their setup, not a fault
    // (they're told how to fix it, lib/discord-reach.js): listed, but it doesn't turn the check amber.
    const memberSide = sql`(${alertLog.error} ilike '%Discord unreachable%' or ${alertLog.error} ilike '%Discord DM failed (403)%' or ${alertLog.error} ilike '%couldn''t open a DM%')`;
    const sent = await db.select({ channel: alertLog.channel, ok: alertLog.ok, member: sql`coalesce(${memberSide}, false)`.mapWith(Boolean), n: count(), last: max(alertLog.sentAt) }).from(alertLog)
      .where(and(gte(alertLog.sentAt, since), ne(alertLog.kind, "release"))).groupBy(alertLog.channel, alertLog.ok, sql`3`);
    const passed = await db.select({ channel: alertLog.channel, at: max(alertLog.sentAt) }).from(alertLog)
      .where(and(gte(alertLog.sentAt, since), eq(alertLog.kind, "test"), eq(alertLog.ok, true))).groupBy(alertLog.channel);
    const check = alertsSentCheck(sent, passed);
    add("Alerts", "Alerts sent (24 h)", check.state, check.detail);
  }

  if (!ready.email) add("Alerts", "Email (SMTP)", "off", "SMTP settings not added yet");
  else {
    const r = await timed(async () => {
      await mailer().verify(); // logs in, sends nothing
      return { ok: true, detail: `Signed in to ${emailSender()}` };
    });
    add("Alerts", "Email (SMTP)", r.ok ? "ok" : "down", r.ok ? `${r.detail} · ${r.ms} ms` : `Couldn't sign in to ${emailSender()}: ${r.detail}`);
  }
  if (db) {
    // Emails sent today vs the sender's daily limit (lib/mail.js emailCap).
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, "emails_sent")).limit(1).catch(() => []);
    const today = new Date().toISOString().slice(0, 10);
    const n = row?.value?.day === today ? Number(row.value.n) : 0;
    const sender = emailSender(), limit = emailCap();
    if (!limit) add("Alerts", "Emails sent today", "ok", `${n.toLocaleString()} through ${sender}`);
    else {
      const share = n / limit;
      add("Alerts", "Emails sent today", share >= 0.9 ? "down" : share >= 0.75 ? "warn" : "ok",
        `${n.toLocaleString()} of ${limit.toLocaleString()} (${sender})${share >= 0.75 ? " · time for a bigger email plan" : ""}`);
    }
  }

  if (!ready.discord) add("Alerts", "Discord bot (BoogieBot)", "off", "DISCORD_BOT_TOKEN not added yet");
  else {
    const r = await timed(async () => {
      const res = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }, cache: "no-store" });
      if (!res.ok) return { ok: false, detail: `Discord said ${res.status}` };
      const b = await res.json();
      return { ok: true, detail: `Token works for ${b.username}` };
    });
    add("Alerts", "Discord bot (BoogieBot)", r.ok ? "ok" : "down", r.detail);
  }

  if (!ready.sms) add("Alerts", "Text messages (Twilio)", "off", "Twilio settings not added yet");
  else {
    const r = await timed(async () => {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, {
        headers: { Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}` }, cache: "no-store",
      });
      if (!res.ok) return { ok: false, detail: `Twilio said ${res.status}` };
      const b = await res.json();
      return { ok: b.status === "active", detail: `Account ${b.status} · sending from ${process.env.TWILIO_FROM}` };
    });
    add("Alerts", "Text messages (Twilio)", r.ok ? "ok" : "down", r.detail);
  }

  add("Sign-in", "Google sign-in", process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET ? "ok" : "off", process.env.AUTH_GOOGLE_ID ? "Configured" : "Not configured");
  add("Sign-in", "Discord sign-in", process.env.AUTH_DISCORD_ID && process.env.AUTH_DISCORD_SECRET ? "ok" : "off", process.env.AUTH_DISCORD_ID ? "Configured" : "Not configured");
  add("Sign-in", "Sign-ups", "ok", signupOpen() ? "Open to everyone" : `Invite-only (${String(process.env.ALLOWED_EMAILS || "").split(",").filter(Boolean).length} invited)`);
  if (!billingLive()) add("Money", "Payments (Stripe)", "off", "No STRIPE_SECRET_KEY yet");
  else if (db) {
    const b = await billingStatus();
    add("Money", "Payments (Stripe)", b.ok ? (b.mode === "test" ? "warn" : "ok") : "down", b.detail);
  }
  add("Money", "eBay affiliate (EPN)", epnLive() ? "ok" : "off", epnLive() ? "Campaign ID set: eBay links are tracked" : "No EBAY_CAMPAIGN_ID yet");
  if (db) {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, "db_backup")).limit(1).catch(() => []);
    const bk = row?.value;
    const hours = bk?.at ? (Date.now() - new Date(bk.at).getTime()) / 3600000 : null;
    if (hours === null) add("Website", "Database backups", "down", "No backup recorded yet");
    else add("Website", "Database backups", hours < 30 ? "ok" : "down",
      `${hours < 30 ? "Last backup" : "Overdue! Last backup"} ${ago(bk.at)} · ${Math.round((bk.bytes || 0) / 1024)} KB, ${bk.tables} tables checked · ${bk.copies} nightly copies kept (plus monthly) on the bot server`);
  }
  if (db) {
    const b = await botStatus().catch(() => null);
    const hb = b?.heartbeat;
    const mins = hb?.at ? (Date.now() - new Date(hb.at).getTime()) / 60000 : null;
    // Near its daily eBay limit the bot spaces checks out on purpose and says when the next one is due (nextAt):
    // it's only "down" once it misses that by 10 minutes (or, without nextAt, 10 minutes after the last check).
    const due = hb?.nextAt ? new Date(hb.nextAt).getTime() : null;
    const ok = mins !== null && (due ? Date.now() < due + 10 * 60000 : mins < 10);
    const paced = ok && due && due - Date.now() > 3 * 60000;
    const state = !ok ? "Stopped?" : paced
      ? `Running, paced to save eBay calls (${Number(hb.ebayCalls).toLocaleString()} of ${Number(hb.ebayBudget).toLocaleString()} used today; next check in ${Math.round((due - Date.now()) / 60000)} min)`
      : "Running";
    if (mins === null) add("Bot", "Deal bot", "off", "Hasn't checked in yet");
    else add("Bot", "Deal bot", ok ? "ok" : "down",
      `${state}: last check ${ago(hb.at)} (${hb.listings ?? 0} auctions) · ${b.today} deal${b.today === 1 ? "" : "s"} found in 24 h`
      + (hb.creditsLeft != null ? ` · ${Number(hb.creditsLeft).toLocaleString()} price credits left today` : "")
      + (hb.paused ? ` · lookups waiting: ${hb.paused}` : ""));
  }
  return checks;
}

const ago = (iso) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};
export { ago };

// ---------- members ----------
const pub = (u) => ({
  id: u.id, name: u.name, email: u.email, image: u.image, tier: u.tier, effective: effectiveTier(u), comp: compActive(u),
  compUntil: u.compUntil, compUnlimited: Boolean(u.compUnlimited), compNote: u.compNote, subscriptionStatus: u.subscriptionStatus || null,
  stripeCustomerId: u.stripeCustomerId || null, currentPeriodEnd: u.currentPeriodEnd || null, cancelAtPeriodEnd: Boolean(u.cancelAtPeriodEnd),
  createdAt: u.createdAt, phone: u.phone, phoneVerifiedAt: u.phoneVerifiedAt,
});

/** Members matching a name or email (newest first). Empty query lists the newest members. */
export async function searchMembers(q) {
  const term = String(q || "").trim().slice(0, 80);
  if (!db) {
    const w = term.toLowerCase();
    return demoUsers().filter((u) => !w || `${u.name} ${u.email}`.toLowerCase().includes(w)).map(pub);
  }
  const where = term ? or(ilike(users.email, `%${term}%`), ilike(users.name, `%${term}%`)) : undefined;
  const rows = await db.select().from(users).where(where).orderBy(desc(users.createdAt)).limit(50);
  return rows.map(pub);
}

export async function memberCounts() {
  if (!db) { const u = demoUsers(); return { total: u.length, premium: u.filter((x) => effectiveTier(x) === "premium").length, ultra: u.filter((x) => x.ultra).length, comp: u.filter(compActive).length, week: 2 }; }
  const all = await db.select().from(users);
  const weekAgo = Date.now() - 7 * 86400000;
  return {
    total: all.length,
    premium: all.filter((u) => effectiveTier(u) === "premium").length,
    ultra: all.filter((u) => u.ultra).length,
    comp: all.filter(compActive).length,
    week: all.filter((u) => new Date(u.createdAt).getTime() > weekAgo).length,
  };
}

/** Everything the admin panel shows about one member. */
export async function memberDetail(id) {
  if (!db) {
    const u = demoUsers().find((x) => x.id === id);
    if (!u) return null;
    return { ...pub(u), providers: ["google"], stats: { cards: 22, wishlist: 2, alerts: 1, filters: 2 }, recentAlerts: [], log: (g.__tcgDemoLog || []).filter((l) => l.targetUserId === id) };
  }
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!u) return null;
  const [providers, items, watches, filters, recentAlerts, log] = await Promise.all([
    db.select({ provider: accounts.provider }).from(accounts).where(eq(accounts.userId, id)),
    db.select({ list: collectionItems.list, quantity: collectionItems.quantity }).from(collectionItems).where(eq(collectionItems.userId, id)),
    db.select({ n: count() }).from(priceWatches).where(eq(priceWatches.userId, id)),
    db.select({ n: count() }).from(profiles).where(eq(profiles.userId, id)),
    db.select().from(alertLog).where(eq(alertLog.userId, id)).orderBy(desc(alertLog.sentAt)).limit(10),
    db.select().from(adminLog).where(eq(adminLog.targetUserId, id)).orderBy(desc(adminLog.at)).limit(15),
  ]);
  return {
    ...pub(u),
    providers: providers.map((p) => p.provider),
    stats: {
      cards: items.filter((i) => i.list === "owned").reduce((s, i) => s + i.quantity, 0),
      wishlist: items.filter((i) => i.list === "wishlist").length,
      alerts: Number(watches[0]?.n || 0),
      filters: Number(filters[0]?.n || 0),
    },
    recentAlerts,
    log,
  };
}

export async function recentAdminLog(limit = 20) {
  if (!db) return (g.__tcgDemoLog || []).slice(0, limit);
  return db.select().from(adminLog).orderBy(desc(adminLog.at)).limit(limit);
}

/** Record an admin action on a member that isn't a change to their user row (Admin changes, and Logs). */
export async function logMemberAction(admin, member, action, details = {}) {
  if (!db) {
    g.__tcgDemoLog ||= [];
    g.__tcgDemoLog.unshift({ id: Date.now(), adminEmail: admin.email, targetUserId: member.id, targetEmail: member.email, action, details, at: new Date() });
    return;
  }
  await db.insert(adminLog).values({ adminEmail: admin.email, targetUserId: member.id, targetEmail: member.email, action, details });
  await log("admin", "info", `${admin.email}: ${action.replace(/_/g, " ")} for ${member.email}`, details, member.id);
}

/** Change a member and record it in the admin log. */
export async function updateMember(admin, id, fields, action, details) {
  if (!db) {
    const u = demoUsers().find((x) => x.id === id);
    if (!u) return null;
    Object.assign(u, fields);
    g.__tcgDemoLog.unshift({ id: Date.now(), adminEmail: admin.email, targetUserId: id, targetEmail: u.email, action, details, at: new Date() });
    return u;
  }
  const [u] = await db.update(users).set(fields).where(eq(users.id, id)).returning();
  if (!u) return null;
  await db.insert(adminLog).values({ adminEmail: admin.email, targetUserId: id, targetEmail: u.email, action, details });
  await log("admin", "info", `${admin.email}: ${action.replace(/_/g, " ")} for ${u.email}`, details, id);
  return u;
}

