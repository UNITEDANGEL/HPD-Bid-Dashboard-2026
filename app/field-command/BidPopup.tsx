"use client";

// 🏠 The pop-up of a bid pin (owner's pick B1, 30 Dec: "I want like B but also with HPD pages"): the building on top, HPD's real
// work page open right there, the price and the chance, then Open bid, Listen and Route. The work page is the default (owner,
// 30 Dec: "the default is gonna be the work description page ... sometimes the third and the fourth"): page 3, and page 4 under
// it when the work goes on there. HPD's other pages (tenant, order, bid form) stay behind one small button. Nothing here saves or sends: that stays on the bid's own screen, with its two taps.
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { pagePictures } from "./ItbPages";
import { buildingPhoto, streetViewLink, streetViewPicture } from "../../lib/building-photo";
import { listFieldEvidenceLite, type FieldMedia } from "../../lib/field-photo-store";
import { countStreetViewPicture, streetViewBudget } from "../../lib/street-view-budget";
import { usePinchZoom } from "../../lib/use-pinch-zoom";
import { canReadAloud, readAloud, stopReading } from "../../lib/read-aloud";
import { drivingLink } from "../../lib/driving-link";
import type { BidPlace } from "../../lib/bid-place";

type Page = { page: number; url: string };
const S = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

