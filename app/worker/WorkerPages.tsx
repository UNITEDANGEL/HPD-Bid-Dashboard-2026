"use client";

// 📄 17 Dec (owner: "I don't need you to show me the pages like that, I should be able to click it and it pops ... I click on
// a photo, it becomes big; I click again, it becomes small"): HPD's pages 2-4 as small pictures in a row; one tap opens
// that page full screen, one more tap closes it.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { pagePictures } from "../field-command/ItbPages";

export default function WorkerPages({ pdfUrl, label }: { pdfUrl: string; label: (n: number) => string }) {
  const [pics, setPics] = useState<{ page: number; url: string }[] | null>(null);
  const [big, setBig] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void pagePictures(pdfUrl, [2, 3, 4]).then((got) => {
      const list = got.map((p) => { const url = URL.createObjectURL(p.blob); made.push(url); return { page: p.page, url }; });
      if (live) setPics(list);
    }).catch(() => { if (live) setPics([]); });
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [pdfUrl]);
  if (pics && !pics.length) return null;
  const open = pics?.find((p) => p.page === big);
  return (
    <>
      <div data-hpd-smoke="worker-pages" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {(pics || [{ page: 2, url: "" }, { page: 3, url: "" }, { page: 4, url: "" }]).map((p) => (
          <button key={p.page} type="button" data-hpd-smoke="worker-page" data-page={p.page} onClick={() => p.url && setBig(p.page)} style={{ padding: 0, border: "1px solid #334155", borderRadius: 12, overflow: "hidden", background: "#f8fafc", height: 120, position: "relative", cursor: "zoom-in" }}>
            {p.url ? <img src={p.url} alt={label(p.page)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }} /> : null}
            <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "3px 0", background: "rgba(11,18,32,.85)", color: "#fff", fontSize: 13, fontWeight: 800 }}>{label(p.page)}</span>
          </button>
        ))}
      </div>
      {open && typeof document !== "undefined" ? createPortal((
        <div role="dialog" aria-label={label(open.page)} data-hpd-smoke="worker-page-big" onClick={() => setBig(null)} style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(0,0,0,.92)", overflow: "auto", cursor: "zoom-out", WebkitOverflowScrolling: "touch" }}>
          <img src={open.url} alt={label(open.page)} style={{ display: "block", width: "100%", height: "auto" }} />
          <span style={{ position: "fixed", top: 12, right: 12, padding: "8px 14px", borderRadius: 999, background: "#0b1220", color: "#fff", fontWeight: 800, fontSize: 16 }}>✕ {label(open.page)}</span>
        </div>
), document.body) : null}
    </>
  );
}
