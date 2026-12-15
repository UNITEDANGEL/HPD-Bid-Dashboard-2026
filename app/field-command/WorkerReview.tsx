"use client";

// 👀 15 Dec (owner: "I should be able to see the before and after pictures nice and clear ... not small, not big ... with
// the video ... then I can hit the approval button and that gets locked in and saved. If I don't like it, I can tell him
// where to take the picture, send him a message back and his app should automatically go there ... and ask for approval
// again until I approve it, then we can say job done and then we can put it in the invoice"):
// one item at a time (the place his page asked: "#1 Bathroom glass pane"), BEFORE above AFTER at a medium size, videos
// play right there. ✅ Approve marks every file of the item 👍 (Drive hpdOk: locked, his page shows "Boss OK").
// ↩ Redo: tap the photo to circle the spot, tap a reason or type it, 📤 Send: his link shows your circled photo in red
// with one button that opens his camera on that item. His new photo comes back here as "Check again".

import { useEffect, useRef, useState } from "react";
import { reviewItems, type ReviewFile } from "../../lib/job-flow";
import RetakeReasons from "./RetakeReasons";

const when = (t?: string) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };
const isVideo = (f: ReviewFile) => /^video\//.test(f.mime || "") || /\bvideo\b|\.(mp4|mov|webm|m4v)$/i.test(f.name || "");

type Mark = { x: number; y: number } | null;

