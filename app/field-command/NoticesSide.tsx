"use client";
/**
 * 📩 Notices on the map, design 2 (29 Dec, owner: "imagine the map just pushes up" when the list comes up): the list slides up
 * from the bottom, the map moves up with it, a number in the list is the same number on the map. Nothing here sends anything.
 */
import { useEffect, useRef } from "react";

export type NoticeItem = { omo: string; address: string; borough: string; first: string; word: string; fixHref: string };

/** "18d" → 18 days, "5h" → 5 hours, "" → no clock. */
export function timeWords(first: string): { n: number; unit: string } | null {
  const m = /^(\d+)([dh])$/.exec(first);
  if (!m) return null;
  const n = Number(m[1]);
  return { n, unit: `${m[2] === "d" ? "day" : "hour"}${n === 1 ? "" : "s"}` };
}
export function lateWords(x: NoticeItem): string {
  const t = timeWords(x.first);
  if (t) return `${t.n} ${t.unit} ${x.word === "LATE" ? "late" : "left"}`;
  return x.word === "AGAIN" ? "HPD asked again" : x.word === "FIX" ? "HPD wants a fix" : "To answer";
}

function AnswerButton({ x, onAnswer }: { x: NoticeItem; onAnswer: (omo: string) => void }) {
  return x.fixHref
    ? <a className="is-main" data-hpd-smoke="fc-ns-answer" href={x.fixHref}>Fix it</a>
    : <button type="button" className="is-main" data-hpd-smoke="fc-ns-answer" onClick={() => onAnswer(x.omo)}>Answer</button>;
}

const ORDER = ["Bronx", "Brooklyn", "Queens", "Manhattan", "Staten Island"];
const HEAD = 62, TABS = 54, ROW = 64, OPEN = 56, FOOT = 97;

/** How tall the list stands: as short as its rows, never more than about half the screen. */
export function noticeSheetHeight(o: { up: boolean; tabs: boolean; rows: number; open: boolean; screen: number }): number {
  if (!o.up) return HEAD;
  const full = HEAD + (o.tabs ? TABS : 0) + Math.max(1, o.rows) * ROW + (o.open ? OPEN : 0) + FOOT;
  return Math.min(full, Math.round(o.screen * (o.screen < 520 ? 0.55 : 0.485)));
}

/** Numbers that would cover each other step aside a little (two jobs in one building too). */
export function spreadPins(root: HTMLElement) {
  const pins = [...root.querySelectorAll<HTMLElement>(".fc-pin.is-num")].map((el) => { el.style.transition = "none"; el.style.removeProperty("--nx"); el.style.removeProperty("--ny"); const r = el.parentElement!.getBoundingClientRect(); return { el, x0: r.left, y0: r.top, x: r.left, y: r.top }; });
  const GAP = 37;
  // They step aside inside the part of the map you see: under the top buttons, above the list (a pin is 35 px below its icon's top).
  const sheet = document.querySelector<HTMLElement>(".fc-nsheet"), bar = document.querySelector(".fc-borough-bar")?.getBoundingClientRect();
  const lo = (bar?.height ? bar.bottom : 70) + 2 - 35, hi = (sheet ? sheet.getBoundingClientRect().bottom - Number(sheet.dataset.h) : window.innerHeight) - 36 - 35;
  // A phone on its side: the list is on the left, the map you see is right of it.
  const side = window.innerWidth > window.innerHeight && window.innerHeight <= 520 && sheet?.classList.contains("is-up") ? sheet.getBoundingClientRect().right + 4 : -99;
  const low = side > 0 ? window.innerHeight - 98 - 36 - 35 : hi;
  const inside = pins.map((p) => p.y >= lo - 12 && p.y <= low + 12);
  for (let k = 0; k < 120; k++) {
    let moved = false;
    for (let a = 0; a < pins.length; a++) for (let b = a + 1; b < pins.length; b++) {
      const p = pins[a], q = pins[b];
      let dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy);
      if (l >= GAP) continue;
      if (l < 0.5) { dx = Math.cos(b); dy = Math.sin(b); l = 1; }
      const m = (GAP - Math.min(l, GAP)) / 2 + 0.1;
      p.x -= (dx / l) * m; p.y -= (dy / l) * m; q.x += (dx / l) * m; q.y += (dy / l) * m; moved = true;
    }
    pins.forEach((p, i) => { if (inside[i]) { p.y = Math.max(lo, Math.min(low, p.y)); p.x = Math.max(side, p.x); } });
    if (!moved) break;
  }
  for (const p of pins) { p.el.style.setProperty("--nx", `${Math.round(p.x - p.x0)}px`); p.el.style.setProperty("--ny", `${Math.round(p.y - p.y0)}px`); }
}

