"use client";
// 💬 18 Dec (owner: "I don't like this thing that keeps popping up, tell me what's new ... it doesn't mean anything. I'd
// rather have a little pop-up right next to the thing that was new"): no big purple pop-up. Each new thing in
// whats-new.json can name its spot ({ "at": "<data-hpd-smoke>", "text": "..." }); when that button / box is on the
// screen, a small bubble points at it once. A tap or 8 s and it's gone; it never comes back.
import { useEffect, useState } from "react";

type Spot = { at: string; text: string };
type Version = { date?: string; spots?: Spot[] };
const KEY = "hpd-spot-seen";
const seenList = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const markSeen = (id: string) => { try { localStorage.setItem(KEY, JSON.stringify([...seenList().filter((x) => x !== id), id].slice(-200))); } catch { /* private mode */ } };

export default function SpotTips({ paused }: { paused?: boolean }) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const [tip, setTip] = useState<{ id: string; text: string; x: number; y: number; below: boolean } | null>(null);
  useEffect(() => {
    let off = false;
    fetch("/data/whats-new.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (off || !Array.isArray(d?.versions)) return;
      // Only the last two weeks of changes point at their spot.
      const since = Date.now() - 14 * 86400000;
      const list = (d.versions as Version[]).filter((v) => !v.date || Date.parse(v.date) >= since).flatMap((v) => v.spots || []);
      // A phone opening the app for the first time: nothing is "new" to it, so today's tips count as seen.
      let armed = true;
      try { armed = Boolean(localStorage.getItem("hpd-spot-armed")); localStorage.setItem("hpd-spot-armed", "1"); } catch { /* private mode */ }
      if (!armed) { list.forEach((x) => markSeen(`${x.at}|${x.text}`)); return; }
      setSpots(list);
    }).catch(() => undefined);
    return () => { off = true; };
  }, []);
  useEffect(() => {
    if (!spots.length || tip || paused) return;
    const look = () => {
      const seen = seenList();
      for (const s of spots) {
        const id = `${s.at}|${s.text}`;
        if (seen.includes(id)) continue;
        const el = document.querySelector<HTMLElement>(`[data-hpd-smoke="${s.at}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
        const below = r.top < innerHeight / 2;
        setTip({ id, text: s.text, x: Math.min(Math.max(r.left + r.width / 2, 120), innerWidth - 120), y: below ? r.bottom + 10 : r.top - 10, below });
        markSeen(id);
        return;
      }
    };
    look();
    const t = window.setInterval(look, 1500);
    return () => window.clearInterval(t);
  }, [spots, tip, paused]);
  useEffect(() => { if (!tip) return; const t = window.setTimeout(() => setTip(null), 8000); return () => window.clearTimeout(t); }, [tip]);
  if (!tip) return null;
  return (
    <button type="button" className={`fc-spot-tip${tip.below ? " is-below" : " is-above"}`} data-hpd-smoke="fc-spot-tip" style={{ left: tip.x, top: tip.y }} onClick={() => setTip(null)}>
      <b>🆕</b> {tip.text}
    </button>
  );
}
