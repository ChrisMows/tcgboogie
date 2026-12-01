"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cardMoney, money, pct } from "@/lib/collection";
import { BINDER_GRADES, DEFAULT_SHIPPING, binderGradeTotals } from "@/lib/grading";

const GRADERS = Object.keys(BINDER_GRADES); // PSA first
const short = (name) => name.replace(/\s*\(.*\)$/, "");

/**
 * The Selected for Grading binder's value panel: what its cards are worth today against what they'd be worth if every
 * one came back a 9, or each of the grader's 10s (CGC Gem Mint and Pristine, BGS Pristine and Black Label), from recent
 * graded sales. PSA by default; the grader picked is remembered on this device. cards: lib/grading.js binderGradeCards.
 */
export default function GradingBinderValues({ cards }) {
  const [grader, setGrader] = useState("PSA");
  useEffect(() => {
    try { const g = localStorage.getItem("tcg-grading-binder-grader"); if (GRADERS.includes(g)) setGrader(g); } catch {}
  }, []);
  const pick = (g) => { setGrader(g); try { localStorage.setItem("tcg-grading-binder-grader", g); } catch {} };

  const t = binderGradeTotals(cards, grader);
  const rows = [{ key: "now", name: "Today", short: "Today", total: t.current, missing: 0, now: true }, ...t.grades];
  const max = Math.max(...rows.map((r) => r.total), 1);
  const diff = (v) => v - t.current;
  const gaps = t.grades.filter((g) => g.missing > 0);

  return (
    <section className="panel gb-values" aria-labelledby="gb-values-title">
      <div className="gb-head">
        <div>
          <h2 id="gb-values-title">If they grade</h2>
          <p className="small muted">What these {t.copies === 1 ? "card is" : `${t.copies} cards are`} worth today against every one coming back the same grade, from recent graded sales.</p>
        </div>
        <div className="seg gb-graders" role="group" aria-label="Grading company">
          {GRADERS.map((g) => (
            <button key={g} type="button" className={grader === g ? "on" : ""} aria-pressed={grader === g} onClick={() => pick(g)}>{g}</button>
          ))}
        </div>
      </div>

      <div className="gb-tiles">
        {rows.map((r) => (
          <div key={r.key} className={`gb-tile ${r.now ? "now" : ""}`}>
            <span className="gb-tile-label">{r.now ? "Value today" : `All ${r.name}`}</span>
            <b className="sensitive">{money(r.total, 0)}</b>
            {!r.now && (
              <span className={`gb-tile-diff sensitive ${diff(r.total) > 0.5 ? "up" : diff(r.total) < -0.5 ? "down" : ""}`}>
                {diff(r.total) >= 0 ? "+" : "−"}{money(Math.abs(diff(r.total)), 0)}{t.current > 0 ? ` (${pct(diff(r.total) / t.current)})` : ""}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* The same totals as bars: one series, so no legend; each bar names itself. */}
      <div className="gb-bars" role="img" aria-label={rows.map((r) => `${r.now ? "Today" : r.name}: ${money(r.total, 0)}`).join(", ")}>
        {rows.map((r) => (
          <div key={r.key} className="gb-bar-row" title={`${r.now ? "Value today" : `Every card ${r.name}`}: ${money(r.total, 0)}${r.missing ? ` (${r.missing} without recent sales counted at today's value)` : ""}`}>
            <span className="gb-bar-label">{r.now ? "Today" : r.short}</span>
            <span className="gb-bar-track"><span className={`gb-bar ${r.now ? "now" : ""}`} style={{ width: `${Math.max(2, (r.total / max) * 100)}%` }} /></span>
            <span className="gb-bar-value sensitive">{money(r.total, 0)}</span>
          </div>
        ))}
      </div>

      <p className="small muted gb-notes">
        Grading {t.copies === 1 ? "it" : `all ${t.copies}`} with {grader} costs about <b className="sensitive">{money(t.cost, 0)}</b>: the cheapest service level that takes each card, plus about {money(DEFAULT_SHIPPING, 0)} a card for shipping.
        {gaps.map((g) => <span key={g.key}> {g.missing} {g.missing === 1 ? "card has" : "cards have"} no recent {g.name} sales, so {g.missing === 1 ? "it counts" : "they count"} at today&apos;s value there.</span>)}
        {" "}No grade is guaranteed. <Link href="/app/collection/grading">Worth grading?</Link> works out the profit card by card.
      </p>

      <div className="gb-table-wrap">
        <table className="gb-table">
          <thead>
            <tr><th scope="col">Card</th><th scope="col">Qty</th><th scope="col">Today</th>{t.grades.map((g) => <th key={g.key} scope="col">{g.short}</th>)}</tr>
          </thead>
          <tbody>
            {cards.map((c) => (
              <tr key={c.id}>
                <th scope="row"><Link href={`/app/cards/${c.productId}`}>{short(c.name)}</Link><span className="small muted">{c.label}</span></th>
                <td>{c.quantity}</td>
                <td className="sensitive">{cardMoney(c.current)}</td>
                {t.grades.map((g) => {
                  const v = c.prices[g.key];
                  return <td key={g.key} className={`sensitive ${v === null ? "muted" : v > (c.current ?? 0) ? "up" : ""}`}>{v === null ? "—" : cardMoney(v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
