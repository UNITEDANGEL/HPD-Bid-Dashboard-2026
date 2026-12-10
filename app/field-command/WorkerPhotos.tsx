"use client";

// 📸 3 Dec (owner, app request 20261203173557: "They just uploaded a picture but when I click on the picture to see it, I
// was not able to view it ... Anything that the Worker has uploaded I should be able to view it and just save it"):
// every photo / video the worker sent for this job, straight from the Drive folder (HPD Worker Uploads › job), even
// before this phone brought them onto the card. Tap one: it opens full size with ⬇ Save.

import { useEffect, useRef, useState } from "react";
import { saveGood } from "../../lib/best-photos";
import { deleteFieldMedia, listFieldEvidenceLite } from "../../lib/field-photo-store";
import RetakeReasons from "./RetakeReasons";

export type WorkerSent = { id: string; side: "before" | "after"; taken?: string; where?: string; mime?: string; name?: string; ok?: boolean };

const SHOW = 12;
const when = (t?: string) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };

// 👍 9 Dec (plan item "OK all your worker's photos at once"): one 👍 All good button marks every photo / video not OK'd yet
// as "Boss OK" (the same mark as the 👍 in the full-size view; the worker's page shows it), instead of tapping each one.
// 🔁 9 Dec (plan item 11 "Ask for a retake right from his photos"): a small 🔁 Retake under each photo / video asks the
// worker to take it again (short note, same retake as in 👁 See: it leaves Drive and the worker's link shows it in red)
// without opening the full-size view first.
const isoOf = (t?: string) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toISOString() : ""; };

