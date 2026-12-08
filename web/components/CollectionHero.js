"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { lockNowAction } from "@/app/app/collection/lock-actions";
import CollectionLockSetup from "@/components/CollectionLockSetup";
import { setAddCards, useAddCardsOpen } from "@/components/AddCardsPanel";
import { openUnlock } from "@/lib/collection-lock-text";
import CollectionAlerts from "@/components/CollectionAlerts";
import HideValues from "@/components/HideValues";
import ValueDial from "@/components/ValueDial";
import ValueChart from "@/components/ValueChart";

const money = (v, d = 2) => `$${Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const pct = (v) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
/** "today" when compared with yesterday, otherwise "since Oct 24" (days are saved when the collection is opened). */
const sinceLabel = (day) => {
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return day === y ? "today" : `since ${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
};

/**
 * Collection page top: the total, front and center, then a row of round actions in alphabetical order. Alerts and the
 * value chart open in a panel right under the row (one at a time); the chart is open to start with.
 */
export default function CollectionHero({ summary, day, week, sinceVisit, changes, adding: startAdding, exportAllowed, tradeAllowed = true, chart, historyDays, plan, prefs, hasCards, lock }) {
  const adding = useAddCardsOpen(startAdding); // the Add cards panel, opened here in the browser (components/AddCardsPanel.js)
  const [open, setOpen] = useState(hasCards && !startAdding ? "chart" : null); // "alerts" | "chart" | "lock"; the chart starts open (not when adding)
  // Add cards: the panel shows at once (the chart folds away so the search box sits right under the buttons).
  const addClick = () => { if (!adding) setOpen((o) => (o === "chart" ? null : o)); setAddCards(!adding); };
  const toggle = (k) => setOpen((o) => (o === k ? null : k));
  const router = useRouter();
  const [locking, startLock] = useTransition();

  // Lock sits with the eye (Hide value) under the total: both change this view rather than open a feature. No PIN yet:
  // walks through setting one (the panel under the actions); unlocked: locks now; locked: opens the PIN box
  // (components/CollectionLockBar.js).
  const locked = Boolean(lock?.enabled && lock.locked);
  const lockClick = !lock?.enabled ? () => toggle("lock")
    : locked ? openUnlock
      : () => startLock(async () => { await lockNowAction(); router.refresh(); });
  const lockTitle = !lock?.enabled ? "Lock your collection with a PIN" : locked ? "Collection locked: tap to unlock" : "Lock your collection now";
  const lockBtn = (
    <button type="button" className={`hide-values-btn icon-only lock-btn ${locked ? "is-locked" : ""}`} onClick={lockClick} disabled={locking}
      aria-pressed={locked} aria-expanded={!lock?.enabled ? open === "lock" : undefined} title={lockTitle} aria-label={lockTitle}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d={locked ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V8a4 4 0 0 1 7.5-2"} />
      </svg>
    </button>
  );

  // Alphabetical (Add cards stays first while it reads "Done").
  const actions = [
    { key: "add", label: adding ? "Done" : "Add cards", icon: adding ? "✓" : "+", onClick: addClick, primary: true },
    { key: "alerts", label: "Alerts", icon: "🔔", panel: true },
    { key: "chart", label: "Chart", icon: "📊", panel: true },
    exportAllowed
      ? { key: "export", label: "Export", icon: "⤓", href: "/app/collection/export", download: true }
      : { key: "export", label: "Export", icon: "🔒", href: "/app/premium?from=export" },
    { key: "finder", label: "Grade & Flip", icon: plan?.gradingFinder ? "🔎" : "🔒", href: "/app/grade-and-flip" },
    { key: "movers", label: "Top Movers", icon: "📈", href: "/app/collection/movers" },
    { key: "trade", label: "Trade Analyzer", icon: tradeAllowed ? "⇄" : "🔒", href: "/app/collection/trade" },
    { key: "grading", label: "Worth Grading?", icon: "💎", href: "/app/collection/grading" },
  ];

  return (
    <>
      <section className="coll-hero">
        {/* Floor, Market and Ceiling on a dial once some cards have a range from recent sales (lib/collection.js summarize).
            The dial needs no "Collection value" label; the plain number without a dial keeps it. */}
        {summary.ranged > 0 ? (
          <ValueDial low={summary.low} value={summary.value} high={summary.high} ranged={summary.ranged} copies={summary.copies - summary.unpriced}
            extra={<><HideValues className="icon-only" />{lockBtn}</>} />
        ) : (
          <><div className="small muted">Collection value</div>
          <div className="coll-hero-value-row">
            <div className="coll-hero-value sensitive">{money(summary.value)}</div>
            <HideValues className="icon-only" />
            {lockBtn}
          </div></>
        )}
        {/* Price moves only: cards you added don't count as gains (lib/collection.js marketChange). */}
        <div className="coll-hero-day">
          {day ? (
            <span className={`sensitive ${day.change >= 0 ? "up" : "down"}`}>
              {day.change >= 0 ? "▲" : "▼"} {money(Math.abs(day.change))} ({pct(day.pct)}) <span className="muted">{sinceLabel(day.since)}</span>
            </span>
          ) : <span className="muted small">Your day-to-day change shows from tomorrow.</span>}
        </div>
        {sinceVisit && sinceVisit.since !== day?.since && (
          <div className="small coll-hero-visit">
            <span className={`sensitive ${sinceVisit.change >= 0 ? "up" : "down"}`}>{sinceVisit.change >= 0 ? "▲" : "▼"} {money(Math.abs(sinceVisit.change))} ({pct(sinceVisit.pct)})</span>
            <span className="muted"> since your last visit, {sinceLabel(sinceVisit.since).replace(/^since /, "")}</span>
          </div>
        )}
        <div className="small coll-hero-sub">
          {week && week.since !== day?.since && (
            <><span className={`sensitive ${week.change >= 0 ? "up" : "down"}`}>{week.change >= 0 ? "▲" : "▼"} {money(Math.abs(week.change))} ({pct(week.pct)}) this week</span><span className="muted"> · </span></>
          )}
          <span className="muted">{summary.copies} {summary.copies === 1 ? "card" : "cards"}</span>
        </div>
        {summary.unpriced > 0 && (
          <div className="hint">{summary.unpriced} {summary.unpriced === 1 ? "copy has" : "copies have"} no market value yet and {summary.unpriced === 1 ? "isn't" : "aren't"} counted. Set your own value from Edit.</div>
        )}
      </section>

      <nav className="coll-actions" aria-label="Collection tools">
        {actions.map((a) => {
          const inner = (<><span className="coll-action-icon" aria-hidden="true">{a.icon}</span><span className="coll-action-label">{a.label}</span></>);
          const cls = `coll-action ${a.primary ? "primary" : ""} ${open === a.key ? "on" : ""}`;
          if (a.onClick) return <button key={a.key} type="button" className={cls} aria-expanded={adding} onClick={a.onClick}>{inner}</button>;
          if (a.panel) return <button key={a.key} type="button" className={cls} aria-expanded={open === a.key} onClick={() => toggle(a.key)}>{inner}</button>;
          if (a.download) return <a key={a.key} className={cls} href={a.href} download>{inner}</a>;
          return <Link key={a.key} className={cls} href={a.href}>{inner}</Link>;
        })}
      </nav>

      {open === "alerts" && <CollectionAlerts plan={plan} prefs={prefs} />}
      {open === "lock" && !lock?.enabled && <CollectionLockSetup onClose={() => setOpen(null)} />}
      {open === "chart" && (
        <div className="panel coll-chart coll-pop">
          {hasCards ? <ValueChart points={chart} historyDays={historyDays} profit={summary} changes={changes} hideable shared />
            : <p className="small muted" style={{ margin: 0 }}>Add a card and your collection&apos;s value is charted day by day.</p>}
        </div>
      )}
    </>
  );
}
