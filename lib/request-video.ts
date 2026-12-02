// 🎥 A screen video for Claude (owner, 1 Dec: "I should be able to upload video for you also as I am using the app and
// I'm letting you know what's going on with my audio recorded"). The video is too big for the request box, so it goes
// to the owner's Google Drive (HPD Video Backup / Claude requests) in pieces, read from the file a few MB at a time
// (never the whole video in memory: that closes the app on an iPhone). Four still frames from it ride with the request
// itself, so Claude sees the screen right away.
export const REQUEST_VIDEO_FOLDER = "Claude requests";
export const MAX_REQUEST_VIDEO_BYTES = 200 * 1024 * 1024;
const PIECE_BYTES = 30 * 256 * 1024;
type Api = (action: string, init: RequestInit) => Promise<Response>;
const defaultApi: Api = (action, init) => fetch(`/api/drive/${action}`, { ...init, method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(120000) });

async function answer(response: Response) {
  let body: Record<string, unknown> = {};
  try { body = await response.json(); } catch {}
  if (response.status === 401 || response.status === 403) throw new Error("Sign in to Google Drive first (Settings → Google Drive), then tap Save again.");
  if (!response.ok && !body.expired) throw new Error(String(body.error || `Drive did not take the video (HTTP ${response.status}).`));
  return body;
}

// Sends the video to Drive; returns the Drive file id. onProgress gets 0-100.
export async function uploadRequestVideo(file: Blob & { name?: string; type?: string }, requestId: string, onProgress: (percent: number) => void = () => {}, api: Api = defaultApi): Promise<string> {
  const total = file.size;
  if (!total) throw new Error("That video is empty.");
  if (total > MAX_REQUEST_VIDEO_BYTES) throw new Error("That video is over 200 MB. Record a shorter one (under 3 minutes).");
  const type = /^video\/[\w.+-]+$/.test(file.type || "") ? file.type : "video/mp4";
  const ext = (file.name || "").split(".").pop()?.toLowerCase() || (type.includes("quicktime") ? "mov" : "mp4");
  const started = await api("video-start", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mediaId: `request-${requestId}`, jobId: REQUEST_VIDEO_FOLDER, name: `Request ${requestId}.${ext}`, mimeType: type, size: total }),
  }).then(answer);
  if (started.done) { onProgress(100); return String(started.id); }
  const session = String(started.session || "");
  if (!session.startsWith("https://")) throw new Error("Drive did not start the video upload.");
  let saved = 0;
  onProgress(0);
  while (saved < total) {
    const end = Math.min(total, saved + PIECE_BYTES);
    const bytes = new Uint8Array(await file.slice(saved, end).arrayBuffer());
    const result = await api("video-piece", {
      headers: { "Content-Type": "application/octet-stream", "X-HPD-Session": encodeURIComponent(session), "X-HPD-Start": String(saved), "X-HPD-Total": String(total) },
      body: new Blob([bytes as BlobPart]),
    }).then(answer);
    if (result.done) { onProgress(100); return String(result.id); }
    const now = Number(result.saved) || 0;
    if (result.expired || now <= saved) throw new Error("Drive stopped taking the video. Tap Save again to retry.");
    saved = now;
    onProgress(Math.floor((saved / total) * 100));
  }
  throw new Error("Drive did not finish the video.");
}

// Four frames (at 20%, 40%, 60%, 80% of the video) in one small picture, 2 by 2. "" when the phone can't read the video.
export async function videoStillFrames(file: Blob, width = 720): Promise<string> {
  if (typeof document === "undefined") return "";
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "metadata"; video.src = url;
  const wait = (event: string, ms = 8000) => new Promise<void>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error("timeout")), ms);
    video.addEventListener(event, () => { window.clearTimeout(t); resolve(); }, { once: true });
    video.addEventListener("error", () => { window.clearTimeout(t); reject(new Error("error")); }, { once: true });
  });
  try {
    await wait("loadedmetadata");
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const vw = video.videoWidth || 360, vh = video.videoHeight || 640;
    const cell = Math.floor(width / 2), cellH = Math.round((cell * vh) / vw);
    const canvas = document.createElement("canvas");
    canvas.width = cell * 2; canvas.height = cellH * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const marks = duration ? [0.2, 0.4, 0.6, 0.8].map((f) => f * duration) : [0];
    for (let i = 0; i < marks.length; i += 1) {
      video.currentTime = marks[i];
      await wait("seeked", 4000).catch(() => undefined);
      ctx.drawImage(video, (i % 2) * cell, Math.floor(i / 2) * cellH, cell, cellH);
      ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect((i % 2) * cell, Math.floor(i / 2) * cellH, 64, 24);
      ctx.fillStyle = "#fff"; ctx.font = "bold 16px system-ui"; ctx.fillText(`${Math.round(marks[i])}s`, (i % 2) * cell + 8, Math.floor(i / 2) * cellH + 18);
    }
    for (const q of [0.7, 0.5, 0.35]) { const out = canvas.toDataURL("image/jpeg", q); if (out.length < 300000) return out; }
    return "";
  } catch { return ""; }
  finally { URL.revokeObjectURL(url); video.removeAttribute("src"); }
}