export default function WorkerPhotos({ jobId, files, onApprove, onRetake }: { jobId: string; files: WorkerSent[]; onApprove?: (fileId: string, ok: boolean) => Promise<boolean>; onRetake?: (fileId: string, note: string) => Promise<boolean> }) {
  const [okBusy, setOkBusy] = useState(false);
  const [asking, setAsking] = useState("");
  const [note, setNote] = useState("");
  const [rBusy, setRBusy] = useState(false);
  const [rSaid, setRSaid] = useState("");
  const [okSaid, setOkSaid] = useState("");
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
  if (!files.length) return rSaid ? <small role="status" className="jc-worker-ok-said" data-hpd-smoke="jc-worker-retake-said">{rSaid}</small> : null;
  const label = (f: WorkerSent) => `${f.side === "after" ? "AFTER" : "BEFORE"}${f.where ? ` · ${f.where}` : ""}`;
  const saveName = (f: WorkerSent) => f.name || `${jobId} ${label(f)}.${isVideo(f) ? "mp4" : "jpg"}`;
  const drive = (f: WorkerSent) => `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;
  const notOk = files.filter((f) => !f.ok);
  const okAll = async () => {
    if (!onApprove || okBusy || !notOk.length) return;
    setOkBusy(true);
    setOkSaid(`⏳ Marking ${notOk.length} as good…`);
    let done = 0;
    for (const f of notOk) if (await onApprove(f.id, true).catch(() => false)) { done += 1; saveGood(jobId, f.taken, true); }
    setOkBusy(false);
    setOkSaid(done === notOk.length ? `👍 All ${files.length} good · your worker sees “Boss OK” on each one.` : `⚠️ ${done} of ${notOk.length} marked good. The rest couldn't reach your worker's folder (Google sign-in?). Tap again to retry.`);
  };
  const askFor = files.find((f) => f.id === asking) || null;
  const retake = async () => {
    if (!askFor || !onRetake || rBusy) return;
    setRBusy(true);
    const ok = await onRetake(askFor.id, note.trim()).catch(() => false);
    setRBusy(false);
    if (!ok) { setRSaid("⚠️ Couldn't reach your worker's folder (Google sign-in?). Nothing was deleted. Tap again to retry."); return; }
    // The copy this phone brought onto the job card goes too, like 🔁 in 👁 See.
    try {
      const at = isoOf(askFor.taken);
      if (at) for (const m of await listFieldEvidenceLite(jobId)) if (m.kind === askFor.side && isoOf(m.capturedAt) === at) await deleteFieldMedia(m.id);
    } catch { /* the Drive copy is gone and the worker is told; a local copy left behind is only on this phone */ }
    setRSaid(`🔁 Asked your worker to retake the ${label(askFor)} ${isVideo(askFor) ? "video" : "photo"}. He sees it in red on his job link (and in the chat).`);
    setAsking(""); setNote("");
  };
  return (
    <div className="jc-worker-photos" data-hpd-smoke="jc-worker-photos" data-count={files.length}>
      <b>📸 From your worker ({files.length}) · tap to see</b>
      <div className="jc-worker-photos-grid">
        {shown.map((f) => (
          <div key={f.id} className={`jc-worker-tile${asking === f.id ? " is-asking" : ""}`}>
            <button type="button" className="jc-worker-photo" data-hpd-smoke="jc-worker-photo" data-file={f.id} onClick={() => setOpen(f)} aria-label={`${label(f)} ${isVideo(f) ? "video" : "photo"}`}>
              {isVideo(f) ? <span className="jc-worker-photo-icon">🎥</span> : urls[f.id] ? <img src={urls[f.id]} alt="" /> : <span className="jc-worker-photo-icon">{failed[f.id] ? "📷" : "⏳"}</span>}
              <small>{f.ok ? "👍 " : ""}{label(f)}</small>
            </button>
            {onRetake ? <button type="button" className="jc-worker-retake" data-hpd-smoke="jc-worker-retake" data-file={f.id} aria-label={`Ask your worker to retake the ${label(f)} ${isVideo(f) ? "video" : "photo"}`} onClick={() => { setAsking(asking === f.id ? "" : f.id); setNote(""); setRSaid(""); }}>🔁 Retake</button> : null}
          </div>
        ))}
      </div>
      {askFor && onRetake ? (
        <div className="jc-worker-retake-ask" data-hpd-smoke="jc-worker-retake-ask" data-file={askFor.id}>
          <b>🔁 Ask your worker to retake: {label(askFor)}</b>
          <RetakeReasons note={note} setNote={setNote} disabled={rBusy} />
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Or type why" data-hpd-smoke="jc-worker-retake-note" />
          <span>
            <button type="button" className="jc-email jc-worker-retake-yes" disabled={rBusy} data-hpd-smoke="jc-worker-retake-yes" onClick={() => void retake()}>{rBusy ? "⏳ Asking…" : "🔁 Ask him to retake it"}</button>
            <button type="button" className="jc-email" disabled={rBusy} data-hpd-smoke="jc-worker-retake-no" onClick={() => { setAsking(""); setNote(""); }}>Keep it</button>
          </span>
          <small>The photo leaves your worker&apos;s Drive folder; his job link shows the retake in red.</small>
        </div>
      ) : null}
      {rSaid ? <small role="status" className="jc-worker-ok-said" data-hpd-smoke="jc-worker-retake-said">{rSaid}</small> : null}
      {files.length > SHOW ? <small>Newest {SHOW} shown; all {files.length} are in the Drive folder below.</small> : null}
      {onApprove && notOk.length ? (
        <button type="button" className="jc-email jc-worker-ok-all" data-hpd-smoke="jc-worker-ok-all" data-left={notOk.length} disabled={okBusy} onClick={() => void okAll()}>
          {okBusy ? "⏳ Marking…" : `👍 All good (${notOk.length === files.length ? `all ${files.length}` : `${notOk.length} not OK'd yet`})`}
        </button>
      ) : files.length && !okSaid ? <small className="jc-worker-ok-said" data-hpd-smoke="jc-worker-ok-done">👍 All {files.length} OK&apos;d · your worker sees “Boss OK”.</small> : null}
      {okSaid ? <small role="status" className="jc-worker-ok-said" data-hpd-smoke="jc-worker-ok-said">{okSaid}</small> : null}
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
