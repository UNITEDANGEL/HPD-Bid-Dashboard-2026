"use client";

// The invitation's own job-description pages (2 and 3 of HPD's PDF) as pictures in the bid card, so the
// wording, tables and sketches read exactly as HPD wrote them. Tap a page to open it full screen
// (pinch to zoom); "All pages" shows the whole invitation.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getPages, prunePages, putPages } from "../../lib/page-cache";
import { usePinchZoom } from "../../lib/use-pinch-zoom";
import { canReadAloud, readAloud, stopReading } from "../../lib/read-aloud";

type Rendered = { page: number; url: string };

async function drawPages(pdfUrl: string, pages: number[]): Promise<{ page: number; blob: Blob }[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const res = await fetch(pdfUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const task = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()), stopAtErrors: false });
  const doc = await task.promise;
  const out: { page: number; blob: Blob }[] = [];
  try {
    for (const n of pages.filter((p) => p >= 1 && p <= doc.numPages)) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.max(1, Math.min(2.4, 1300 / base.width)) });
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.88));
      if (blob) out.push({ page: n, blob });
    }
    return out;
  } finally {
    await task.destroy();
  }
}

// Pages already drawn come from the phone (lib/page-cache); only the missing ones are drawn (and kept).
// The PDF is only downloaded when a page is missing.
export async function pagePictures(pdfUrl: string, pages: number[]): Promise<{ page: number; blob: Blob }[]> {
  void prunePages();
  const kept = await getPages(pdfUrl, pages);
  const missing = pages.filter((p) => !kept.has(p));
  let drawn: { page: number; blob: Blob }[] = [];
  if (missing.length) {
    drawn = await drawPages(pdfUrl, missing);
    void putPages(pdfUrl, drawn);
  }
  const all = new Map<number, Blob>([...kept, ...drawn.map((d) => [d.page, d.blob] as [number, Blob])]);
  return pages.filter((p) => all.has(p)).map((p) => ({ page: p, blob: all.get(p)! }));
}

async function renderPages(pdfUrl: string, pages: number[]) {
  const pics = await pagePictures(pdfUrl, pages);
  return { pages: pics.map((p) => ({ page: p.page, url: URL.createObjectURL(p.blob) })) as Rendered[] };
}

// The pages a bid card shows: HPD's form (page 2) and every page the job description is on (3, 4+).
export const bidPages = (pageCount: number, descPages?: number[]) => [...new Set([2, ...(descPages?.length ? descPages : [3])])].filter((p) => p <= pageCount).sort((a, b) => a - b);

// Where HPD types the work on a page, as a part of its height: page 3's "Job Description:" near the top; on the order
// form (page 2, when page 3 is empty: ER09499) the "WORK DESCRIPTION" box a little past the middle.
const workAt = (page: number) => (page === 2 ? 0.56 : 0.12);
// Where the work ends on page 3 (owner, 6 Nov: "slow down the scrolling on the work description page and stay on the
// work description, you don't need to go down"): the "Job Description:" box starts about 22% down, each typed line is
// about 2% of the page, ~72 letters a line; HPD's standard notes come after it. Not known: the first half of the page.
export const workEndAt = (descChars?: number) => (descChars && descChars > 0 ? Math.min(0.7, 0.22 + (Math.ceil(descChars / 72) + 3) * 0.0195) : 0.45);

