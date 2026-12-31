"use client";

// 📋 One bid at a time (owner, 31 Dec: the box "is just taking up too much space on the screen", picked 2): a slim bar with the bid to do
// next (‹ › go through them, the ones due today first; a tap opens the job). Swipe it up for every bid, one line each; swipe down and the
// map has the screen again. And "your day" when you open Bids: how many, how much, borough by borough.
import { useEffect, useRef, useState } from "react";
import { jobPictureSvg, shortJob } from "../../lib/job-icon";
import { canReadAloud, readAloud, stopReading } from "../../lib/read-aloud";

export type BidTile = { omo: string; address: string; boro: string; picture: string; label: string; more: number; price: string; dollars: number; when: string; today: boolean; state: "todo" | "hot" | "failed" | "sent" | "sending" | "nobid" };
export type BidDay = { key: string; name: string; left: number }; // a day with bids, or "all"
export type BidView = "bar" | "left" | "gone";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const STREET: Record<string, string> = { STREET: "St", AVENUE: "Ave", PARKWAY: "Pkwy", DRIVE: "Dr", BOULEVARD: "Blvd", PLACE: "Pl", ROAD: "Rd", TERRACE: "Ter", EAST: "E", WEST: "W", SOUTH: "S", NORTH: "N" };
// "307 EAST 54 STREET" -> "307 E 54 St"; "NORTH STREET" keeps its name.
export const shortAddress = (a: string) => a.trim().split(/\s+/).map((w, i, all) => {
  const dir = /^(EAST|WEST|SOUTH|NORTH)$/i.test(w), last = i === all.length - 1;
  if (STREET[w.toUpperCase()] && (dir ? i > 0 && i < all.length - 2 : last)) return STREET[w.toUpperCase()];
  return w.toLowerCase().replace(/(^|-)[a-z]/g, (c) => c.toUpperCase());
}).join(" ");

export const isLeft = (b: BidTile) => b.state === "todo" || b.state === "hot" || b.state === "failed";
// "$14,357+" = more than that: one of them has no price yet.
export const sumOf = (list: BidTile[]) => { const n = list.reduce((t, b) => t + b.dollars, 0); return n ? `${money(n)}${list.every((b) => b.dollars || b.state === "nobid") ? "" : "+"}` : ""; };
export const sentWords = (list: BidTile[]) => {
  const n = (s: BidTile["state"]) => list.filter((b) => b.state === s).length;
  return n("sending") ? `${n("sent") ? `✓ ${n("sent")} sent, ` : ""}✈ ${n("sending")} going` : `✓ ${n("sent")} sent`;
};
const Pic = ({ b, size }: { b: BidTile; size: number }) => <i className="fc-bl-pic" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: jobPictureSvg(b.picture, Math.round(size * 0.84)) }} />;
const nameOf = (b: BidTile) => (b.state === "failed" ? "Fax failed" : shortJob(b.label));
const sayBid = (b: BidTile) => `${b.omo}, ${b.label}, ${b.state === "nobid" ? "no bid" : b.price}, ${b.address}, ${b.state === "failed" ? "the fax failed" : b.state === "sent" ? "sent" : b.state === "sending" ? "going to HPD" : `due ${b.when}`}`;

// Pick a day (owner, 31 Dec: "I click on Tuesday, Monday disappeared; if I click all, all of them come in that black box").
function Days({ days, day, onDay }: { days: BidDay[]; day: string; onDay: (d: string) => void }) {
  return <div className={`fc-bl-days${days.length > 4 ? " is-many" : ""}`} role="group" aria-label="Which day" data-hpd-smoke="fc-bl-days">
    {days.map((d) => <button key={d.key} type="button" className={d.key === day ? "is-on" : ""} aria-pressed={d.key === day} aria-label={`${d.name}, ${d.left ? `${d.left} to send` : "all done"}`} data-hpd-smoke="fc-bl-day" data-day={d.key} onClick={() => onDay(d.key)}>
      {days.length > 4 && !/^(Today|All)$|\d/.test(d.name) ? (d.name === "Tomorrow" ? "Tmrw" : d.name.slice(0, 3)) : d.name} <b>{d.left || "✓"}</b></button>)}
  </div>;
}

