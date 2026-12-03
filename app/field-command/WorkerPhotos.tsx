"use client";

// 📸 3 Dec (owner, app request 20261203173557: "They just uploaded a picture but when I click on the picture to see it, I
// was not able to view it ... Anything that the Worker has uploaded I should be able to view it and just save it"):
// every photo / video the worker sent for this job, straight from the Drive folder (HPD Worker Uploads › job), even
// before this phone brought them onto the card. Tap one: it opens full size with ⬇ Save.

import { useEffect, useRef, useState } from "react";

export type WorkerSent = { id: string; side: "before" | "after"; taken?: string; where?: string; mime?: string; name?: string };

const SHOW = 12;
const when = (t?: string) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };

export default function WorkerPhotos({ jobId, files }: { jobId: string; files: WorkerSent[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<WorkerSent | null>(null);
  const made = useRef<string[]>([]);
  const shown = [...files].sort((a, b) => (Date.parse(b.taken || "") || 0) - (Date.parse(a.taken || "") || 0)).slice(0, SHOW);
  const isVideo = (f: WorkerSent) => /^video\//.test(f.mime || "") || /\.(mp4|mov|webm|m4v)$/i.test(f.name || "");
  const want = shown.filter((f) => !isVideo(f) && !urls[f.id] && !failed[f.id]).map((f) => f.id).join(",");
  useEffect(() => {
    if (!want) return;
    let stop = false;
    void (async () => {
      for (const id of want.split(",")) {
        if (stop) return;
        try {
          const r = await fetch("/api/drive/worker-file", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId: id }) });
          if (!r.ok) throw new Error(String(r.status));
          const u = URL.createObjectURL(await r.blob());
          made.current.push(u);
          if (!stop) setUrls((o) => ({ ...o, [id]: u }));
        } catch { if (!stop) setFailed((o) => ({ ...o, [id]: true })); }
      }
    })();
    return () => { stop = true; };
  }, [want]);
  useEffect(() => () => { for (const u of made.current) URL.revokeObjectURL(u); }, []);
  if (!files.length) return null;
  const label = (f: WorkerSent) => `${f.side === "after" ? "AFTER" : "BEFORE"}${f.where ? ` · ${f.where}` : ""}`;
  const saveName = (f: WorkerSent) => f.name || `${jobId} ${label(f)}.${isVideo(f) ? "mp4" : "jpg"}`;
  const drive = (f: WorkerSent) => `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;
  return (
    <div className="jc-worker-photos" data-hpd-smoke="jc-worker-photos" data-count={files.length}>
      <b>📸 From your worker ({files.length}) · tap to see</b>
      <div className="jc-worker-photos-grid">
        {shown.map((f) => (
          <button key={f.id} type="button" className="jc-worker-photo" data-hpd-smoke="jc-worker-photo" data-file={f.id} onClick={() => setOpen(f)} aria-label={`${label(f)} ${isVideo(f) ? "video" : "photo"}`}>
            {isVideo(f) ? <span className="jc-worker-photo-icon">🎥</span> : urls[f.id] ? <img src={urls[f.id]} alt="" /> : <span className="jc-worker-photo-icon">{failed[f.id] ? "📷" : "⏳"}</span>}
            <small>{label(f)}</small>
          </button>
        ))}
      </div>
      {files.length > SHOW ? <small>Newest {SHOW} shown; all {files.length} are in the Drive folder below.</small> : null}
      {open ? (
        <div className="jc-worker-view" role="dialog" aria-modal="true" data-hpd-smoke="jc-worker-view" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
          <div className="jc-worker-view-box">
            <b>{label(open)}{when(open.taken) ? ` · ${when(open.taken)}` : ""}</b>
            {isVideo(open)
              ? <p>🎥 Videos play in Google Drive.</p>
              : urls[open.id] ? <img src={urls[open.id]} alt={label(open)} data-hpd-smoke="jc-worker-view-img" />
              : <p>{failed[open.id] ? "⚠️ This photo couldn't load here (Google sign-in on this phone?). Open it in Drive:" : "⏳ Loading…"}</p>}
            <div className="jc-worker-view-actions">
              {urls[open.id] ? <a className="jc-email" href={urls[open.id]} download={saveName(open)} data-hpd-smoke="jc-worker-save">⬇ Save</a> : null}
              <a className="jc-email" href={drive(open)} target="_blank" rel="noopener noreferrer" data-hpd-smoke="jc-worker-open-drive">📂 Open in Drive</a>
              <button type="button" className="jc-email" data-hpd-smoke="jc-worker-view-close" onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