// Read along (owner, 5 Nov: "scroll it slowly left and right, read the whole description, like I'm scrolling it"): the
// zoomed page pans slowly across each part of the work, then down to the next, to the end of the description. Any
// touch hands it back to you.
// Owner, 9 Nov: "zoom out a little so I can see it better, slow down the scrolling, it goes right to the edge": a
// wider view (1.7x, not 2x), slower pans that stop a moment at each end and keep the page's margin in view, and
// 🐢 / 🐇 to set your own speed (kept on this phone).
export const READ_ZOOM = 1.7;
const readSpeed = { x: (() => { try { return Number(localStorage.getItem("hpd-read-speed")) || 1; } catch { return 1; } })() };
function setReadSpeed(x: number) {
  readSpeed.x = Math.max(0.4, Math.min(3, Math.round(x * 100) / 100));
  try { localStorage.setItem("hpd-read-speed", String(readSpeed.x)); } catch {}
  return readSpeed.x;
}
function readAlongPage(el: HTMLElement, startAt: number, endAt: number, onDone: () => void) {
  const fast = (() => { try { return navigator.webdriver ? 0.12 : 1; } catch { return 1; } })();
  const pace = () => fast * readSpeed.x; // read at every pan, so 🐢 / 🐇 work while it reads
  let stop = false;
  const off = () => { stop = true; };
  el.addEventListener("pointerdown", off, { once: true });
  el.addEventListener("wheel", off, { once: true, passive: true });
  el.addEventListener("touchstart", off, { once: true, passive: true });
  const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const hold = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms * pace()));
  const glide = (toLeft: number, toTop: number, ms: number) => new Promise<void>((done) => {
    ms *= pace();
    const fromL = el.scrollLeft, fromT = el.scrollTop, t0 = performance.now();
    const tick = (now: number) => {
      if (stop) return done();
      const p = Math.min(1, (now - t0) / Math.max(1, ms));
      el.scrollLeft = fromL + (toLeft - fromL) * ease(p);
      el.scrollTop = fromT + (toTop - fromT) * ease(p);
      if (p < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
  void (async () => {
    // The ends of each line with the page's white margin beside them, so no word sits on the screen's edge.
    const left = Math.max(0, el.scrollWidth * 0.02);
    const right = Math.max(left, el.scrollWidth - el.clientWidth);
    const end = Math.min(el.scrollHeight - el.clientHeight, el.scrollHeight * endAt);
    let top = el.scrollHeight * startAt;
    await hold(2000);                                  // a moment to find the start (1 Dec: slower, owner: "slow down the speed of the scrolling ... you need to see that I'm reading it")
    for (let row = 0; row < 10 && !stop; row += 1) {
      await glide(right, top, 13000);                  // across the lines, left to right (slower: 6 and 9 Nov, again 1 Dec)
      if (stop) break;
      await hold(1800);                                // stop at the end of the line
      if (stop || top >= end) break;
      top = Math.min(end, top + el.clientHeight * 0.25);
      await glide(left, top, 3400);                    // back to the left, a little further down
      if (stop) break;
      await hold(1400);
    }
    // Back up to the start of the work and stay there (it doesn't wander into HPD's standard notes).
    if (!stop) await glide(left, el.scrollHeight * startAt, 2400);
    el.removeEventListener("pointerdown", off);
    el.removeEventListener("wheel", off);
    el.removeEventListener("touchstart", off);
    onDone();
  })();
  return off;
}

export default function ItbPages({ pdfUrl, pageCount, descPages, everyPage, startAll = true, title, showDescription = 0, readAlong = false, onPrice, onSkip, skipLabel, descChars, say: sayLines, dock, predict, head, noBid, onNoBidOpen }: { say?: string[]; dock?: HTMLElement | null; predict?: import("react").ReactNode; head?: import("react").ReactNode; noBid?: import("react").ReactNode; onNoBidOpen?: () => void; pdfUrl: string; pageCount: number; descPages?: number[]; everyPage?: boolean; startAll?: boolean; title?: string; showDescription?: number; readAlong?: boolean; onPrice?: () => void; onSkip?: () => void; skipLabel?: string; descChars?: number; }) {
  // HPD's form (page 2) and every page the job description is on (3, and 4+ when a long job continues).
  const descriptionPages = bidPages(pageCount, descPages);
  const [shown, setShown] = useState<Rendered[] | null>(null);
  // The whole invitation by default (owner, 16 Oct: other pages can have more information); the button shows
  // only the job-description pages.
  const [all, setAll] = useState(startAll); // 17 Dec: the worker starts on pages 2–4 (no cover page)
  const [error, setError] = useState("");
  const [big, setBig] = useState<Rendered | null>(null);
  const urls = useRef<string[]>([]);
  const { zoom, zoomTo, bind } = usePinchZoom();
  // showDescription changes (a bid was just opened): the job description page opens full screen, zoomed in on the work.
  const [wantDesc, setWantDesc] = useState(0);
  const autoZoom = useRef<number | null>(null);
  // "reading" while the page pans by itself; "read" once it reached the end (the price button glows).
  const [reading, setReading] = useState<"" | "reading" | "read">("");
  const stopRead = useRef<() => void>(() => {});
  // 🚫 No bid from this page (1 Dec): the bid card's own No-bid box, opened here.
  const [noBidOpen, setNoBidOpen] = useState(false);
  useEffect(() => { setNoBidOpen(false); }, [pdfUrl]); // the next bid opens with it closed
  const [speed, setSpeed] = useState(1);
  // 🔊 Read it to me (owner, 29 Dec: "more human ... just the address, the borough, apartment or hallway, then the description ... two things you
  // need to do"): one button; the phone's own voice tells the job in plain words (lib/bid-say.ts). Once turned on it talks on every work
  // description you open after (kept on this phone); Stop turns it off.
  const [voice, setVoice] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const sayText = (sayLines || []).join(" ");
  const canVoice = !!sayText && canReadAloud();
  const say = () => {
    setVoiceNote("");
    if (sayText && readAloud(sayText, () => setSpeaking(false), undefined, () => setVoiceNote("🔇 The phone didn't start the voice. Turn the ringer on and the volume up, then tap again."))) setSpeaking(true);
  };
  const hush = () => { stopReading(); setSpeaking(false); };
  const pick = () => {
    const next = !speaking;
    setVoice(next);
    try { localStorage.setItem("hpd-read-voice", next ? "on" : "off"); } catch {}
    if (next) say(); else hush();
  };
  useEffect(() => { try { const v = localStorage.getItem("hpd-read-voice"); setVoice(!!v && v !== "off"); } catch {} }, []);
  useEffect(() => () => { stopReading(); }, []);
  useEffect(() => { setSpeed(readSpeed.x); }, []);
  useEffect(() => () => stopRead.current(), []);
  useEffect(() => { if (showDescription) setWantDesc(showDescription); }, [showDescription]);
  useEffect(() => {
    if (!wantDesc || !shown?.length) return;
    const first = descPages?.length ? descPages[0] : 3;
    const p = shown.find((x) => x.page === first) || shown.find((x) => x.page === 3) || shown[0];
    setWantDesc(0);
    autoZoom.current = workAt(p.page);
    setBig(p);
  }, [wantDesc, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    setShown(null);
    setError("");
    // Page 1 is HPD's cover / header; the job description is on pages 2 and 3.
    // Any other PDF (HPD's notices): every page.
    const wanted = all || everyPage ? Array.from({ length: pageCount }, (_, i) => i + 1) : descriptionPages.length ? descriptionPages : [1];
    renderPages(pdfUrl, wanted)
      .then(({ pages }) => {
        if (!live) { pages.forEach((p) => URL.revokeObjectURL(p.url)); return; }
        urls.current.forEach((u) => URL.revokeObjectURL(u));
        urls.current = pages.map((p) => p.url);
        setShown(pages.length ? pages : []);
      })
      .catch((e) => { if (live) setError(String(e?.message || e)); });
    return () => { live = false; };
  }, [pdfUrl, pageCount, all, everyPage, descriptionPages.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // On a bid the page sits above the price bar (dock), so the price and Send are always in view.
  const place = (el: import("react").ReactElement) => (dock ? createPortal(el, dock) : el);
  // Any page, one tap: it stops moving by itself and starts at the top of that page.
  const toPage = (p: Rendered) => { stopRead.current(); setReading(""); autoZoom.current = null; setBig(p); zoomTo(1); const top = () => bind.ref.current?.scrollTo({ top: 0, left: 0 }); requestAnimationFrame(() => requestAnimationFrame(top)); window.setTimeout(top, 120); };

  return (
    <section className="fc-itb-pages" data-hpd-smoke="fc-itb-pages">
      <div className="fc-itb-head">
        <b>{title ? `📄 ${title}` : <>📄 HPD&apos;s job description {all ? `(all ${pageCount} pages)` : descriptionPages.length > 1 ? `(pages ${descriptionPages[0]}–${descriptionPages[descriptionPages.length - 1]})` : ""}</>}</b>
        {!everyPage && descriptionPages.length > 2 ? <span className="fc-itb-more" data-hpd-smoke="fc-itb-continues">continues on page {descriptionPages.slice(2).join(", ")}</span> : null}
        {!everyPage && (pageCount > descriptionPages.length || all) ? <button type="button" data-hpd-smoke="fc-itb-all" onClick={() => setAll((v) => !v)}>{all ? "Only the job description" : "All pages"}</button> : null}
      </div>
      {error ? (/401/.test(error)
          ? <p className="fc-itb-msg" data-hpd-smoke="fc-itb-signin">HPD&apos;s pages are private (they name the tenant). <a href="/storage/">Sign in with Google</a> on this phone to see them.</p>
          : <p className="fc-itb-msg">Couldn&apos;t show the pages ({error}). <a href={pdfUrl} target="_blank" rel="noreferrer">Open the PDF</a></p>)
        : shown === null ? <p className="fc-itb-msg">Loading {title ? "HPD's pages" : "the invitation pages"}…</p>
        : !shown.length ? <p className="fc-itb-msg">No pages to show. <a href={pdfUrl} target="_blank" rel="noreferrer">Open the PDF</a></p>
        : (
          <div className="fc-itb-strip">
            {shown.map((p) => (
              <button key={p.page} type="button" className="fc-itb-thumb" data-hpd-smoke="fc-itb-thumb" aria-label={`Open page ${p.page} full screen`} onClick={() => setBig(p)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`${title || "Invitation"} page ${p.page}`} />
                <span>Page {p.page} · tap to enlarge</span>
              </button>
            ))}
          </div>
        )}
      {big ? place(
        <div className={`fc-itb-full${dock ? " is-docked" : ""}`} role="dialog" aria-label={`Invitation page ${big.page}`} data-hpd-smoke="fc-itb-full">
          {dock ? head : null}
          <div className="fc-itb-bar">
            <b>Page {big.page}{everyPage ? "" : ` of ${pageCount}`}</b>
            {shown && shown.length > 1 ? (
              <nav className="fc-itb-nums" aria-label="Pages" data-hpd-smoke="fc-itb-nums">
                {shown.map((p) => <button key={p.page} type="button" className={p.page === big.page ? "is-on" : ""} aria-current={p.page === big.page ? "page" : undefined} aria-label={`Page ${p.page}`} data-hpd-smoke="fc-itb-num" onClick={() => toPage(p)}>{p.page}</button>)}
              </nav>
            ) : null}
            <button type="button" data-hpd-smoke="fc-itb-zoom" aria-label="Zoom" onClick={() => zoomTo(zoom >= 2.95 ? 1 : Math.floor(zoom) + 1)}>🔍 {zoom >= 2.95 ? "1×" : `${Math.floor(zoom) + 1}×`}</button>
            <button type="button" data-hpd-smoke="fc-itb-close" onClick={() => { hush(); stopRead.current(); setReading(""); setBig(null); zoomTo(1); }} aria-label="Close">{dock ? "✕" : "Close"}</button>
          </div>
          <div className="fc-itb-full-body" {...bind} data-hpd-smoke="fc-itb-zoombox">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={big.url} alt={`${title || "Invitation"} page ${big.page}`} draggable={false} style={{ width: `${zoom * 100}%`, maxWidth: "none" }} onLoad={() => {
              const at = autoZoom.current;
              if (at === null) return;
              autoZoom.current = null;
              zoomTo(readAlong ? READ_ZOOM : 2);
              // After zoomTo's own scroll: the left margin, at the line where the work starts.
              requestAnimationFrame(() => requestAnimationFrame(() => {
                const el = bind.ref.current;
                if (!el) return;
                el.scrollLeft = el.scrollWidth * 0.02; el.scrollTop = el.scrollHeight * at;
                if (!readAlong) return;
                setReading("reading");
                stopRead.current();
                try { const v = localStorage.getItem("hpd-read-voice"); if (canVoice && v && v !== "off") say(); } catch {}
                // Page 3: the description fills most of the page; page 2's work box is shorter.
                stopRead.current = readAlongPage(el, at, big.page === 2 ? at + 0.22 : workEndAt(descChars), () => setReading("read"));
              }));
            }} />
          </div>
          {/* 30 Dec (owner: "I don't like the scrolling part on the bottom"): the moving words are gone; the prediction and the job's cost sit still here. */}
          {predict && !noBidOpen ? predict : null}
          {voiceNote ? <p className="fc-itb-voice-note" role="status" data-hpd-smoke="fc-itb-voice-note">{voiceNote}</p> : null}
          {canVoice || reading === "reading" ? (
            <div className="fc-itb-voice-row" data-hpd-smoke="fc-itb-voice-row">
              {canVoice ? <button type="button" className={speaking ? "is-on" : voice ? "is-picked" : ""} data-hpd-smoke="fc-itb-voice-all" aria-pressed={speaking} onClick={pick}>{speaking ? "🔇 Stop talking" : "🔊 Read it to me"}</button> : null}
              {reading === "reading" ? (
                <>
                  <button type="button" className="fc-itb-speed" data-hpd-smoke="fc-itb-slower" aria-label="Move the page slower" onClick={() => setSpeed(setReadSpeed(speed * 1.35))}>🐢</button>
                  <button type="button" className="fc-itb-speed" data-hpd-smoke="fc-itb-reading" aria-label="Stop the page moving" onClick={() => { stopRead.current(); setReading(""); }}>⏸</button>
                  <button type="button" className="fc-itb-speed" data-hpd-smoke="fc-itb-faster" aria-label="Move the page faster" onClick={() => setSpeed(setReadSpeed(speed / 1.35))}>🐇</button>
                </>
              ) : null}
            </div>
          ) : <small className="fc-itb-hint">Pinch or double-tap the page to zoom · drag to move</small>}
          {/* ⏭ Skip while reading (owner, 18 Nov: "a skip button when I'm reading the description so I don't waste time;
              the job I skip goes to the end of the list so I can come back to it"). */}
          {noBid && noBidOpen ? <div className="fc-itb-nobid" data-hpd-smoke="fc-itb-nobid">{noBid}</div> : null}
          {onPrice || onSkip ? (
            <div className="fc-itb-actions">
              {noBid ? <button type="button" className={`fc-itb-nobid-btn${noBidOpen ? " is-on" : ""}`} data-hpd-smoke="fc-itb-nobid-btn" aria-expanded={noBidOpen} onClick={() => { hush(); stopRead.current(); setReading(""); setNoBidOpen((o) => { if (!o) onNoBidOpen?.(); return !o; }); }}>🚫 No bid<small>{noBidOpen ? "close" : "send it from here"}</small></button> : null}
              {onSkip ? <button type="button" className="fc-itb-skip" data-hpd-smoke="fc-itb-skip" onClick={() => { hush(); stopRead.current(); setReading(""); setBig(null); zoomTo(1); onSkip(); }}>⏭ Skip<small>{skipLabel || "back at the end"}</small></button> : null}
              {onPrice || dock ? <button type="button" className={`fc-itb-price${reading === "read" ? " is-ready" : ""}`} data-hpd-smoke="fc-itb-price" onClick={() => { hush(); stopRead.current(); setReading(""); setBig(null); zoomTo(1); onPrice?.(); }}>{dock ? "📋 Details" : "💰 Price it"}</button> : null}
            </div>
          ) : null}
        </div>,
      ) : null}
    </section>
  );
}