const DAYS = 37, HEAD0 = 15, HEAD = 41, GAP = 3, END = 7;

export default function AllBids({ bids, days, day, onDay, room, small, current, view, onView, onCurrent, onPick, onMore, onHeight }: {
  bids: BidTile[]; days: BidDay[]; day: string; onDay: (d: string) => void; room: number; small: boolean; current: string; view: BidView; onView: (v: BidView) => void; onCurrent: (omo: string) => void; onPick: (omo: string) => void; onMore: () => void;
  onHeight: (h: number) => void;
}) {
  const GRAB = HEAD0 + (days.length ? DAYS : 0);
  const left = bids.filter(isLeft), gone = bids.filter((b) => !isLeft(b));
  const line = left.length ? left : gone; // nothing left to send: the bar goes through the sent ones
  const at = Math.max(0, line.findIndex((b) => b.omo === current)), one = line[at];
  const up = view !== "bar", list = view === "gone" ? gone : left;
  // One line each; two across when there are many or the screen is short, so there is nothing to scroll.
  const wide = small || list.length > 12 || GRAB + HEAD + list.length * (33 + GAP) + END > room;
  const rows = Math.ceil(list.length / (wide ? 2 : 1));
  // Two across: the address goes under the job when there is room for it.
  const under = wide && !small && GRAB + HEAD + rows * (41 + GAP) + END <= room, rowH = under ? 41 : wide ? 28 : 33;
  const slim = GRAB + (small ? 46 : 52), whole = GRAB + HEAD + Math.max(1, rows) * (rowH + GAP) + END, full = Math.min(room, whole);
  const target = up ? full : slim;
  const [dragH, setDragH] = useState<number | null>(null);
  const drag = useRef<{ x: number; y: number; h: number; way: "" | "up" | "side"; id: number } | null>(null);
  const dragged = useRef(false);
  const height = dragH ?? target, open = Math.min(1, Math.max(0, (height - slim) / Math.max(1, full - slim || 1)));
  const listShows = up || dragH !== null, barShows = !up || dragH !== null;
  useEffect(() => { if (one && one.omo !== current) onCurrent(one.omo); }, [one?.omo, current]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onHeight(target); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (by: number) => { const next = line[(at + by + line.length) % line.length]; if (next) onCurrent(next.omo); };
  const stop = (e: React.PointerEvent, done: boolean) => {
    const d = drag.current; drag.current = null;
    if (!d || !d.way) return;
    setDragH(null);
    window.setTimeout(() => { dragged.current = false; }, 60);
    if (!done) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.way === "side") { if (!up && Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); }
    else if (dy < -22 && !up) onView("left");
    else if (dy > 22 && up) onView("bar");
  };
  if (!one) return null;
  const scrolls = up && whole > room;
  return (
    <div className={`fc-bidall${small ? " is-small" : ""}${dragH !== null ? " is-dragging" : ""}${up ? " is-up" : ""}`} style={{ height }} data-view={view} data-hpd-smoke="fc-bidall"
      onPointerDown={(e) => { if (scrolls && (e.target as HTMLElement).closest(".fc-bl-rows")) return; drag.current = { x: e.clientX, y: e.clientY, h: height, way: "", id: e.pointerId }; }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.way) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return;
          d.way = Math.abs(dy) >= Math.abs(dx) ? "up" : "side"; dragged.current = true;
          try { e.currentTarget.setPointerCapture(d.id); } catch { /* old browser */ }
        }
        if (d.way === "up") setDragH(Math.min(full, Math.max(slim, d.h - dy)));
      }}
      onPointerUp={(e) => stop(e, true)} onPointerCancel={(e) => stop(e, false)}
      onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.stopPropagation(); e.preventDefault(); } }}>
      <button type="button" className="fc-bl-grab" aria-label={up ? "Put the list away" : "Show every bid"} aria-expanded={up} data-hpd-smoke="fc-bidbar-grab" onClick={() => onView(up ? "bar" : "left")}><i aria-hidden="true" /></button>
      {days.length ? <Days days={days} day={day} onDay={onDay} /> : null}
      {barShows ? <div className="fc-bidbar" style={{ top: GRAB, opacity: up || dragH !== null ? Math.max(0, 1 - open * 3) : 1 }} data-omo={one.omo} data-hpd-smoke="fc-bidbar">
        <button type="button" className="fc-bidbar-go" aria-label="The bid before" disabled={line.length < 2} data-hpd-smoke="fc-bidbar-prev" onClick={() => step(-1)}>‹</button>
        <button type="button" className={`fc-bidbar-one${one.today || one.state === "failed" ? " is-today" : ""}`} aria-label={`Open ${sayBid(one)}`} data-hpd-smoke="fc-bidbar-open" onClick={() => onPick(one.omo)}>
          <Pic b={one} size={small ? 38 : 44} />
          <span className="fc-bidbar-text"><b>{nameOf(one)}{one.more ? <small> +{one.more}</small> : null}</b><em><u>{one.state === "sent" ? "✓ Sent" : one.state === "sending" ? "✈ Going to HPD" : one.state === "nobid" ? "No bid" : one.when}</u> · {shortAddress(one.address)}</em></span>
          <strong>{one.state === "nobid" ? "" : one.price}</strong>
        </button>
        <button type="button" className="fc-bidbar-go" aria-label="The next bid" disabled={line.length < 2} data-hpd-smoke="fc-bidbar-next" onClick={() => step(1)}>›</button>
      </div> : null}
      {listShows ? <div className="fc-bl" style={{ top: GRAB, opacity: Math.min(1, dragH !== null ? open * 2.5 : 1) }} data-hpd-smoke="fc-bidlines">
        <div className="fc-bl-head">
          <button type="button" className={view === "gone" ? "" : "is-on"} aria-pressed={view !== "gone"} data-hpd-smoke="fc-bidall-left" onClick={() => onView("left")}>{left.length} to send</button>
          {gone.length ? <button type="button" className={`is-gone${view === "gone" ? " is-on" : ""}`} aria-pressed={view === "gone"} data-hpd-smoke="fc-bidall-gone" onClick={() => onView("gone")}>✓ {gone.length} done</button> : null}
          <button type="button" className="fc-bl-more" aria-label="The checklist, your bids, stats and history" data-hpd-smoke="fc-bids-collapse" onClick={onMore}>☰ More</button>
        </div>
        <div className={`fc-bl-rows${wide ? " is-two" : ""}${scrolls ? " is-long" : ""}`} style={{ maxHeight: full - GRAB - HEAD }}>
          {!list.length ? <p>✓ Nothing left to send</p> : list.map((b) => (
            <button key={b.omo} type="button" className={`fc-bl-row is-${b.state}${isLeft(b) && b.today ? " is-today" : ""}`} style={{ height: rowH }} aria-label={sayBid(b)} data-hpd-smoke="fc-bidall-tile" data-omo={b.omo} onClick={() => onPick(b.omo)}>
              <Pic b={b} size={wide ? 22 : 27} /><b>{nameOf(b)}{under ? <i>{shortAddress(b.address)}</i> : null}</b>
              {wide ? null : <><em>{shortAddress(b.address)}</em>{isLeft(b) ? <small>{b.when}</small> : null}</>}
              <strong>{b.state === "nobid" ? "No bid" : `${b.state === "sending" ? "✈ " : ""}${b.price}`}</strong>
            </button>
          ))}
        </div>
      </div> : null}
    </div>
  );
}