export default function BidPopup({ omo, address, where, place, work, due, urgent, point, pdfUrl, pageCount, descPages, price, say, state, at, of, from, onGo, onOpen, onClose }: {
  omo: string; address: string; where: string; place: BidPlace; work: string; due: string; urgent: boolean; point: { lat: number; lng: number } | null;
  pdfUrl: string; pageCount: number; descPages: number[]; price: ReactNode; say: string; state: string;
  // 👉 Swipe to the next bid (owner, 30 Dec: "Add swipe"), most urgent first; from = which side this one slides in from.
  at: number; of: number; from: number; onGo: (step: number) => void; onOpen: () => void; onClose: () => void;
}) {
  // The building (owner, 30 Dec: "I want to see building image also like before, make better"): your own photo first, else
  // Google's; undefined = still looking, null = none there. look = the photo open big.
  const [photo, setPhoto] = useState<{ url: string; date: string; own: boolean; pano: string; heading?: number } | null | undefined>(undefined);
  const [look, setLook] = useState(false);
  const pic = usePinchZoom();
  const counted = useRef("");
  const [pages, setPages] = useState<Page[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [other, setOther] = useState(0); // one of HPD's other pages; 0 = the work
  const [more, setMore] = useState(false); // the row of other pages is open
  const [tall, setTall] = useState(false); // the page open bigger
  const [moved, setMoved] = useState(false); // you touched the page: the "+ page 4 below" tag goes away
  const [talking, setTalking] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const { zoom, openAt, bind } = usePinchZoom();
  const lat = point?.lat, lng = point?.lng;
  const workPages = pages?.filter((p) => descPages.includes(p.page)) || [];
  const otherPages = pages?.filter((p) => !descPages.includes(p.page)) || [];

  // Google's picture of the building, only within the free monthly count (lib/street-view-budget.ts), like the job card.
  useEffect(() => {
    let live = true;
    setPhoto(undefined); setLook(false);
    void (async () => {
      const mine = await listFieldEvidenceLite(`BID-${omo}`).then((rows) => buildingPhoto(rows as FieldMedia[])).catch(() => null);
      if (!live) return;
      if (mine?.dataUrl) { setPhoto({ url: mine.dataUrl, date: "", own: true, pano: "" }); return; }
      const p = lat !== undefined && lng !== undefined && (await streetViewBudget()).allowed ? await streetViewPicture({ lat, lng }) : null;
      if (live) setPhoto(p ? { url: p.url, date: p.date, own: false, pano: p.pano, heading: p.heading } : null);
    })().catch(() => { if (live) setPhoto(null); });
    return () => { live = false; };
  }, [omo, lat, lng]);
  const openLook = () => {
    setLook(true); setMore(false);
    window.setTimeout(() => pic.openAt(1.7, (box) => { box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2; box.scrollTop = (box.scrollHeight - box.clientHeight) / 2; }), 60);
  };
  const credit = photo ? (photo.own ? "Your photo" : `Google Street View${photo.date ? ` · ${photo.date}` : ""}`) : "";
  const around = streetViewLink(point, photo?.pano || "", photo?.heading);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    setPages(null); setFailed(false); setOther(0); setMore(false); setTall(false); setMoved(false); setVoiceNote("");
    if (!pdfUrl) { setFailed(true); return; }
    pagePictures(pdfUrl, Array.from({ length: pageCount }, (_, i) => i + 1)).then((pics) => {
      if (!live) return;
      const out = pics.map((p) => { const url = URL.createObjectURL(p.blob); made.push(url); return { page: p.page, url }; });
      if (out.length) setPages(out); else setFailed(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [pdfUrl, pageCount]);
  useEffect(() => { setTalking(false); return () => { stopReading(); }; }, [omo]);
  // The work opens on HPD's words, big enough to read; every other page opens whole, at its top.
  const toPage = (n: number) => {
    setOther(n); setLook(false);
    if (n) setMore(true);
  };
  const start = () => openAt(other ? 1 : 1.35, (box) => {
    // "Job Description:" sits a fifth of the way down page 3; on the order form (page 2, when page 3 is empty) past the middle.
    const img = box.querySelector("img"), first = workPages[0]?.page;
    box.scrollLeft = other ? 0 : box.scrollWidth * 0.02;
    box.scrollTop = other || !img ? 0 : img.offsetHeight * (first === 2 ? 0.54 : first === 3 ? 0.205 : 0);
  });
  const listen = () => {
    setVoiceNote("");
    if (talking) { stopReading(); setTalking(false); return; }
    if (say && readAloud(say, () => setTalking(false), undefined, () => { setTalking(false); setVoiceNote("The phone didn't start the voice. Turn the ringer on and the volume up, then tap again."); })) setTalking(true);
  };
  const name = (n: number) => (n === 1 ? "Invitation" : n === 2 ? "Order" : n === pageCount ? "Bid form" : `Page ${n}`);
  // The card follows the finger; far enough = the next one. Not on HPD's page: there a finger moves the page.
  const card = useRef<HTMLElement | null>(null);
  const drag = useRef<{ x: number; y: number; dx: number; side: boolean } | null>(null);
  const slide = (dx: number, ms = 0) => { const el = card.current; if (el) { el.style.transition = ms ? `transform ${ms}ms ease-out` : "none"; el.style.transform = dx ? `translateX(${dx}px)` : ""; } };
  const can = (step: number) => at + step >= 0 && at + step < of;
  const touch = {
    onTouchStart: (e: TouchEvent) => { drag.current = of < 2 || e.touches.length !== 1 || (e.target as HTMLElement).closest(".fc-pop-paper, .fc-pop-more") ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, side: false }; },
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
  // The address, the time left and the close sit on the photo (owner, 30 Dec: "I want to see the building image like before",
  // picked A), so the photo is big and the page keeps its room. No photo there = the red bar, as before.
  const over = photo !== null && !look && !tall;
  const shown = other ? otherPages.filter((p) => p.page === other) : workPages;

  return (
    <section ref={card} {...touch} className={`fc-pop${shown.length && !look ? " is-page" : ""}${tall && !look ? " is-tall" : ""}${look ? " is-look" : ""}${over ? " is-over" : ""}${from > 0 ? " from-right" : from < 0 ? " from-left" : ""}`} role="dialog" aria-label={`Bid ${omo}`} data-hpd-smoke="fc-pop" data-omo={omo}>
      {photo || photo === undefined ? (
        <div className="fc-pop-photo" data-hpd-smoke="fc-pop-building">
          {photo ? (
            <div className={look ? "fc-pop-paper" : "fc-pop-shot"} {...(look ? pic.bind : {})}>
              <img src={photo.url} alt={`Building at ${address}`} role="button" tabIndex={0} aria-label={look ? "The building, open big" : "Open the building photo big"} data-hpd-smoke="fc-pop-photo" style={look ? { width: `${pic.zoom * 100}%` } : undefined}
                onClick={() => { if (!look) openLook(); }} onKeyDown={(e) => { if (e.key === "Enter" && !look) openLook(); }}
                onLoad={() => { if (!photo.own && counted.current !== photo.url) { counted.current = photo.url; countStreetViewPicture(); } }} onError={() => setPhoto(null)} />
            </div>
          ) : <p role="status">Getting the building…</p>}
          {photo && !over ? <i data-hpd-smoke="fc-pop-credit">{credit}</i> : null}
          {photo ? <span className="fc-pop-photo-do">
            {around && look ? <a href={around} target="_blank" rel="noreferrer" data-hpd-smoke="fc-pop-360">360° view</a> : null}
            <button type="button" aria-label={look ? "Smaller photo" : "Bigger photo"} data-hpd-smoke="fc-pop-look" onClick={() => (look ? setLook(false) : openLook())}>{look ? "▾ Smaller" : <S d="M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6" />}</button>
          </span> : null}
        </div>
      ) : null}
      <header className={urgent ? "is-urgent" : ""}>
        <span className="fc-pop-top"><b className="fc-pop-due" data-hpd-smoke="fc-pop-due">{due}</b><button type="button" aria-label="Close" data-hpd-smoke="fc-pop-close" onClick={onClose}>✕</button></span>
        <span className="fc-pop-name"><b data-hpd-smoke="fc-pop-address">{address}</b><small>{where}{of > 1 ? <i data-hpd-smoke="fc-pop-count">{` · ${at + 1} of ${of}`}</i> : null}{photo && over ? <i className="fc-pop-credit" data-hpd-smoke="fc-pop-credit">{credit}</i> : null}</small></span>
      </header>
      <div className="fc-pop-body">
        {!look ? <div className="fc-pop-bar">
          <p className={`fc-pop-place is-${place.kind || "none"}`} data-hpd-smoke="fc-pop-place"><b>{place.label || "Place not named"}</b><small>{place.kind ? place.detail : "Read HPD's page"}</small></p>
          {otherPages.length ? <button type="button" aria-expanded={more} data-hpd-smoke="fc-pop-others" onClick={() => { if (more) { setMore(false); setOther(0); } else setMore(true); }}>{more ? "▾ Hide" : "Other pages"}</button> : null}
        </div> : null}
        {more && !look ? <div className="fc-pop-more" data-hpd-smoke="fc-pop-more">
          <button type="button" data-hpd-smoke="fc-pop-num" aria-current={!other ? "page" : undefined} onClick={() => toPage(0)}>Work</button>
          {otherPages.map((p) => <button key={p.page} type="button" data-hpd-smoke="fc-pop-num" aria-current={p.page === other ? "page" : undefined} onClick={() => toPage(p.page)}>{p.page}{otherPages.length < 4 ? ` ${name(p.page)}` : ""}</button>)}
        </div> : null}
        {!pages && !look ? <p className="fc-pop-work" data-hpd-smoke="fc-pop-work">{work}</p> : null}
        {!pages ? <p className="fc-pop-wait" data-hpd-smoke="fc-pop-wait">{failed ? "HPD's pages aren't on this phone. Tap Open bid." : "Getting HPD's work page…"}</p> : null}
        {shown.length && !look ? (
          <div className="fc-pop-big" data-hpd-smoke="fc-pop-big" onPointerDown={(e) => { if ((e.target as HTMLElement).closest(".fc-pop-paper")) setMoved(true); }}>
            <div className="fc-pop-paper" {...bind} data-hpd-smoke="fc-pop-paper">{shown.map((p, i) => <img key={p.page} src={p.url} alt={`HPD's page ${p.page} of ${omo}`} data-page={p.page} style={{ width: `${zoom * 100}%` }} onLoad={i ? undefined : start} />)}</div>
            <span className="fc-pop-paper-do">
              {!other && !moved && workPages.length > 1 ? <i data-hpd-smoke="fc-pop-two">+ page {workPages.slice(1).map((p) => p.page).join(", ")} below</i> : null}
              <button type="button" aria-pressed={tall} aria-label={tall ? "Smaller page" : "Bigger page"} data-hpd-smoke="fc-pop-tall" onClick={() => setTall(!tall)}><S d={tall ? "M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6" : "M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6"} /></button>
            </span>
          </div>
        ) : null}
        {state ? <p className="fc-pop-state" data-hpd-smoke="fc-pop-state">{state}</p> : price}
        {voiceNote ? <p className="fc-pop-wait" role="status">{voiceNote}</p> : null}
        <div className="fc-pop-do">
          {of > 1 ? <button type="button" className="is-nav" aria-label="The bid before" data-hpd-smoke="fc-pop-prev" disabled={!can(-1)} onClick={() => onGo(-1)}>‹</button> : null}
          <button type="button" className="is-open" data-hpd-smoke="fc-pop-open" onClick={onOpen}>Open bid</button>
          {say && canReadAloud() ? <button type="button" data-hpd-smoke="fc-pop-listen" onClick={listen}><S d={talking ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"} />{talking ? "Stop" : "Listen"}</button> : null}
          {road ? <a href={road} target="_blank" rel="noreferrer" data-hpd-smoke="fc-pop-route"><S d="M12 21s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12zM12 7v4M10 9h4" />Route</a> : null}
          {of > 1 ? <button type="button" className="is-nav" aria-label="The next bid" data-hpd-smoke="fc-pop-next" disabled={!can(1)} onClick={() => onGo(1)}>›</button> : null}
        </div>
      </div>
    </section>
  );
}
