"use client";

// 👁 See what's saved (owner, 6 Nov, at ER07610: "I clicked on the before, 10 saved items, I don't see none of them ...
// I should be able to see the before and after videos, that's our record"). Every photo and video saved on this phone
// for the job, before and after, with whether it's safe in Drive yet. Videos play from the file kept for the Drive
// backup (no whole video read into memory); an older video loads only when tapped.

import { useEffect, useRef, useState } from "react";
import Skeleton from "./Skeleton";
import { deleteFieldMedia, listFieldEvidenceLite, readFieldMedia, type FieldMediaLite } from "../../lib/field-photo-store";
import { pairPhotos } from "../../lib/photo-pairs";
import { inOrder, moveTo, readOrder, saveOrder } from "../../lib/photo-order";
import { getVideoEntry, STATUS_EVENT } from "../../lib/video-backup";
import { readGood, readOnlyGood, saveGood, saveOnlyGood } from "../../lib/best-photos";
import RetakeReasons from "./RetakeReasons";

const DOOR_LABEL: Record<string, string> = { no_access: "🚪 No access", refused_access: "🚫 Refused access", completed_by_others: "👷 Done by others", general: "📷 Other photo" };

type Item = FieldMediaLite & { url: string; inDrive: boolean; driveError: string; driveId: string };

// 🗑 / 🔁 28 Nov (owner: "I should be able to delete any photo that the worker sent and ask him to retake it"): each item can
// be deleted from this card; one that came from the worker can also be sent back with a retake request (it leaves Drive too).
export type WorkerFileRef = { id: string; side: "before" | "after"; taken?: string; where?: string; ok?: boolean };
const isoOf = (t?: string) => { const n = Date.parse(t || ""); return Number.isFinite(n) ? new Date(n).toISOString() : ""; };