// 👋 Your day (owner, 31 Dec: "don't just start bidding: today we have this many bids, this money in Manhattan, this money in Bronx, and then go ahead").
export function DayCard({ bids, days, day, onDay, onStart, onClose }: { bids: BidTile[]; days: BidDay[]; day: string; onDay: (d: string) => void; onStart: (() => void) | null; onClose: () => void }) {
  const [talking, setTalking] = useState(false);
  useEffect(() => () => { stopReading(); }, []);
  const left = bids.filter(isLeft), gone = bids.filter((b) => b.state === "sent" || b.state === "sending"), today = left.filter((b) => b.today).length;
  const by = new Map<string, BidTile[]>();
  for (const b of left) by.set(b.boro || "Other", [...(by.get(b.boro || "Other") || []), b]);
  const rows = [...by].map(([boro, list]) => ({ boro, n: list.length, sum: sumOf(list), dollars: list.reduce((t, b) => t + b.dollars, 0) })).sort((a, b) => b.dollars - a.dollars || b.n - a.n);
  const s = (n: number) => `${n} bid${n === 1 ? "" : "s"}`;
  const due = !today ? "None due today" : today === left.length ? (today === 1 ? "It is due today" : "All due today") : `${today} due today, ${left.length - today} later`;
  const more = (x: string) => (x.endsWith("+") ? `more than ${x.slice(0, -1)}` : x);
  const name = day === "all" ? "" : days.find((d) => d.key === day)?.name || "";
  const words = left.length ? `${name && name !== "Today" ? `Due ${name}: ` : days.length && !name ? "All days: " : "Today you have "}${s(left.length)} to send${sumOf(left) ? `, ${more(sumOf(left))}` : ""}. ${due}. ${rows.map((r) => `${r.boro}: ${s(r.n)}${r.sum ? `, ${more(r.sum)}` : ""}.`).join(" ")}` : "";
  return (
    <div className="fc-bids-welcome fc-day" role="status" aria-label="Your day" data-hpd-smoke="fc-bids-welcome">
      <h3 data-hpd-smoke="fc-bids-welcome-count">{left.length ? <>{name || (days.length ? "All days" : "Today")}: {s(left.length)}{sumOf(left) ? <> · <em>{sumOf(left)}</em></> : null}</> : bids.length ? "✓ Every bid is done" : "No bids open right now"}</h3>
      <p data-hpd-smoke="fc-bids-welcome-due">{left.length ? (name ? `Only the ones due ${/^To/.test(name) ? name.toLowerCase() : name}` : due) : gone.length ? `${gone.length} sent${sumOf(gone) ? ` · ${sumOf(gone)}` : ""}` : "New ones show up here as soon as HPD sends them."}</p>
      {days.length ? <Days days={days} day={day} onDay={(d) => { stopReading(); setTalking(false); onDay(d); }} /> : null}
      {rows.length ? <ul>{rows.map((r) => <li key={r.boro} data-hpd-smoke="fc-day-boro"><span>{r.boro}</span><small>{s(r.n)}</small><b>{r.sum || "Price?"}</b></li>)}</ul> : null}
      <div>
        {left.length && onStart ? <button type="button" className="is-go" data-hpd-smoke="fc-bids-welcome-start" onClick={onStart}>▶ {name ? `Start ${name}` : "Start bidding"}</button> : null}
        {left.length && canReadAloud() ? <button type="button" className={talking ? "is-on" : ""} aria-label={talking ? "Stop reading" : "Read it to me"} data-hpd-smoke="fc-day-say" onClick={() => { if (talking) { stopReading(); setTalking(false); } else if (readAloud(words, () => setTalking(false))) setTalking(true); }}>{talking ? "⏹" : "🔊"}</button> : null}
        <button type="button" className="is-later" aria-label="Close" data-hpd-smoke="fc-bids-welcome-later" onClick={onClose}>✕</button>
      </div>
    </div>
  );
}