// The photo with a red circle where you tapped, small (640 px wide) so it rides in the chat message to his phone.
async function markedPhoto(url: string, mark: NonNullable<Mark>): Promise<string> {
  const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
  const w = Math.min(640, img.naturalWidth || 640);
  const h = Math.round(w * (img.naturalHeight || 480) / (img.naturalWidth || 640));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const x = c.getContext("2d");
  if (!x) return "";
  x.drawImage(img, 0, 0, w, h);
  const r = Math.max(18, Math.round(Math.min(w, h) * 0.12));
  x.lineWidth = Math.max(4, Math.round(w / 110));
  x.strokeStyle = "rgba(255,255,255,.9)";
  x.beginPath(); x.arc(mark.x * w, mark.y * h, r + x.lineWidth, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = "#ef4444";
  x.beginPath(); x.arc(mark.x * w, mark.y * h, r, 0, Math.PI * 2); x.stroke();
  return c.toDataURL("image/jpeg", 0.62);
}

export default function WorkerReview({ jobId, files, papersHref, onApprove, onRetake, onClose }: {
  jobId: string; files: ReviewFile[]; papersHref: string;
  onApprove: (fileId: string, ok: boolean) => Promise<boolean>;
  onRetake: (fileId: string, note: string, mark: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const items = reviewItems(files);
  const [at, setAt] = useState(() => Math.max(0, items.findIndex((i) => !i.approved)));
  const [pick, setPick] = useState<Record<string, string>>({}); // item side -> file id shown
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [redo, setRedo] = useState<{ fileId: string; mark: Mark } | null>(null);
  const [note, setNote] = useState("");
  const made = useRef<string[]>([]);
  const item = items[Math.min(at, Math.max(0, items.length - 1))];
  const shownOf = (side: "before" | "after") => {
    const list = item ? item[side] : [];
    return list.find((f) => f.id === pick[`${item?.key}-${side}`]) || list[0] || null;
  };
  const before = shownOf("before"), after = shownOf("after");
  const want = [before, after].filter((f): f is ReviewFile => Boolean(f && !urls[f.id] && !failed[f.id])).map((f) => f.id).join(",");
  useEffect(() => {
    if (!want) return;
    let stop = false;
    void (async () => {
      for (const id of want.split(",")) {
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

  const approvedN = items.filter((i) => i.approved).length;
  const allDone = items.length > 0 && approvedN === items.length;
  const go = (n: number) => { setAt(Math.max(0, Math.min(items.length - 1, n))); setRedo(null); setNote(""); setSaid(""); };

  const approve = async (ok: boolean) => {
    if (!item || busy) return;
    setBusy(true);
    let all = true;
    for (const f of [...item.before, ...item.after]) if (Boolean(f.ok) !== ok) all = (await onApprove(f.id, ok).catch(() => false)) && all;
    setBusy(false);
    if (!all) { setSaid("⚠️ Couldn't reach his Drive folder (Google sign-in?). Tap again."); return; }
    if (!ok) { setSaid("🔓 Unlocked. You can approve it again or ask for a redo."); return; }
    const next = items.findIndex((i, n) => n !== at && !i.approved);
    setSaid(`✅ ${item.where} approved and locked 🔒`);
    if (next >= 0) window.setTimeout(() => go(next), 650);
  };
  const send = async () => {
    if (!redo || busy) return;
    const f = files.find((x) => x.id === redo.fileId);
    if (!f) return;
    setBusy(true);
    let mark = "";
    try { if (redo.mark && urls[f.id] && !isVideo(f)) mark = await markedPhoto(urls[f.id], redo.mark); } catch { mark = ""; }
    const ok = await onRetake(f.id, note.trim(), mark).catch(() => false);
    setBusy(false);
    if (!ok) { setSaid("⚠️ Couldn't reach his folder (Google sign-in?). Nothing was deleted. Tap again."); return; }
    setSaid(`📤 Sent to him: ${f.side === "after" ? "AFTER" : "BEFORE"} · ${item.where}${note.trim() ? ` · ${note.trim()}` : ""}. His new one comes back here.`);
    setRedo(null); setNote("");
  };

  const media = (f: ReviewFile | null, side: "before" | "after") => {
    const tag = <span className="jc-review-tag">{side === "after" ? "AFTER" : "BEFORE"}{f && isVideo(f) ? " 🎬" : ""}</span>;
    if (!f) return <div className="jc-review-media is-empty" data-hpd-smoke={`jc-review-${side}`} data-empty="1">{tag}<p>{side === "after" ? "No after yet" : "No before"}</p></div>;
    const u = urls[f.id];
    const marking = redo && redo.fileId === f.id;
    const list = item[side];
    return (
      <div className={`jc-review-media${marking ? " is-marking" : ""}`} data-hpd-smoke={`jc-review-${side}`} data-file={f.id}>
        {tag}
        {when(f.taken) ? <span className="jc-review-time">{when(f.taken)}</span> : null}
        {f.ok ? <span className="jc-review-lock" data-hpd-smoke="jc-review-locked">🔒</span> : null}
        {!u ? <p>{failed[f.id] ? "⚠️ Couldn't load (Google sign-in?)" : "⏳ Loading…"}</p>
          : isVideo(f) ? <video src={u} controls playsInline muted preload="metadata" data-hpd-smoke="jc-review-video" />
          : <img src={u} alt={`${side} · ${item.where}`} data-hpd-smoke="jc-review-img" onClick={(e) => {
              if (marking) {
                const b = (e.target as HTMLImageElement).getBoundingClientRect();
                setRedo({ fileId: f.id, mark: { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height } });
              } else setZoom(u);
            }} />}
        {marking && redo?.mark ? <i className="jc-review-ring" data-hpd-smoke="jc-review-ring" style={{ left: `${redo.mark.x * 100}%`, top: `${redo.mark.y * 100}%` }} /> : null}
        {marking ? <span className="jc-review-hint">✏️ Tap the photo where he should look</span> : u && !isVideo(f) ? <span className="jc-review-hint">⤢ tap to see it full screen</span> : null}
        {list.length > 1 ? (
          <span className="jc-review-pick" data-hpd-smoke={`jc-review-pick-${side}`}>
            {list.map((x, n) => <button key={x.id} type="button" className={x.id === f.id ? "is-on" : ""} onClick={() => { setPick((o) => ({ ...o, [`${item.key}-${side}`]: x.id })); if (redo) setRedo({ fileId: x.id, mark: null }); }}>{n + 1}</button>)}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <div className="jc-review" role="dialog" aria-modal="true" aria-label="Check his work" data-hpd-smoke="jc-review" data-at={at} data-total={items.length} data-approved={approvedN}>
      <div className="jc-review-box">
        <div className="jc-review-head">
          <span className="jc-review-dots">{items.map((i, n) => <i key={i.key} className={`${i.approved ? "is-ok" : ""}${n === at ? " is-on" : ""}`} onClick={() => go(n)} />)}</span>
          <button type="button" className="jc-review-x" data-hpd-smoke="jc-review-close" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {!item ? <p>No photos from your worker yet.</p> : (
          <>
            <div className="jc-review-title"><b data-hpd-smoke="jc-review-where">{item.where}</b><small>{jobId} · {at + 1} of {items.length}</small></div>
            {media(before, "before")}
            {media(after, "after")}
            {redo ? (
              <div className="jc-review-redo" data-hpd-smoke="jc-review-redo">
                <b>↩ Redo: what&apos;s wrong?</b>
                <span className="jc-review-which">
                  {item.before[0] ? <button type="button" className={files.find((x) => x.id === redo.fileId)?.side === "before" ? "is-on" : ""} data-hpd-smoke="jc-review-redo-before" onClick={() => setRedo({ fileId: (before || item.before[0]).id, mark: null })}>Before</button> : null}
                  {item.after[0] ? <button type="button" className={files.find((x) => x.id === redo.fileId)?.side === "after" ? "is-on" : ""} data-hpd-smoke="jc-review-redo-after" onClick={() => setRedo({ fileId: (after || item.after[0]).id, mark: null })}>After</button> : null}
                </span>
                <RetakeReasons note={note} setNote={setNote} disabled={busy} />
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Or type it (e.g. show the whole window)" data-hpd-smoke="jc-review-note" />
                <span className="jc-review-btns">
                  <button type="button" className="jc-review-no" disabled={busy} onClick={() => { setRedo(null); setNote(""); }}>Cancel</button>
                  <button type="button" className="jc-review-send" disabled={busy} data-hpd-smoke="jc-review-send" onClick={() => void send()}>{busy ? "⏳ Sending…" : "📤 Send to him"}</button>
                </span>
              </div>
            ) : item.approved ? (
              <span className="jc-review-btns">
                <button type="button" className="jc-review-no" disabled={busy} data-hpd-smoke="jc-review-unlock" onClick={() => void approve(false)}>🔓 Undo</button>
                <span className="jc-review-done" data-hpd-smoke="jc-review-approved">✅ Approved 🔒</span>
              </span>
            ) : (
              <span className="jc-review-btns">
                <button type="button" className="jc-review-no" disabled={busy || !(after || before)} data-hpd-smoke="jc-review-redo-open" onClick={() => setRedo({ fileId: (after || before)!.id, mark: null })}>↩ Redo</button>
                <button type="button" className="jc-review-yes" disabled={busy} data-hpd-smoke="jc-review-approve" onClick={() => void approve(true)}>{busy ? "⏳…" : "✅ Approve"}</button>
              </span>
            )}
            {said ? <small role="status" className="jc-review-said" data-hpd-smoke="jc-review-said">{said}</small> : null}
            <span className="jc-review-nav">
              <button type="button" disabled={at === 0} data-hpd-smoke="jc-review-prev" onClick={() => go(at - 1)}>‹ Back</button>
              <button type="button" disabled={at >= items.length - 1} data-hpd-smoke="jc-review-next" onClick={() => go(at + 1)}>Next ›</button>
            </span>
            {allDone ? (
              <div className="jc-review-all" data-hpd-smoke="jc-review-all">
                <b>✅ All {items.length} approved 🔒</b>
                <a href={papersHref} data-hpd-smoke="jc-review-papers">📄 Job done: make the papers &amp; invoice</a>
              </div>
            ) : <small className="jc-review-left">{approvedN} of {items.length} approved · the papers wait for the rest</small>}
          </>
        )}
      </div>
      {zoom ? <div className="jc-review-zoom" data-hpd-smoke="jc-review-zoom" onClick={() => setZoom("")}><img src={zoom} alt="" /><small>Pinch to zoom · tap to close</small></div> : null}
    </div>
  );
}
