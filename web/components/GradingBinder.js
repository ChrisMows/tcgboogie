"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CollectionView from "@/components/CollectionView";
import { money, pct } from "@/lib/collection";
import { BINDER_GRADES, binderGradeTotals } from "@/lib/grading";

const GRADERS = Object.keys(BINDER_GRADES); // PSA, CGC, BGS, SGC, TAG

/**
 * The Selected for Grading binder's page body: "Grading scenarios" (value today against every card coming back a 9, or
 * each of the grader's 10s: CGC Gem Mint and Pristine, BGS 9.5, Pristine and Black Label, from recent graded sales), then
 * the cards, whose list shows the same grades per card. PSA by default; the grader picked is remembered on this device.
 * cards: lib/grading.js binderGradeCards (prices per item id); the rest goes to CollectionView.
 */
export default function GradingBinder({ cards, ...view }) {
  const [grader, setGrader] = useState("PSA");
  useEffect(() => {
    try { const g = localStorage.getItem("tcg-grading-binder-grader"); if (GRADERS.includes(g)) setGrader(g); } catch {}
  }, []);
  const pick = (g) => { setGrader(g); try { localStorage.setItem("tcg-grading-binder-grader", g); } catch {} };

  const t = binderGradeTotals(cards, grader);
  const cols = [{ key: "now", label: "Current value", total: t.current, now: true }, ...t.grades.map((g) => ({ ...g, label: `All ${g.name}` }))];
  const max = Math.max(...cols.map((c) => c.total), 0.01);
  const gaps = t.grades.filter((g) => g.missing > 0);

  return (
    <>
      {cards.length > 0 && (
        <section className="gs-panel" aria-labelledby="gs-title">
          <div className="gs-panel-head">
            <h2 id="gs-title">Grading scenarios</h2>
            <div className="gs-graders" role="group" aria-label="Grading company">
              {GRADERS.map((g) => <button key={g} type="button" className={grader === g ? "on" : ""} aria-pressed={grader === g} onClick={() => pick(g)}>{g}</button>)}
            </div>
          </div>
          <div className="gs-cols" style={{ "--gs-n": cols.length }}>
            {cols.map((c) => {
              const d = c.total - t.current;
              const share = c.total / max;
              return (
                <div key={c.key} className="gs-col" title={c.missing ? `${c.missing} card${c.missing === 1 ? "" : "s"} with no recent ${c.name} sales count at today's value` : undefined}>
                  <span className="gs-col-label">{c.label}{c.missing ? <sup aria-hidden="true"> *</sup> : null}</span>
                  <b className="gs-col-value sensitive">{c.now ? money(c.total) : money(c.total, 0)}</b>
                  {c.now ? <span className="gs-col-diff" aria-hidden="true">&nbsp;</span> : (
                    <span className={`gs-col-diff sensitive ${d > 0.5 ? "up" : d < -0.5 ? "down" : ""}`}>
                      {d >= 0 ? "+" : "−"}{money(Math.abs(d), 0)}{t.current > 0 ? ` (${pct(d / t.current)})` : ""}
                    </span>
                  )}
                  <div className="gs-meter" aria-label={`${(share * 100).toFixed(1)}% of the highest scenario`}>
                    <span className="gs-meter-track"><span className="gs-meter-fill" style={{ width: `${Math.max(1.5, share * 100)}%` }} /></span>
                    <span className="gs-meter-pct">{share >= 0.9995 ? "100%" : `${(share * 100).toFixed(1)}%`}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="gs-foot">
            <div className="gs-cost"><span>Estimated grading + shipping</span><b className="sensitive">{money(t.cost, 0)}</b></div>
            <p className="gs-note">
              Value changes shown before fees.{gaps.length > 0 && <> * Cards with no recent sales at a grade count at today&apos;s value there.</>} No grade is guaranteed.
            </p>
            <Link href="/app/collection/grading?binder=grading" className="gs-worth">Worth grading? <span aria-hidden="true">↗</span></Link>
          </div>
        </section>
      )}

      <h2 className="gs-cards-head">Selected cards</h2>
      <CollectionView {...view} key="grading" tab="owned" hideBinder searchLabel="Search cards" viewKey="tcg-grading-view" defaultView="list"
        gradeTable={{ grades: t.grades, prices: Object.fromEntries(cards.map((c) => [c.id, c.prices])) }} />
    </>
  );
}
