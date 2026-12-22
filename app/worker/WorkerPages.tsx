"use client";

// 📄 17 Dec (owner: "I don't need you to show me the pages like that, I should be able to click it and it pops ... I click on
// a photo, it becomes big; I click again, it becomes small"): HPD's pages 2-4 as small pictures in a row; one tap opens
// that page full screen, one more tap closes it.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { pagePictures } from "../field-command/ItbPages";

const zbtn = { width: 44, height: 44, borderRadius: 12, border: 0, background: "#1e293b", color: "#fff", fontSize: 24, fontWeight: 800 } as const;

// 📄 18 Dec (owner: "page 4 is not needed, only when the description is longer ... any page after the third page is not a work
// description"): pages 2 and 3 by default; the caller adds 4 for a long description.
// 📄 21 Dec (owner, TEST card: "I would like to see the work description page link ... I can click it, it pops up"): links = a
// clear "Work description page" button per page instead of small pictures; the same pop-up window opens.
export default function WorkerPages({ pdfUrl, label, pages = [2, 3], links = false, loading = "📄 Getting HPD's work description page…" }: { loading?: string; pdfUrl: string; label: (n: number) => string; pages?: number[]; links?: boolean }) {
  const [pics, setPics] = useState<{ page: number; url: string }[] | null>(null);
  const [big, setBig] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  // Each page opens at full width; the page behind doesn't scroll; Escape closes (computer).
  useEffect(() => {
    if (big === null) return;
    setZoom(1);
    const html = document.documentElement, was = html.style.overflow;
    html.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(null); };
    window.addEventListener("keydown", esc);
    return () => { html.style.overflow = was; window.removeEventListener("keydown", esc); };
  }, [big]);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void pagePictures(pdfUrl, pages).then((got) => {
      const list = got.map((p) => { const url = URL.createObjectURL(p.blob); made.push(url); return { page: p.page, url }; });
      if (live) setPics(list);
    }).catch(() => { if (live) setPics([]); });
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [pdfUrl, pages.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  if (pics && !pics.length) return null;
  const open = pics?.find((p) => p.page === big);
  return (
    <>
      {links ? (
        <div data-hpd-smoke="worker-pages" style={{ display: "grid", gap: 8 }}>
          {(pics || [{ page: pages[0], url: "" }]).map((p) => (
            <button key={p.page} type="button" className="jc-desc-page" data-hpd-smoke="worker-page" data-page={p.page} disabled={!p.url} onClick={() => p.url && setBig(p.page)}>
              {p.url ? `📄 ${label(p.page)}` : loading}
            </button>
          ))}
        </div>
      ) : (
      <div data-hpd-smoke="worker-pages" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {(pics || [{ page: 2, url: "" }, { page: 3, url: "" }, { page: 4, url: "" }]).map((p) => (
          <button key={p.page} type="button" data-hpd-smoke="worker-page" data-page={p.page} onClick={() => p.url && setBig(p.page)} style={{ padding: 0, border: "1px solid #334155", borderRadius: 12, overflow: "hidden", background: "#f8fafc", height: 120, position: "relative", cursor: "zoom-in" }}>
            {p.url ? <img src={p.url} alt={label(p.page)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }} /> : null}
            <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "3px 0", background: "rgba(11,18,32,.85)", color: "#fff", fontSize: 13, fontWeight: 800 }}>{label(p.page)}</span>
          </button>
        ))}
      </div>
      )}
      {open && typeof document !== "undefined" ? createPortal((
        // 🔍 18 Dec (owner: "it popped up on the top and doesn't want to go away ... it needs an actual close button ... I can zoom
        // into it and then it goes back down"): the page over everything, a bar with ✕ Close, − / + zoom, tap the page to zoom.
        // 🪟 18 Dec (owner: "it takes over all the screen and there's no button ... it should just be a pop-up on that screen"):
        // a window in the middle of the screen, the card dimmed behind it; ✕ Close in its top bar; tap outside = close.
        <div data-hpd-smoke="worker-page-shade" onClick={() => setBig(null)} style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "rgba(2,6,15,.62)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div role="dialog" aria-modal="true" aria-label={label(open.page)} data-hpd-smoke="worker-page-big" onClick={(e) => e.stopPropagation()} style={{ width: "min(94vw, 760px)", maxHeight: "78vh", display: "flex", flexDirection: "column", borderRadius: 18, overflow: "hidden", background: "#0b1220", border: "1px solid #334155", boxShadow: "0 18px 50px rgba(0,0,0,.6)" }}>
            <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "#0b1220", borderBottom: "1px solid #334155" }}>
              <b style={{ color: "#fff", fontSize: 18, flex: 1 }}>📄 {label(open.page)}</b>
              <button type="button" data-hpd-smoke="worker-page-zoom-out" aria-label="Smaller" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} style={zbtn}>−</button>
              <button type="button" data-hpd-smoke="worker-page-zoom-in" aria-label="Bigger" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} style={zbtn}>+</button>
              <button type="button" data-hpd-smoke="worker-page-close" onClick={() => setBig(null)} style={{ ...zbtn, width: "auto", padding: "0 14px", background: "#ef4444", fontSize: 18 }}>✕ Close</button>
            </div>
            <div data-hpd-smoke="worker-page-scroll" style={{ flex: 1, minHeight: 0, overflow: "auto", WebkitOverflowScrolling: "touch", background: "#fff" }}>
              <img src={open.url} alt={label(open.page)} data-hpd-smoke="worker-page-img" data-zoom={zoom} onClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))} style={{ display: "block", width: `${zoom * 100}%`, maxWidth: "none", height: "auto", cursor: zoom > 1 ? "zoom-out" : "zoom-in" }} />
            </div>
          </div>
        </div>
      ), document.body) : null}
    </>
  );
}
