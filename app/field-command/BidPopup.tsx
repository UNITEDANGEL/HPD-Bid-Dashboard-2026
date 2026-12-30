"use client";

// 🏠 The pop-up of a bid pin (owner's pick B1, 30 Dec: "I want like B but also with HPD pages"): the building on top, HPD's real
// pages under it (tap one: it opens big right there, 1 2 3 4 goes to any page), the price and the chance, then Open bid,
// Listen and Route. Nothing here saves or sends: that stays on the bid's own screen, with its two taps.
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { pagePictures } from "./ItbPages";
import { streetViewPicture } from "../../lib/building-photo";
import { countStreetViewPicture, streetViewBudget } from "../../lib/street-view-budget";
import { usePinchZoom } from "../../lib/use-pinch-zoom";
import { canReadAloud, readAloud, stopReading } from "../../lib/read-aloud";
import { drivingLink } from "../../lib/driving-link";

type Page = { page: number; url: string };
const S = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

export default function BidPopup({ omo, address, where, work, due, urgent, point, pdfUrl, pageCount, descPages, price, say, state, at, of, from, onGo, onOpen, onClose }: {
  omo: string; address: string; where: string; work: string; due: string; urgent: boolean; point: { lat: number; lng: number } | null;
  pdfUrl: string; pageCount: number; descPages: number[]; price: ReactNode; say: string; state: string;
  // 👉 Swipe to the next bid (owner, 30 Dec: "Add swipe"), most urgent first; from = which side this one slides in from.
  at: number; of: number; from: number; onGo: (step: number) => void; onOpen: () => void; onClose: () => void;
}) {
  const [photo, setPhoto] = useState<{ url: string; date: string } | null>(null);
  const counted = useRef("");
  const [pages, setPages] = useState<Page[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(0); // the page open big; 0 = the small ones
  const [talking, setTalking] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const { zoom, zoomTo, bind } = usePinchZoom();
  const lat = point?.lat, lng = point?.lng;
  const workPage = descPages[0] || 3;

  // Google's picture of the building, only within the free monthly count (lib/street-view-budget.ts), like the job card.
  useEffect(() => {
    let live = true;
    setPhoto(null);
    if (lat !== undefined && lng !== undefined) void streetViewBudget().then((b) => (b.allowed ? streetViewPicture({ lat, lng }) : null)).then((p) => { if (live && p) setPhoto({ url: p.url, date: p.date }); }).catch(() => {});
    return () => { live = false; };
  }, [lat, lng]);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    setPages(null); setFailed(false); setBig(0); setVoiceNote("");
    if (!pdfUrl) { setFailed(true); return; }
    pagePictures(pdfUrl, Array.from({ length: pageCount }, (_, i) => i + 1)).then((pics) => {
      if (!live) return;
      const out = pics.map((p) => { const url = URL.createObjectURL(p.blob); made.push(url); return { page: p.page, url }; });
      if (out.length) setPages(out); else setFailed(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [pdfUrl, pageCount]);
  useEffect(() => { setTalking(false); return () => { stopReading(); }; }, [omo]);
  // The work page opens on the work, a little bigger; every other page opens at its top.
  const toPage = (n: number) => {
    setBig(n);
    zoomTo(1);
    window.setTimeout(() => {
      const box = bind.ref.current;
      if (!box) return;
      if (descPages.includes(n)) { zoomTo(1.45); window.setTimeout(() => { box.scrollLeft = box.scrollWidth * 0.02; box.scrollTop = n === workPage ? box.scrollHeight * 0.1 : 0; }, 60); }
      else { box.scrollLeft = 0; box.scrollTop = 0; }
    }, 60);
  };
  const listen = () => {
    setVoiceNote("");
    if (talking) { stopReading(); setTalking(false); return; }
    if (say && readAloud(say, () => setTalking(false), undefined, () => { setTalking(false); setVoiceNote("The phone didn't start the voice. Turn the ringer on and the volume up, then tap again."); })) setTalking(true);
  };
  const name = (n: number) => (descPages.includes(n) ? "The work" : n === 1 ? "Invitation" : n === 2 ? "Order" : `Page ${n}`);
  // The card follows the finger; far enough = the next one. Not on HPD's page: there a finger moves the page.
  const card = useRef<HTMLElement | null>(null);
  const drag = useRef<{ x: number; y: number; dx: number; side: boolean } | null>(null);
  const slide = (dx: number, ms = 0) => { const el = card.current; if (el) { el.style.transition = ms ? `transform ${ms}ms ease-out` : "none"; el.style.transform = dx ? `translateX(${dx}px)` : ""; } };
  const can = (step: number) => at + step >= 0 && at + step < of;
  const touch = {
    onTouchStart: (e: TouchEvent) => { drag.current = of < 2 || e.touches.length !== 1 || (e.target as HTMLElement).closest(".fc-pop-paper") ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, side: false }; },
    onTouchMove: (e: TouchEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.touches[0].clientX - d.x, dy = e.touches[0].clientY - d.y;
      if (!d.side && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; } // up or down, not a swipe
      if (Math.abs(dx) > 10) d.side = true;
      d.dx = dx;
      if (d.side) slide(can(dx < 0 ? 1 : -1) ? dx : dx * 0.2); // nothing on that side: it pulls back
    },
    onTouchEnd: () => {
      const d = drag.current;
      drag.current = null;
      if (!d?.side) return;
      const step = d.dx < 0 ? 1 : -1;
      if (Math.abs(d.dx) > 55 && can(step)) onGo(step); else slide(0, 180);
    },
    onTouchCancel: () => { drag.current = null; slide(0, 180); },
  };
  const road = point ? drivingLink(point) : null;
  const shown = pages?.find((p) => p.page === big);

  return (
    <section ref={card} {...touch} className={`fc-pop${big ? " is-page" : ""}${photo ? " has-photo" : ""}${from > 0 ? " from-right" : from < 0 ? " from-left" : ""}`} role="dialog" aria-label={`Bid ${omo}`} data-hpd-smoke="fc-pop" data-omo={omo}>
      <header className={urgent ? "is-urgent" : ""}>
        {photo ? <img src={photo.url} alt={`Building at ${address}`} data-hpd-smoke="fc-pop-photo" onLoad={() => { if (counted.current !== photo.url) { counted.current = photo.url; countStreetViewPicture(); } }} onError={() => setPhoto(null)} /> : null}
        <span className="fc-pop-top"><b className="fc-pop-due" data-hpd-smoke="fc-pop-due">{due}</b><button type="button" aria-label="Close" data-hpd-smoke="fc-pop-close" onClick={onClose}>✕</button></span>
        <span className="fc-pop-name"><b data-hpd-smoke="fc-pop-address">{address}</b><small>{where}</small>{photo ? <i>Google Street View{photo.date ? ` · ${photo.date}` : ""}</i> : null}</span>
      </header>
      <div className="fc-pop-body">
        {!big ? <p className="fc-pop-work" data-hpd-smoke="fc-pop-work">{work}</p> : null}
        {pages && !big ? (
          <div className="fc-pop-pages" style={{ gridTemplateColumns: `repeat(${Math.min(4, pages.length)}, minmax(0, 1fr))` }}>
            {pages.map((p) => (
              <button key={p.page} type="button" className={p.page === workPage ? "is-work" : ""} data-hpd-smoke="fc-pop-page" aria-label={`Open page ${p.page}: ${name(p.page)}`} onClick={() => toPage(p.page)}>
                <span style={{ backgroundImage: `url(${p.url})` }} /><b>{p.page} {name(p.page)}</b>
              </button>
            ))}
          </div>
        ) : null}
        {!pages ? <p className="fc-pop-wait" data-hpd-smoke="fc-pop-wait">{failed ? "HPD's pages aren't on this phone. Tap Open bid." : "Getting HPD's pages…"}</p> : null}
        {big && pages ? (
          <div className="fc-pop-big" data-hpd-smoke="fc-pop-big">
            <div className="fc-pop-nums"><b>Page {big} of {pages.length}</b>
              {pages.map((p) => <button key={p.page} type="button" data-hpd-smoke="fc-pop-num" aria-current={p.page === big ? "page" : undefined} aria-label={`Page ${p.page}`} onClick={() => toPage(p.page)}>{p.page}</button>)}
              <button type="button" aria-label="Back to the building" data-hpd-smoke="fc-pop-small" onClick={() => setBig(0)}>▾</button>
            </div>
            <div className="fc-pop-paper" {...bind} data-hpd-smoke="fc-pop-paper">{shown ? <img src={shown.url} alt={`HPD's page ${big} of ${omo}`} style={{ width: `${zoom * 100}%` }} /> : null}</div>
          </div>
        ) : null}
        {state ? <p className="fc-pop-state" data-hpd-smoke="fc-pop-state">{state}</p> : price}
        {voiceNote ? <p className="fc-pop-wait" role="status">{voiceNote}</p> : null}
        {of > 1 ? <div className="fc-pop-nav" data-hpd-smoke="fc-pop-nav">
          <button type="button" aria-label="The bid before" data-hpd-smoke="fc-pop-prev" disabled={!can(-1)} onClick={() => onGo(-1)}>‹</button>
          <b data-hpd-smoke="fc-pop-count">{at + 1} of {of}{can(1) ? " · swipe for the next" : " · last one"}</b>
          <button type="button" aria-label="The next bid" data-hpd-smoke="fc-pop-next" disabled={!can(1)} onClick={() => onGo(1)}>›</button>
        </div> : null}
        <div className="fc-pop-do">
          <button type="button" className="is-open" data-hpd-smoke="fc-pop-open" onClick={onOpen}>Open bid</button>
          {say && canReadAloud() ? <button type="button" data-hpd-smoke="fc-pop-listen" onClick={listen}><S d={talking ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"} />{talking ? "Stop" : "Listen"}</button> : null}
          {road ? <a href={road} target="_blank" rel="noreferrer" data-hpd-smoke="fc-pop-route"><S d="M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 7v4M10 9h4" />Route</a> : null}
        </div>
      </div>
    </section>
  );
}