export function NoticeSheet({ kind, other, items, up, boro, on, loading, onUp, onBoro, onPick, onKind, onAnswer, onOpen, onMore, onClose }: { kind: "todo" | "again"; other: number; items: NoticeItem[]; up: boolean; boro: string; on: string; loading: boolean; onUp: (up: boolean) => void; onBoro: (b: string) => void; onPick: (omo: string) => void; onKind: (k: "todo" | "again") => void; onAnswer: (omo: string) => void; onOpen: (omo: string) => void; onMore: () => void; onClose: () => void }) {
  const body = useRef<HTMLDivElement>(null), from = useRef<number | null>(null), slid = useRef(false);
  const boros = ORDER.filter((b) => items.some((x) => x.borough === b));
  const rows = items.map((x, i) => ({ x, n: i + 1 })).filter(({ x }) => !boro || x.borough === boro);
  const tabs = boros.length > 1;
  const h = noticeSheetHeight({ up, tabs, rows: rows.length, open: Boolean(on), screen: typeof window === "undefined" ? 844 : window.innerHeight });
  // The job tapped on the map comes into view in the list.
  useEffect(() => { if (on && up) body.current?.querySelector(`[data-omo="${on}"]`)?.scrollIntoView({ block: "nearest" }); }, [on, up]);
  const words = kind === "again" ? "asked again" : "to answer";
  return (
    <section className={`fc-nsheet is-mini${up ? " is-up" : ""}`} role="region" aria-label="Notices on the map" data-hpd-smoke="fc-notice-chooser" data-h={h} style={{ height: h }}>
      <button type="button" className="fc-nsheet-head" aria-expanded={up} data-hpd-smoke="fc-nside-list"
        onPointerDown={(e) => { from.current = e.clientY; slid.current = false; e.currentTarget.setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { if (from.current === null) return; const d = e.clientY - from.current; if (Math.abs(d) > 24) { from.current = null; slid.current = true; if (d < 0 !== up) onUp(d < 0); } }}
        onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
        onClick={() => { if (slid.current) { slid.current = false; return; } onUp(!up); }}>
        <b data-hpd-smoke="fc-notice-chooser-title">{boro ? `${boro}: ` : ""}{loading && !items.length ? "…" : rows.length} {words}</b><span>{up ? "▼ Map" : "▲ Slide up"}</span>
      </button>
      {up ? null : <button type="button" className="fc-nsheet-x" aria-label="Back to all jobs" data-hpd-smoke="fc-notice-chooser-close" onClick={onClose}>✕</button>}
      {up ? <>
        {tabs ? <div className="fc-nsheet-tabs" role="group" aria-label="Borough">
          {["", ...boros].map((b) => <button key={b || "all"} type="button" aria-pressed={boro === b} data-hpd-smoke="fc-nsheet-boro" data-boro={b || "All"} onClick={() => onBoro(b)}>{b || "All"} {b ? items.filter((x) => x.borough === b).length : items.length}</button>)}
        </div> : null}
        <div className="fc-nsheet-body" ref={body} data-hpd-smoke="fc-nlist">
          {!rows.length ? <p>{loading ? "Loading your notices…" : "Nothing to answer. 🎉"}</p> : null}
          {rows.map(({ x, n }) => (
            <div key={x.omo} className={`fc-nsheet-row${x.omo === on ? " is-on" : ""}`} data-hpd-smoke="fc-nlist-row" data-omo={x.omo}>
              <div className="fc-nsheet-line">
                <button type="button" className="fc-nsheet-job" aria-pressed={x.omo === on} aria-label={`${n}. ${x.address}, ${lateWords(x)}: show it on the map`} data-hpd-smoke="fc-nlist-pick" onClick={() => onPick(x.omo)}>
                  <span className={`fc-nsheet-num${x.word === "LATE" || x.word === "FIX" ? " is-late" : ""}`}>{n}</span>
                  <span className="fc-nsheet-text"><b>{x.address}</b><small>{[x.borough, lateWords(x)].filter(Boolean).join(" · ")}</small></span>
                </button>
                <AnswerButton x={x} onAnswer={onAnswer} />
              </div>
              {x.omo === on ? <button type="button" className="fc-nsheet-open" data-hpd-smoke="fc-nlist-open" onClick={() => onOpen(x.omo)}>Open job {x.omo}</button> : null}
            </div>
          ))}
          <div className="fc-nsheet-foot">
            {other ? <button type="button" data-hpd-smoke="fc-nside-again" onClick={() => onKind(kind === "todo" ? "again" : "todo")}>{kind === "todo" ? `HPD asked again: ${other} ›` : `To answer: ${other} ›`}</button> : null}
            <button type="button" data-hpd-smoke="fc-notice-change" onClick={onMore}>More: payments, corrections, messages ›</button>
          </div>
        </div>
      </> : null}
    </section>
  );
}
