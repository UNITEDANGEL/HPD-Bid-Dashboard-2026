"use client";
// 📊 My bids (owner, 29 Dec, picture 1: "I like the Bid stats you gave me ... that one is good"): one screen, am I winning and where.
// The month and the bars come from HPD's award emails; "Where you win" and "When you lose" from the bids you faxed
// (public/data/bid_win_stats.json). Totals only: no job's price is in that file.
import { useEffect, useState } from "react";
import type { bidStats } from "../../lib/bid-stats";

type Work = { work: string; bids: number; won: number; winRate: number | null; lostAboveBy: number | null; closeLosses: number };
const NAMES: Record<string, string> = { "door adjust (self-close & latch)": "Door adjust", "lock / latch": "Locks", "entrance lock (Adams Rite / mortise)": "Entrance lock", "sheetrock / plaster": "Sheetrock", "push bar / panic bar": "Push bar", "floor / tile": "Floor / tile", "trace & repair leak": "Leak repairs" };
const nameOf = (w: string) => NAMES[w] || w.replace(/\s*\(.*$/, "").replace(/^[a-z]/, (c) => c.toUpperCase());
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const mon = (m: string, long = false) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: long ? "long" : "short", timeZone: "UTC" });

export default function MyBids({ stats, loading, due, onStart }: { stats: ReturnType<typeof bidStats> | null; loading: boolean; due: { count: number; label: string } | null; onStart: () => void }) {
  const [sent, setSent] = useState<{ generatedAt: string; byWork: Work[] } | null>(null);
  useEffect(() => { fetch("/data/bid_win_stats.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then(setSent).catch(() => setSent(null)); }, []);
  const months = (stats?.byMonth || []).slice(0, 6).reverse();
  const now = months[months.length - 1];
  const top = Math.max(0.01, ...months.map((m) => m.winRate));
  const work = (sent?.byWork || []).filter((w) => w.bids >= 60 && w.winRate !== null).sort((a, b) => (b.winRate || 0) - (a.winRate || 0));
  // The best four and the two you lose most.
  const shown = work.length > 6 ? [...work.slice(0, 4), ...work.slice(-2)] : work;
  const worst = [...work].filter((w) => (w.lostAboveBy || 0) > 0).sort((a, b) => (b.bids - b.won) * (b.lostAboveBy || 0) - (a.bids - a.won) * (a.lostAboveBy || 0))[0];
  // Lost by less than 10%: a little lower would have won them.
  const close = [...work].sort((a, b) => b.closeLosses - a.closeLosses)[0];
  return (
    <section className="fc-mybids" data-hpd-smoke="fc-mybids">
      <div className="fc-mybids-card" data-hpd-smoke="fc-mybids-month">
        {now ? (
          <>
            <h4>{mon(now.month, true)}</h4>
            <div className="fc-mybids-hero">{now.won} <span>won of {now.invitations}</span></div>
            <p>{Math.round(now.winRate * 100)}% · {money(now.moneyWon)} won</p>
            <div className="fc-mybids-bars">{months.map((m) => <div key={m.month}><b>{Math.round(m.winRate * 100)}%</b><i style={{ height: `${Math.max(4, Math.round((m.winRate / top) * 74))}px` }} />{mon(m.month)}</div>)}</div>
            <small>Won, out of the invitations HPD awarded</small>
          </>
        ) : <p>{loading ? "Loading your bids…" : "No award history yet."}</p>}
      </div>
      {shown.length ? (
        <div className="fc-mybids-card" data-hpd-smoke="fc-mybids-work">
          <h4>Where you win</h4>
          {shown.map((w) => <div key={w.work} className="fc-mybids-row"><span>{nameOf(w.work)}</span><i style={{ width: `${w.winRate}%` }} /><b>{w.winRate}%</b></div>)}
          <small>Of the bids you sent, counted to {new Date(sent!.generatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" })}</small>
        </div>
      ) : null}
      {worst ? (
        <div className="fc-mybids-card" data-hpd-smoke="fc-mybids-lose">
          <h4>How to win more</h4>
          {close?.closeLosses ? <div className="fc-mybids-tip"><b>▼ {nameOf(close.work)}: go a little lower</b><p>{close.closeLosses} bids lost by less than 10%.</p></div> : null}
          <div className="fc-mybids-tip"><b>▼ {nameOf(worst.work)}: go a lot lower, or skip</b><p>When you lost, you were about {money(worst.lostAboveBy!)} above the winner.</p></div>
        </div>
      ) : null}
      {due ? <button type="button" className="fc-mybids-go" data-hpd-smoke="fc-mybids-go" onClick={onStart}>{due.count} bid{due.count === 1 ? "" : "s"} due {due.label} · Start</button> : null}
    </section>
  );
}
