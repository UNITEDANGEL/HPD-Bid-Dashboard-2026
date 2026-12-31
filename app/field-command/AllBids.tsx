"use client";

// 📋 Every bid on one screen (owner, 31 Dec: "I don't like the bids are cluttered together", "I want to see all bids no clutter";
// picked A): what's left to send first, each with its picture, price, address and time; the ones sent small and green; the money of
// both. The tiles get smaller when there are many or the screen is short, so there is nothing to scroll.
import { useEffect, useRef, useState } from "react";
import { jobPictureSvg } from "../../lib/job-icon";

export type BidTile = { omo: string; address: string; picture: string; label: string; price: string; dollars: number; due: string; dueDay: string; state: "todo" | "hot" | "failed" | "sent" | "sending" | "nobid" };

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const STREET: Record<string, string> = { STREET: "St", AVENUE: "Ave", PARKWAY: "Pkwy", DRIVE: "Dr", BOULEVARD: "Blvd", PLACE: "Pl", ROAD: "Rd", TERRACE: "Ter", EAST: "E", WEST: "W", SOUTH: "S", NORTH: "N" };
// "307 EAST 54 STREET" -> "307 E 54 St"; "NORTH STREET" keeps its name.
export const shortAddress = (a: string) => a.trim().split(/\s+/).map((w, i, all) => {
  const dir = /^(EAST|WEST|SOUTH|NORTH)$/i.test(w), last = i === all.length - 1;
  if (STREET[w.toUpperCase()] && (dir ? i > 0 && i < all.length - 2 : last)) return STREET[w.toUpperCase()];
  return w.toLowerCase().replace(/(^|-)[a-z]/g, (c) => c.toUpperCase());
}).join(" ");

const HEAD = 34, GAP = 5, PAD = 16;
const LOOKS = [
  { name: "big", tile: 108, tileH: 47, chip: 78, chipH: 32 },
  { name: "mid", tile: 82, tileH: 38, chip: 41, chipH: 28 },
  { name: "low", tile: 70, tileH: 28, chip: 41, chipH: 26 },
];
const fit = (width: number, min: number) => Math.max(1, Math.floor((width + GAP) / (min + GAP)));

export default function AllBids({ bids, room, onPick, onFold }: { bids: BidTile[]; room: number; onPick: (omo: string) => void; onFold: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - PAD));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const left = bids.filter((b) => b.state === "todo" || b.state === "hot" || b.state === "failed");
  const gone = bids.filter((b) => !left.includes(b));
  const count = (s: BidTile["state"]) => gone.filter((b) => b.state === s).length;
  const long = gone.some((b) => b.price.length > 6);
  const sized = LOOKS.map((l) => {
    const cols = fit(width, l.tile), chips = fit(width, long ? Math.max(l.chip, 52) : l.chip);
    const rows = Math.ceil(left.length / cols), chipRows = Math.ceil(gone.length / chips);
    return { ...l, cols, chips, height: PAD + HEAD + rows * (l.tileH + GAP) + (gone.length ? 24 + chipRows * (l.chipH + GAP) : 0) };
  });
  const look = sized.find((l) => l.height <= room) || sized[sized.length - 1];
  const sum = (list: BidTile[]) => { const n = list.reduce((t, b) => t + b.dollars, 0); return n ? `${money(n)}${list.every((b) => b.dollars || b.state === "nobid") ? "" : "+"}` : ""; };
  const pic = (b: BidTile, size: number) => <i className="fc-bidall-pic" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: jobPictureSvg(b.picture as Parameters<typeof jobPictureSvg>[0], Math.round(size * 0.82)) }} />;
  const big = look.name === "big";
  const goneWords = [count("sent") && `✓ ${count("sent")} sent`, count("sending") && `✈ ${count("sending")} sending`, count("nobid") && `✕ ${count("nobid")} no bid`].filter(Boolean).join(" · ");
  return (
    <div ref={ref} className={`fc-bidall is-${look.name}`} style={{ maxHeight: room }} data-hpd-smoke="fc-bidall">
      <div className="fc-bidall-head">
        <b data-hpd-smoke="fc-bidall-left">{left.length ? `${left.length} to send` : "✓ Nothing left to send"}</b><span>{sum(left)}</span>
        <button type="button" aria-label="Fold the bids away and see the whole map" data-hpd-smoke="fc-bidall-fold" onClick={onFold}>▼ Map</button>
      </div>
      {left.length ? <div className="fc-bidall-grid" style={{ gridTemplateColumns: `repeat(${look.cols}, minmax(0, 1fr))` }}>
        {left.map((b) => (
          <button key={b.omo} type="button" className={`fc-bidall-tile is-${b.state}`} style={{ height: look.tileH }} data-hpd-smoke="fc-bidall-tile" data-omo={b.omo}
            aria-label={`${b.omo}, ${b.label}, ${b.price}, ${b.address}, ${b.state === "failed" ? "the fax failed" : `due ${b.dueDay}`}`} onClick={() => onPick(b.omo)}>
            {big ? <><span>{pic(b, 21)}<b>{b.price}</b><small>{b.state === "failed" ? "Fax ✗" : b.due}</small></span><em>{shortAddress(b.address)}</em></>
              : look.name === "mid" ? <span>{pic(b, 22)}<span className="fc-bidall-two"><b>{b.price}</b><small>{b.state === "failed" ? "Fax failed" : b.dueDay}</small></span></span>
              : <span>{pic(b, 16)}<b>{b.price}</b></span>}
          </button>
        ))}
      </div> : null}
      {gone.length ? <>
        <div className="fc-bidall-head is-gone"><b data-hpd-smoke="fc-bidall-gone">{goneWords}</b><span>{sum(gone)}</span></div>
        <div className="fc-bidall-grid" style={{ gridTemplateColumns: `repeat(${look.chips}, minmax(0, 1fr))` }}>
          {gone.map((b) => (
            <button key={b.omo} type="button" className={`fc-bidall-chip is-${b.state}`} style={{ height: look.chipH }} data-hpd-smoke="fc-bidall-chip" data-omo={b.omo}
              aria-label={`${b.omo}, ${b.label}, ${b.address}, ${b.state === "nobid" ? "no bid" : `${b.price}, ${b.state}`}`} onClick={() => onPick(b.omo)}>
              {big ? pic(b, 19) : null}<b>{b.state === "nobid" ? "No bid" : b.price}</b>{big && b.state !== "nobid" ? <small>{b.state === "sent" ? "✓" : "✈"}</small> : null}
            </button>
          ))}
        </div>
      </> : null}
    </div>
  );
}