export default function MediaViewer({ jobId, kind, review: startReview, onClose, workerFiles = [], onRetake, onApprove, onChanged }: { jobId: string; kind: "before" | "after" | "door"; review?: boolean; onClose: () => void;
  workerFiles?: WorkerFileRef[]; onRetake?: (fileId: string, note: string) => Promise<boolean>; onApprove?: (fileId: string, ok: boolean) => Promise<boolean>; onChanged?: () => void }) {
  const [asking, setAsking] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [reload, setReload] = useState(0);
  const fromWorker = (x: { kind: string; capturedAt: string }) => workerFiles.find((f) => f.side === x.kind && isoOf(f.taken) && isoOf(f.taken) === isoOf(x.capturedAt));
  const drop = async (x: Item, retake: boolean) => {
    if (busy) return;
    setBusy(true);
    const w = fromWorker(x);
    if (retake && w && onRetake && !(await onRetake(w.id, note.trim()))) { setBusy(false); setSaid("⚠️ Couldn't reach your worker's folder (Google sign-in?). Nothing was deleted."); return; }
    await deleteFieldMedia(x.id).catch(() => false);
    setAsking(""); setNote(""); setBusy(false);
    setSaid(retake && w ? "🔁 Deleted. Your worker sees the retake request on the job link (and in the chat)." : "🗑 Deleted from this job card.");
    setReload((n) => n + 1);
    onChanged?.();
  };
  // 👍 30 Nov idea list: mark a worker's photo good (the worker's page shows "👍 Boss OK" on it and in the room checklist).
  const approve = async (x: Item) => {
    const w = fromWorker(x);
    if (!w || !onApprove || busy) return;
    setBusy(true);
    const ok = await onApprove(w.id, !w.ok);
    if (ok) saveGood(jobId, w.taken, !w.ok);
    setBusy(false);
    setSaid(ok ? (!w.ok ? "👍 Your worker sees “Boss OK” on this one." : "👍 taken back.") : "⚠️ Couldn't reach your worker's folder (Google sign-in?).");
  };
  const [items, setItems] = useState<Item[] | null>(null);
  // 📄 Only 👍 in the AFFIDAVIT package (per job, on this device): rooms with a 👍 send only those photos.
  const [onlyGood, setOnlyGood] = useState(() => readOnlyGood(jobId));
  const goodCount = workerFiles.filter((f) => f.ok).length;
  const [tab, setTab] = useState<"before" | "after" | "pairs" | "door">(kind);
  // 🔢 Your numbers (owner, 1 Dec: "let me pick in the app, like picture number one, number two"): per side, on this phone.
  const [order, setOrder] = useState(() => ({ before: readOrder(jobId, "before"), after: readOrder(jobId, "after") }));
  const move = (side: "before" | "after", id: string, step: number) => {
    const ids = moveTo((items || []).filter((x) => x.kind === side), order[side], id, step);
    saveOrder(jobId, side, ids);
    setOrder((o) => ({ ...o, [side]: ids }));
    setSaid(`🔢 ${side === "before" ? "Before" : "After"} photo moved to #${ids.indexOf(id) + 1}. Pairs and the AFFIDAVIT follow your numbers.`);
  };
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    const load = async () => {
      const rows = await listFieldEvidenceLite(jobId).catch(() => [] as FieldMediaLite[]);
      const out: Item[] = [];
      for (const r of rows) {
        const entry = await getVideoEntry(r.id).catch(() => undefined);
        let url = r.dataUrl;
        if (r.mediaType === "video" && entry?.blob) { url = URL.createObjectURL(entry.blob); urls.push(url); }
        out.push({ ...r, url, inDrive: Boolean(entry?.uploadedAt), driveError: entry?.error || "", driveId: entry?.driveFileId || "" });
      }
      if (live) setItems(out);
    };
    void load();
    const again = () => void load();
    window.addEventListener(STATUS_EVENT, again);
    return () => { live = false; window.removeEventListener(STATUS_EVENT, again); for (const u of urls) URL.revokeObjectURL(u); };
  }, [jobId, reload]);
  const loadOld = async (id: string) => {
    const m = await readFieldMedia(id).catch(() => null);
    if (m?.dataUrl) setItems((list) => (list || []).map((x) => (x.id === id ? { ...x, url: m.dataUrl } : x)));
  };
  // 🚪 2 Dec (owner, ER04924: "I should have been able to delete the images I took"): photos for No access / Refused /
  // Done by others were saved but never shown here, so they could not be deleted. They have their own tab now.
  const isDoor = (x: { kind: string }) => x.kind !== "before" && x.kind !== "after";
  const shown = tab === "door" ? (items || []).filter(isDoor) : inOrder((items || []).filter((x) => x.kind === tab), tab === "after" ? order.after : order.before);
  const pairs = pairPhotos(items || [], order);
  const count = (k: "before" | "after") => (items || []).filter((x) => x.kind === k).length;
  // 🔍 18 Dec (owner: "I need to verify the images, nice large images ... when I click on them they become nice large ... a
  // close button ... before images: next, next, approve; after images: next, next, next, approve"): one photo at a time,
  // full screen. Before photos in your order, then the after photos. ✓ Approve marks it good (👍, your worker sees "Boss OK"
  // on his) and goes to the next; Next ▶ / ◀ Back (or a swipe) move without approving; ✕ Close goes back to the list.
  const reviewList = [...inOrder((items || []).filter((x) => x.kind === "before"), order.before), ...inOrder((items || []).filter((x) => x.kind === "after"), order.after)];
  const [big, setBig] = useState<number | null>(null);
  const [good, setGood] = useState<Set<string>>(() => readGood(jobId));
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (!startReview || autoOpened || items === null) return;
    setAutoOpened(true);
    if (!reviewList.length) return;
    const first = reviewList.findIndex((x) => x.kind === (kind === "after" ? "after" : "before"));
    setBig(first >= 0 ? first : 0);
  }, [startReview, autoOpened, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const isGood = (x: Item) => Boolean(good.has(isoOf(x.capturedAt)) || fromWorker(x)?.ok);
  const openBig = (x: Item) => { const i = reviewList.findIndex((y) => y.id === x.id); if (i >= 0) setBig(i); };
  const step = (d: number) => setBig((i) => (i === null ? i : Math.max(0, Math.min(reviewList.length, i + d))));
  const approveBig = () => {
    if (big === null || big >= reviewList.length) return;
    const x = reviewList[big];
    saveGood(jobId, x.capturedAt, true);
    setGood(readGood(jobId));
    const w = fromWorker(x);
    if (w && !w.ok && onApprove) void onApprove(w.id, true);
    step(1);
  };
  const swipeRef = useRef({ x: 0 }).current;
  const cur = big !== null && big < reviewList.length ? reviewList[big] : null;
  const sideOf = (x: Item) => reviewList.filter((y) => y.kind === x.kind);
  const approvedCount = reviewList.filter(isGood).length;
  // Went through to the end: the job card's next step moves on from 🔍 Check the photos.
  useEffect(() => {
    if (big === null || !reviewList.length || big < reviewList.length) return;
    try { localStorage.setItem(`hpd-photos-checked-${jobId}`, new Date().toISOString()); } catch { /* private mode */ }
    onChanged?.();
  }, [big]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (big === null) return;
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); else if (e.key === "Escape") setBig(null); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [big]); // eslint-disable-line react-hooks/exhaustive-deps
  const bigView = big === null ? null : (
    <div className="fc-review" role="dialog" aria-label="Check the photos one by one" data-hpd-smoke="fc-review"
      onPointerDown={(e) => { swipeRef.x = e.clientX; }}
      onPointerUp={(e) => { const dx = e.clientX - swipeRef.x; if (Math.abs(dx) > 70 && !(e.target as HTMLElement).closest("button,video")) step(dx < 0 ? 1 : -1); }}>
      <header>
        {cur ? <b data-hpd-smoke="fc-review-where">{cur.kind === "before" ? "Before" : "After"} {sideOf(cur).indexOf(cur) + 1} of {sideOf(cur).length}</b> : <b data-hpd-smoke="fc-review-where">All checked</b>}
        {cur && isGood(cur) ? <span className="fc-review-ok" data-hpd-smoke="fc-review-is-ok">✓ Approved</span> : null}
        <button type="button" className="fc-review-close" data-hpd-smoke="fc-review-close" onClick={() => setBig(null)}>✕ Close</button>
      </header>
      <div className="fc-review-stage">
        {cur ? (cur.mediaType === "video"
          ? (cur.url ? <video key={cur.id} src={cur.url} controls playsInline autoPlay muted preload="metadata" /> : <button type="button" className="fc-media-load" onClick={() => void loadOld(cur.id)}>🎥 Tap to load this video</button>)
          : <img key={cur.id} src={cur.url} alt={`${cur.kind} photo`} data-hpd-smoke="fc-review-img" />) : (
          <div className="fc-review-done" data-hpd-smoke="fc-review-done">
            <b>✅ Photos checked</b>
            <span>{approvedCount} of {reviewList.length} approved</span>
            <button type="button" onClick={() => setBig(0)}>↺ Look again</button>
          </div>
        )}
      </div>
      {cur ? (
        <footer>
          <button type="button" data-hpd-smoke="fc-review-back" disabled={big === 0} onClick={() => step(-1)}>◀ Back</button>
          <button type="button" className="fc-review-approve" data-hpd-smoke="fc-review-approve" onClick={approveBig}>✓ Approve</button>
          <button type="button" data-hpd-smoke="fc-review-next" onClick={() => step(1)}>Next ▶</button>
        </footer>
      ) : <footer><button type="button" className="fc-review-approve" data-hpd-smoke="fc-review-finish" onClick={() => setBig(null)}>Done</button></footer>}
    </div>
  );
  return (
    <div className="fc-media-viewer" role="dialog" aria-label="Saved photos and videos" data-hpd-smoke="fc-media-viewer">
      <header>
        <strong>📷 {jobId}: saved on this phone</strong>
        <button type="button" data-hpd-smoke="fc-media-viewer-close" onClick={onClose}>Close</button>
      </header>
      <div className="fc-media-viewer-tabs" role="tablist">
        {(["before", "after"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} data-hpd-smoke={`fc-media-tab-${k}`} onClick={() => setTab(k)}>{k === "before" ? "Before" : "After"} <b>{count(k)}</b></button>
        ))}
        {(items || []).some(isDoor) || tab === "door" ? <button type="button" role="tab" aria-selected={tab === "door"} className={tab === "door" ? "is-on" : ""} data-hpd-smoke="fc-media-tab-door" onClick={() => setTab("door")}>🚪 Door <b>{(items || []).filter(isDoor).length}</b></button> : null}
        <button type="button" role="tab" aria-selected={tab === "pairs"} className={tab === "pairs" ? "is-on" : ""} data-hpd-smoke="fc-media-tab-pairs" onClick={() => setTab("pairs")}>Pairs <b>{pairs.length}</b></button>
      </div>
      {goodCount ? (
        <label className="fc-media-only-good" data-hpd-smoke="fc-media-only-good">
          <input type="checkbox" checked={onlyGood} onChange={(e) => { setOnlyGood(e.target.checked); saveOnlyGood(jobId, e.target.checked); setSaid(e.target.checked ? "📄 The AFFIDAVIT package takes only your 👍 photos in those rooms (rooms with no 👍 keep all)." : "📄 The AFFIDAVIT package takes every photo, 👍 first in each room."); }} />
          📄 AFFIDAVIT: only my 👍 photos ({goodCount} picked)
        </label>
      ) : null}
      {reviewList.length ? <button type="button" className="fc-review-start" data-hpd-smoke="fc-review-start" onClick={() => setBig(0)}>🔍 Check them one by one, big ({approvedCount} of {reviewList.length} approved)</button> : null}
      {said ? <p className="fc-media-said" role="status" data-hpd-smoke="fc-media-said">{said}</p> : null}
      <div className="fc-media-viewer-body">
        {items === null ? <Skeleton rows={2} photo label="Loading photos" /> : tab === "pairs" ? (!pairs.length ? <p>No before/after photos on this phone yet.</p> : (
          <ol className="fc-media-pairs" data-hpd-smoke="fc-media-pairs">
            {pairs.map((pr, i) => (
              <li key={i} data-hpd-smoke="fc-media-pair">
                <b>Pair {i + 1}</b>
                <div>
                  {pr.before ? <figure onClick={() => openBig(pr.before as Item)}><img src={pr.before.url} alt={`Before photo ${i + 1}`} /><figcaption>Before</figcaption></figure> : <figure className="is-missing"><figcaption>Before: none yet</figcaption></figure>}
                  {pr.after ? <figure onClick={() => openBig(pr.after as Item)}><img src={pr.after.url} alt={`After photo ${i + 1}`} /><figcaption>After</figcaption></figure> : <figure className="is-missing"><figcaption>After: none yet</figcaption></figure>}
                </div>
              </li>
            ))}
          </ol>
        )) : !shown.length ? <p>No {tab === "door" ? "door (no access)" : tab} photos or videos on this phone yet.</p> : (
          <ol className="fc-media-grid">
            {shown.map((x, i) => (
              <li key={x.id} data-hpd-smoke="fc-media-item" data-type={x.mediaType}>
                {x.mediaType === "video"
                  ? (x.url ? <video src={x.url} controls playsInline preload="metadata" /> : <button type="button" className="fc-media-load" onClick={() => void loadOld(x.id)}>🎥 Tap to load this video</button>)
                  : <img src={x.url} alt={`${tab} photo ${i + 1}`} className="fc-media-tap" data-hpd-smoke="fc-media-img" onClick={() => (tab === "door" ? undefined : openBig(x))} />}
                {tab !== "door" && isGood(x) ? <b className="fc-media-approved" data-hpd-smoke="fc-media-approved">✓ Approved</b> : null}
                {tab === "door" ? <b className="fc-media-door-kind" data-hpd-smoke="fc-media-door-kind">{DOOR_LABEL[x.kind] || "📷 Other photo"}</b> : <div className="fc-media-num" data-hpd-smoke="fc-media-num">
                  <b data-hpd-smoke="fc-media-num-n">#{i + 1}</b>
                  <button type="button" aria-label={`Make it number ${i}`} disabled={i === 0} data-hpd-smoke="fc-media-num-up" onClick={() => move(tab as "before" | "after", x.id, -1)}>◀ #{Math.max(1, i)}</button>
                  <button type="button" aria-label={`Make it number ${i + 2}`} disabled={i === shown.length - 1} data-hpd-smoke="fc-media-num-down" onClick={() => move(tab as "before" | "after", x.id, 1)}>#{i + 2} ▶</button>
                </div>}
                {fromWorker(x) ? <b className="fc-media-from-worker" data-hpd-smoke="fc-media-from-worker">👷 From your worker{fromWorker(x)?.where ? ` · ${fromWorker(x)?.where}` : ""}</b> : null}
                {fromWorker(x) && onApprove ? <button type="button" className={`fc-media-ok${fromWorker(x)?.ok ? " is-on" : ""}`} aria-pressed={Boolean(fromWorker(x)?.ok)} disabled={busy} data-hpd-smoke="fc-media-ok" onClick={() => void approve(x)}>{fromWorker(x)?.ok ? "👍 Good · told your worker" : "👍 Good photo"}</button> : null}
                {asking === x.id ? (
                  <div className="fc-media-ask" data-hpd-smoke="fc-media-ask">
                    {fromWorker(x) ? <>
                      <RetakeReasons note={note} setNote={setNote} disabled={busy} />
                      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Or type why" data-hpd-smoke="fc-media-retake-note" />
                      <button type="button" className="is-retake" disabled={busy} data-hpd-smoke="fc-media-retake-yes" onClick={() => void drop(x, true)}>{busy ? "…" : "🔁 Delete and ask to retake"}</button>
                    </> : null}
                    <button type="button" className="is-delete" disabled={busy} data-hpd-smoke="fc-media-delete-yes" onClick={() => void drop(x, false)}>🗑 {fromWorker(x) ? "Only delete it here" : "Yes, delete it"}</button>
                    <button type="button" disabled={busy} data-hpd-smoke="fc-media-delete-no" onClick={() => { setAsking(""); setNote(""); }}>Keep it</button>
                  </div>
                ) : <button type="button" className="fc-media-del" aria-label="Delete" data-hpd-smoke="fc-media-delete" onClick={() => { setAsking(x.id); setNote(""); setSaid(""); }}>🗑</button>}
                <small>{x.mediaType === "video" ? "🎥" : "📷"} {i + 1}{x.capturedAt ? ` · ${new Date(x.capturedAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""} · <span data-hpd-smoke="fc-media-drive">{fromWorker(x) && !x.inDrive ? "☁️ in your Drive (HPD Worker Uploads)" : x.inDrive ? (x.driveId ? <a href={`https://drive.google.com/file/d/${encodeURIComponent(x.driveId)}/view`} target="_blank" rel="noreferrer" data-hpd-smoke="fc-media-drive-open">☁️ Open in Drive</a> : "☁️ in Drive") : x.driveError ? `⚠ not in Drive yet: ${x.driveError}` : "📱 on this phone, going to Drive"}</span></small>
              </li>
            ))}
          </ol>
        )}
      </div>
      {bigView}
    </div>
  );
}
