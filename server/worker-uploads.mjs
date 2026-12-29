// 👷 Worker -> job card (owner, 25 Nov: "the workers should be able to take before and after pictures, send it back to the
// job card like I would do it from the app" + "send the jobs back to the job card as a package so I can email them when I
// generate the AFFIDAVIT"). The worker has no Google sign-in, so:
//   - the owner's app asks for a short pass for one job (worker-ticket, signed in): "<expiry>.<signature>", ~30 characters,
//     added to the worker link. The owner's Google access stays on the server, encrypted (KV "worker-owner").
//   - the worker page sends each Before / After photo or video with that pass (worker-start + worker-piece, no sign-in):
//     it can only add files to that job's folder in the owner's Drive (HPD Worker Uploads / <job>), nothing else.
//   - the owner's job card lists and pulls them in (worker-list, worker-file, worker-done, signed in), labeled Before / After.
import { handleDriveVideos } from "./drive-videos.mjs";
import { onMyWayText, sendSms, smsReady, usPhone } from "./tenant-sms.mjs";

export const WORKER_OWNER_ACTIONS = ["worker-ticket", "worker-list", "worker-file", "worker-done", "worker-chat-boss", "worker-retake", "worker-ok", "worker-hours", "worker-spots"];
export const WORKER_PUBLIC_ACTIONS = ["worker-start", "worker-piece", "worker-chat", "worker-jobs"];

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const ROOT_KIND = "hpd-worker-root";
const JOB_KIND = "hpd-worker-job";
const FILE_KIND = "hpd-worker-file";
const CHAT_KIND = "hpd-worker-chat";
const MAX_BYTES = 200 * 1024 * 1024;
const PASS_DAYS = 45;
const SESSION_URL = /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?[^\s#]*upload_id=[\w-]+[^\s#]*$/;
// The test job TEST-0001 too (owner, 8 Dec: "I'm not able to send the work in my test link"): its link was refused.
const JOB_ID = /^(?:[A-Z]{2}\d{5,6}|TEST-0001)$/;
const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(id);
const reply = (value, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
function fail(message, status = 503) { const e = new Error(message); e.status = status; throw e; }
const quote = (v) => v.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (v) => Uint8Array.from(atob(v.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function signature(env, job, until) {
  const k = await crypto.subtle.importKey("raw", unb64(env.HPD_DRIVE_ENCRYPTION_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`worker-pass|${job}|${until}`)));
  return b64url(sig.slice(0, 16));
}
// "<days since 2026-01-01 when it ends>.<signature>": short enough for a WhatsApp link.
const EPOCH = Date.UTC(2026, 0, 1);
export async function makePass(env, job, now = Date.now()) {
  const until = Math.ceil((now - EPOCH) / 86400000) + PASS_DAYS;
  return `${until.toString(36)}.${await signature(env, job, until)}`;
}
export async function checkPass(env, job, pass, now = Date.now()) {
  const m = /^([0-9a-z]{1,6})\.([A-Za-z0-9_-]{22})$/.exec(String(pass || ""));
  if (!m || !JOB_ID.test(job)) return false;
  const until = parseInt(m[1], 36);
  if (!(EPOCH + until * 86400000 > now)) return false;
  const want = await signature(env, job, until);
  let diff = want.length ^ m[2].length;
  for (let i = 0; i < want.length && i < m[2].length; i++) diff |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0;
}

function driveCalls(authHeaders, fetcher) {
  const call = (url, options = {}) => fetcher(url, { ...options, headers: { ...authHeaders, ...options.headers }, signal: AbortSignal.timeout(90000) });
  const findOne = async (q) => {
    const r = await call(`${DRIVE}/files?${new URLSearchParams({ q: `trashed = false and 'me' in owners and ${q}`, fields: "files(id)", pageSize: "1" })}`);
    if (!r.ok) fail(`Could not read Google Drive (HTTP ${r.status}).`);
    return (await r.json()).files?.[0]?.id || "";
  };
  const folder = async (name, kind, parent, create = true) => {
    const found = await findOne(`mimeType = '${FOLDER_MIME}' and appProperties has { key='hpdKind' and value='${kind}' }${parent ? ` and '${parent}' in parents and name = '${quote(name)}'` : ""}`);
    if (found || !create) return found;
    const r = await call(`${DRIVE}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}), appProperties: { hpdKind: kind } }) });
    if (!r.ok) fail(`Could not create the Drive folder (HTTP ${r.status}).`);
    const { id } = await r.json();
    if (!validId(id)) fail("Drive did not return the folder.");
    return id;
  };
  const jobFolder = async (job, create = true) => {
    const root = await folder("HPD Worker Uploads", ROOT_KIND, "", create);
    return root ? folder(job, JOB_KIND, root, create) : "";
  };
  return { call, findOne, jobFolder };
}

// 💬 Chat between the boss and the worker, per job (owner, 26 Nov: "instead of WhatsApp can we communicate ... a chat or
// an app"): one small file in the job's folder (HPD Worker Uploads / <job> / chat.json), last 200 messages.
const cleanText = (v) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000);
async function chat({ call, findOne, jobFolder }, job, add) {
  const dir = await jobFolder(job, Boolean(add));
  if (!dir) return [];
  const id = await findOne(`'${dir}' in parents and appProperties has { key='hpdKind' and value='${CHAT_KIND}' }`);
  let messages = [];
  if (id) {
    const r = await call(`${DRIVE}/files/${id}?alt=media`);
    if (!r.ok) fail(`Could not read the chat (HTTP ${r.status}).`);
    try { const d = JSON.parse(await r.text()); messages = Array.isArray(d.messages) ? d.messages : []; } catch { messages = []; }
  }
  if (!add) return messages;
  messages = [...messages, add].slice(-200);
  // ⭕ Circled photos are kept on the newest 6 redo requests only, so the chat stays light for his phone.
  let marks = 0;
  messages = messages.slice().reverse().map((m) => (m && m.retake && m.retake.mark && ++marks > 6 ? { ...m, retake: { ...m.retake, mark: undefined } } : m)).reverse();
  let fileId = id;
  if (!fileId) {
    const c = await call(`${DRIVE}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "chat.json", mimeType: "application/json", parents: [dir], appProperties: { hpdKind: CHAT_KIND, hpdJob: job } }) });
    if (!c.ok) fail(`Could not start the chat (HTTP ${c.status}).`);
    fileId = (await c.json()).id;
    if (!validId(fileId)) fail("Drive did not return the chat.");
  }
  const w = await call(`${UPLOAD}/${fileId}?uploadType=media&fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages }) });
  if (!w.ok) fail(`Could not send it (HTTP ${w.status}).`);
  return messages;
}

// 🕘 Clock in / out with the place (30 Nov idea list): the worker's phone sends where it is (if the worker allows it) and
// how far that is from the building; it goes in the job's chat, so the boss sees the time and a map link.
const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export function leftPlaces(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const p of v) {
    const w = typeof p === "string" ? p.replace(/[^\p{L}\p{N} #&/'().,-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40) : "";
    if (w && !out.includes(w)) out.push(w);
    if (out.length >= 6) break;
  }
  return out;
}
export function clockEntry(c, at) {
  if (!c || (c.kind !== "in" && c.kind !== "out")) return null;
  const lat = num(c.lat, -90, 90), lng = num(c.lng, -180, 180);
  const place = lat !== null && lng !== null ? { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 } : null;
  const dist = place ? num(c.dist, 0, 2e7) : null;
  const time = new Date(at).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const where = !place ? "place not shared" : dist === null ? "place shared" : dist <= 150 ? `at the building (${Math.round(dist)} m away)` : dist < 1000 ? `${Math.round(dist)} m from the building` : `${(dist / 1609.34).toFixed(1)} miles from the building`;
  // 🚪 13 Dec (plan item 22): "Clock out anyway" with HPD's places still missing their after photo: the place names go
  // with it (short words from HPD's work description, like "Bathroom" or "#3 Hopper door"), so the boss's alert names them.
  const left = c.kind === "out" ? leftPlaces(c.left) : [];
  return { at, from: "worker", text: `${c.kind === "in" ? "🟢 Clocked in" : "🔴 Clocked out"} at ${time} · ${where}${left.length ? ` · ⚠️ no after photo: ${left.join(", ")}` : ""}`, clock: { kind: c.kind, ...(place || {}), ...(dist !== null ? { dist: Math.round(dist) } : {}), ...(left.length ? { left } : {}) } };
}
// 👷 Live spot (plan, 2 Dec item 3: "see the worker live on the map while clocked in"): while he is clocked in, his page
// sends where the phone is every 2 minutes. Only the last spot is kept, on the job's chat file in the OWNER's Google
// Drive (appProperties, no public store, no daily write limit); clock out clears it. The owner's map reads today's spots.
export const nyDate = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export function spotProps(spot, at) {
  if (spot === null) return { hpdSpot: null, hpdSpotAt: null, hpdSpotDay: null };
  const lat = num(spot?.lat, -90, 90), lng = num(spot?.lng, -180, 180);
  if (lat === null || lng === null) return null;
  return { hpdSpot: `${Math.round(lat * 1e5) / 1e5},${Math.round(lng * 1e5) / 1e5}`, hpdSpotAt: at, hpdSpotDay: nyDate(new Date(at)) };
}
// 🛣 18 Dec (owner: "why is it a straight line, you should've followed my path"): his spots of the day (2 minutes apart, on the
// way and clocked in) kept as a short trail on the job's chat file, so the owner's map draws the streets he really took.
// 9 letters a point (New York minute + lat / lng from 40.4,-74.3 in 11 m steps, base 36), 13 a key, 4 keys: about 2 hours.
const TRAIL_KEYS = ["hpdTr0", "hpdTr1", "hpdTr2", "hpdTr3"];
const TRAIL_PER_KEY = 13;
const nyMinute = (at) => { const [h, m] = new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour12: false, hour: "2-digit", minute: "2-digit" }).split(":").map(Number); return (h % 24) * 60 + m; };
const b36 = (n) => n.toString(36).padStart(3, "0");
export function trailProps(prev, spot, at) {
  const lat = num(spot?.lat, 40.4, 41.0), lng = num(spot?.lng, -74.3, -73.6);
  if (lat === null || lng === null) return {};
  const day = nyDate(new Date(at));
  const p = prev || {};
  const old = p.hpdTrDay === day ? TRAIL_KEYS.map((k) => String(p[k] || "")).join("") : "";
  const pts = (old.match(/.{9}/g) || []).concat(b36(nyMinute(at)) + b36(Math.round((lat - 40.4) * 1e4)) + b36(Math.round((lng + 74.3) * 1e4))).slice(-TRAIL_KEYS.length * TRAIL_PER_KEY);
  const out = { hpdTrDay: day };
  TRAIL_KEYS.forEach((k, i) => { const v = pts.slice(i * TRAIL_PER_KEY, (i + 1) * TRAIL_PER_KEY).join(""); out[k] = v || null; });
  return out;
}
export function trailFrom(files, day = nyDate()) {
  const out = [];
  for (const f of files || []) {
    const p = f?.appProperties || {};
    const job = String(p.hpdJob || "");
    if (!JOB_ID.test(job) || p.hpdTrDay !== day) continue;
    for (const c of TRAIL_KEYS.map((k) => String(p[k] || "")).join("").match(/.{9}/g) || []) {
      const min = parseInt(c.slice(0, 3), 36), la = parseInt(c.slice(3, 6), 36), ln = parseInt(c.slice(6, 9), 36);
      if (![min, la, ln].every(Number.isFinite) || min >= 1440) continue;
      out.push({ job, min, lat: Math.round((40.4 + la / 1e4) * 1e5) / 1e5, lng: Math.round((-74.3 + ln / 1e4) * 1e5) / 1e5 });
    }
  }
  return out.sort((a, b) => a.min - b.min);
}
export function spotsFrom(files, now = Date.now()) {
  const out = [];
  for (const f of files || []) {
    const p = f?.appProperties || {};
    const job = String(p.hpdJob || ""), m = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(String(p.hpdSpot || ""));
    const at = String(p.hpdSpotAt || ""), t = Date.parse(at);
    if (!JOB_ID.test(job) || !m || !Number.isFinite(t) || now - t > 12 * 3600000) continue;
    out.push({ job, lat: Number(m[1]), lng: Number(m[2]), at });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
// ⏱ Time at the building vs clocked in (plan 9 Dec): each clock in / spot / clock out within 150 m of the building adds
// the minutes since the last one that was also near (at most 5, so a phone that slept or lost signal is not counted).
// Kept per day on the job's chat file (minutes only, no place). Clock out stops the counting.
export const NEAR_M = 150;
export function nearProps(prev, dist, at, kind = "") {
  const day = nyDate(new Date(at));
  const p = prev || {};
  const sameDay = p.hpdNearDay === day;
  let min = sameDay ? Math.max(0, Number(p.hpdNearMin) || 0) : 0;
  const d = num(dist, 0, 2e7);
  const near = d !== null && d <= NEAR_M;
  const last = sameDay ? Date.parse(String(p.hpdNearAt || "")) : NaN;
  if (near && Number.isFinite(last) && kind !== "in") { const gap = (Date.parse(at) - last) / 60000; if (gap > 0) min += Math.min(5, gap); }
  return { hpdNearDay: day, hpdNearMin: String(Math.round(min * 10) / 10), hpdNearAt: near && kind !== "out" ? at : null };
}
// 🧭 Your worker's day on the map (plan 8 Dec): each clock in / out also keeps its time on the job's chat file (only
// times, no place: the map uses the building), and stays after clock out, so the map can join today's jobs in order.
export function visitProps(kind, at) {
  const day = nyDate(new Date(at));
  if (kind === "in") return { hpdVisitDay: day, hpdVisitIn: at, hpdVisitOut: null };
  if (kind === "out") return { hpdVisitDay: day, hpdVisitOut: at };
  return null;
}
export function visitsFrom(files, day = nyDate()) {
  const out = [];
  for (const f of files || []) {
    const p = f?.appProperties || {};
    const job = String(p.hpdJob || "");
    if (!JOB_ID.test(job) || p.hpdVisitDay !== day) continue;
    const today = (v) => { const t = Date.parse(String(v || "")); return Number.isFinite(t) && nyDate(new Date(t)) === day ? String(v) : ""; };
    const tin = today(p.hpdVisitIn), tout = today(p.hpdVisitOut);
    if (!tin && !tout) continue;
    const near = p.hpdNearDay === day ? Number(p.hpdNearMin) : NaN;
    out.push({ job, in: tin, out: tout && (!tin || tout >= tin) ? tout : "", ...(Number.isFinite(near) && near >= 0 ? { near: Math.round(near) } : {}) });
  }
  return out.sort((a, b) => (a.in || a.out).localeCompare(b.in || b.out));
}
// 🚶 Worker left while clocked in (plan 6 Dec item 6): the spot carries how far the phone is from the building. Over 500 m
// (well past GPS error and the block), the job's shared entry gets WorkerAwayAt / WorkerAwayFar (no place, only metres),
// once per job a day (hpdAwayDay on the chat file), and the laptop's alert sender sends the owner one phone alert.
export const AWAY_M = 500;
export function awayFar(spot) {
  const d = num(spot?.dist, 0, 2e7);
  return d !== null && d > AWAY_M ? Math.round(d) : 0;
}
async function stampWorkerAway({ call, findOne, jobFolder }, env, fetcher, job, far, at) {
  if (!JOB_ID.test(job) || !far) return false;
  const dir = await jobFolder(job, false);
  const id = dir ? await findOne(`'${dir}' in parents and appProperties has { key='hpdKind' and value='${CHAT_KIND}' }`) : "";
  if (!validId(id)) return false;
  const day = nyDate(new Date(at));
  const g = await call(`${DRIVE}/files/${id}?fields=appProperties`);
  if (!g.ok || (await g.json().catch(() => ({})))?.appProperties?.hpdAwayDay === day) return false;
  const p = await call(`${DRIVE}/files/${id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appProperties: { hpdAwayDay: day } }) });
  if (!p.ok) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerAwayAt: at, WorkerAwayFar: far } }) });
    return r.ok;
  } catch { return false; }
}
async function setSpot({ call, findOne, jobFolder }, job, spot, at, extra = null, near = null) {
  const props = { ...(spotProps(spot, at) || {}), ...(extra || {}) };
  if (!Object.keys(props).length) return false;
  const dir = await jobFolder(job, false);
  const id = dir ? await findOne(`'${dir}' in parents and appProperties has { key='hpdKind' and value='${CHAT_KIND}' }`) : "";
  if (!validId(id)) return false;
  const point = spot && Number.isFinite(Number(spot.lat)) && Number.isFinite(Number(spot.lng));
  if (near || point) {
    const g = await call(`${DRIVE}/files/${id}?fields=appProperties`);
    const prev = g.ok ? (await g.json().catch(() => ({})))?.appProperties : null;
    if (near) Object.assign(props, nearProps(prev, near.dist, at, near.kind));
    if (point) Object.assign(props, trailProps(prev, spot, at)); // 🛣 his real path
  }
  const r = await call(`${DRIVE}/files/${id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appProperties: props }) });
  return r.ok;
}
async function sentFiles({ call, jobFolder }, job, withTaken = false) {
  const dir = await jobFolder(job, false);
  if (!dir) return [];
  const q = `trashed = false and '${dir}' in parents and appProperties has { key='hpdKind' and value='${FILE_KIND}' }`;
  const r = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(name,appProperties)", pageSize: "300" })}`);
  if (!r.ok) return [];
  return ((await r.json()).files || []).map((f) => ({ mediaId: String(f.appProperties?.hpdMediaId || ""), side: f.appProperties?.hpdSide === "after" ? "after" : "before",
    where: String(f.appProperties?.hpdWhere || ""), video: /\bvideo\b/i.test(f.name || ""), ok: f.appProperties?.hpdOk === "1", ...(withTaken ? { taken: String(f.appProperties?.hpdTaken || "") } : {}) }));
}

// Signed-in owner (called from handleDriveAuth after its Google identity checks).
export async function handleWorkerOwner(request, action, authHeaders, fetcher, env, keepOwner) {
  const drive = driveCalls(authHeaders, fetcher);
  const { call, jobFolder } = drive;
  try {
    let body = {};
    try { body = JSON.parse(await request.text() || "{}"); } catch { fail("Invalid request.", 400); }
    const job = String(body.jobId || "").toUpperCase();
    if (action === "worker-chat-boss") {
      if (!JOB_ID.test(job)) fail("Invalid job.", 400);
      const text = cleanText(body.text);
      return reply({ messages: await chat(drive, job, text ? { at: new Date().toISOString(), from: "boss", text } : null) });
    }
    // 🔁 28 Nov (owner: "delete any photo that the worker sent and ask him to retake it"): the worker's file goes to Drive's
    // trash (back from there for 30 days) and the chat gets the request, which the worker's page shows in red until a new
    // photo for that side and spot comes in.
    const jobUpload = async () => {
      if (!JOB_ID.test(job)) fail("Invalid job.", 400);
      const fileId = String(body.fileId || "");
      if (!validId(fileId)) fail("Invalid file.", 400);
      const meta = await call(`${DRIVE}/files/${fileId}?fields=id,name,ownedByMe,trashed,parents,appProperties`);
      if (!meta.ok) fail(`Could not read Google Drive (HTTP ${meta.status}).`, meta.status === 404 ? 404 : 503);
      const m = await meta.json();
      const dir = await jobFolder(job, false);
      if (!m.ownedByMe || m.appProperties?.hpdKind !== FILE_KIND || !dir || !(m.parents || []).includes(dir)) fail("Not this job's worker upload.", 403);
      return { fileId, m };
    };
    // 👍 30 Nov (idea list, owner: "build all 5"): the boss marks a worker's photo good; the worker's page shows "👍 Boss OK".
    if (action === "worker-ok") {
      const { fileId, m } = await jobUpload();
      if (m.trashed) fail("This one was deleted.", 410);
      const ok = body.ok !== false;
      const p = await call(`${DRIVE}/files/${fileId}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appProperties: { hpdOk: ok ? "1" : null } }) });
      if (!p.ok) fail(`Could not mark it (HTTP ${p.status}).`);
      return reply({ ok });
    }
    if (action === "worker-retake") {
      const { fileId, m } = await jobUpload();
      if (!m.trashed) {
        const t = await call(`${DRIVE}/files/${fileId}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
        if (!t.ok) fail(`Could not delete it (HTTP ${t.status}).`);
      }
      const side = m.appProperties?.hpdSide === "after" ? "after" : "before";
      const where = cleanText(m.appProperties?.hpdWhere || "").slice(0, 48);
      const video = /\bvideo\b/i.test(m.name || "");
      const note = cleanText(body.note).slice(0, 300);
      const what = `${side === "after" ? "AFTER" : "BEFORE"} ${video ? "video" : "photo"}${where ? ` · ${where}` : ""}`;
      const text = `🔁 Please take this again: ${what}.${note ? ` ${note}` : ""}`;
      // ⭕ 15 Dec (owner: "tell him where to take the picture"): the photo with your red circle, small (a 640 px JPEG), so his
      // link shows exactly where to look. Only a JPEG picture, at most ~150 KB.
      const mark = typeof body.mark === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.mark) && body.mark.length <= 200000 ? body.mark : "";
      return reply({ messages: await chat(drive, job, { at: new Date().toISOString(), from: "boss", text, retake: { side, where, video, ...(mark ? { mark } : {}) } }) });
    }
    // ⏱ 30 Nov idea 3: the week's clock in / out from every job's chat (for paying the worker). Time, kind and meters only.
    if (action === "worker-hours") {
      const days = Math.max(1, Math.min(62, Number(body.days) || 14));
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const q = `trashed = false and modifiedTime > '${since}' and appProperties has { key='hpdKind' and value='${CHAT_KIND}' }`;
      const r = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(id,appProperties)", pageSize: "60" })}`);
      if (!r.ok) fail(`Could not read Google Drive (HTTP ${r.status}).`);
      const jobs = [];
      for (const f of (await r.json()).files || []) {
        const jid = String(f.appProperties?.hpdJob || "");
        if (!JOB_ID.test(jid) || !validId(f.id)) continue;
        const c = await call(`${DRIVE}/files/${f.id}?alt=media`);
        if (!c.ok) continue;
        let messages = [];
        try { const d = JSON.parse(await c.text()); messages = Array.isArray(d.messages) ? d.messages : []; } catch { continue; }
        const clocks = messages.filter((m) => m?.clock && (m.clock.kind === "in" || m.clock.kind === "out") && String(m.at || "") >= since)
          .map((m) => ({ at: String(m.at), kind: m.clock.kind, ...(Number.isFinite(m.clock.dist) ? { dist: m.clock.dist } : {}) }));
        if (clocks.length) jobs.push({ job: jid, clocks });
      }
      return reply({ jobs });
    }
    if (action === "worker-spots") {
      const q = `trashed = false and appProperties has { key='hpdKind' and value='${CHAT_KIND}' } and (appProperties has { key='hpdSpotDay' and value='${nyDate()}' } or appProperties has { key='hpdVisitDay' and value='${nyDate()}' })`;
      const r = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(appProperties)", pageSize: "50" })}`);
      if (!r.ok) fail(`Could not read Google Drive (HTTP ${r.status}).`);
      const files = (await r.json()).files;
      return reply({ spots: spotsFrom(files), visits: visitsFrom(files), trail: trailFrom(files) });
    }
    if (action === "worker-ticket") {
      if (!JOB_ID.test(job)) fail("Invalid job.", 400);
      await keepOwner();
      return reply({ pass: await makePass(env, job) });
    }
    if (action === "worker-list") {
      if (!JOB_ID.test(job)) fail("Invalid job.", 400);
      const dir = await jobFolder(job, false);
      if (!dir) return reply({ files: [] });
      const q = `trashed = false and '${dir}' in parents and appProperties has { key='hpdKind' and value='${FILE_KIND}' }`;
      const r = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(id,name,mimeType,size,createdTime,appProperties)", pageSize: "200", orderBy: "createdTime" })}`);
      if (!r.ok) fail(`Could not read Google Drive (HTTP ${r.status}).`);
      const files = ((await r.json()).files || []).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, size: Number(f.size || 0), at: f.createdTime,
        side: f.appProperties?.hpdSide === "after" ? "after" : "before", done: f.appProperties?.hpdOnCard === "1", taken: f.appProperties?.hpdTaken || f.createdTime, where: f.appProperties?.hpdWhere || "", ok: f.appProperties?.hpdOk === "1" }));
      // 26 Nov (owner: "they should save automatically in my Google"): the job's Drive folder, for the card's 📂 button.
      return reply({ files, folder: dir });
    }
    if (action === "worker-file" || action === "worker-done") {
      const ids = (action === "worker-file" ? [body.fileId] : Array.isArray(body.fileIds) ? body.fileIds : []).map(String).slice(0, 200);
      if (!ids.length || !ids.every(validId)) fail("Invalid file.", 400);
      for (const id of ids) {
        const meta = await call(`${DRIVE}/files/${id}?fields=id,mimeType,ownedByMe,trashed,appProperties`);
        if (!meta.ok) fail(`Could not read Google Drive (HTTP ${meta.status}).`, meta.status === 404 ? 404 : 503);
        const m = await meta.json();
        if (!m.ownedByMe || m.trashed || m.appProperties?.hpdKind !== FILE_KIND) fail("Not a worker upload.", 403);
        if (action === "worker-file") {
          const r = await call(`${DRIVE}/files/${id}?alt=media`);
          if (!r.ok) fail(`Could not download it (HTTP ${r.status}).`);
          return new Response(r.body, { headers: { "Content-Type": m.mimeType || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
        }
        const p = await call(`${DRIVE}/files/${id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appProperties: { hpdOnCard: "1" } }) });
        if (!p.ok) fail(`Could not mark it (HTTP ${p.status}).`);
      }
      return reply({ ok: true });
    }
    fail("Not found.", 404);
  } catch (e) {
    return reply({ error: e.status ? e.message : "Worker files could not be read right now." }, e.status || 503);
  }
}

// 📸 After photos in: send it (plan item 60): the first After photo of a visit also stamps WorkerAfterAt, and the phone
// alert job (scripts/send-push.mjs) sends "After photos in for <job>: tap to send the paperwork". Job number + time only.
export async function announceWorkerNew(env, fetcher, job, now = new Date(), after = false) {
  if (!JOB_ID.test(job)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerNewAt: now.toISOString(), ...(after ? { WorkerAfterAt: now.toISOString() } : { WorkerStartedAt: now.toISOString() }) } }) });
    return r.ok;
  } catch { return false; }
}

// 📸 28 Dec (auto upgrade, "Alert when the missing after photo comes in"): the boss tapped 📩 Ask him for the after photo
// ("Send the after photo of: A · B" in the chat). Once a file of every place he asked for is on Drive, the job's shared
// entry gets two times (his ask, and now); the alert run (scripts/send-push.mjs) rings once per ask. No names or places.
const ASK_AFTER = "Send the after photo of:";
const placeKey = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
// The places of the boss's last ask still without an after photo; null = he never asked. (A long name was cut to 40 letters.)
export function askedAfterLeft(messages, files) {
  const ask = (messages || []).filter((m) => m?.from === "boss" && String(m.text || "").startsWith(ASK_AFTER)).pop();
  const places = ask ? String(ask.text).slice(ASK_AFTER.length).split("·").map((p) => p.trim()).filter(Boolean) : [];
  if (!places.length) return null;
  const have = (files || []).filter((f) => f.side === "after").map((f) => placeKey(f.where));
  return { at: String(ask.at || ""), left: places.filter((p) => { const k = placeKey(p); return !have.some((w) => w === k || (p.length >= 38 && w.startsWith(k))); }) };
}
export async function stampAskedAfterIn(env, fetcher, job, askedAt, now = new Date()) {
  if (!JOB_ID.test(job) || !Number.isFinite(Date.parse(askedAt))) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerAskedInAt: now.toISOString(), WorkerAskedAt: askedAt } }) });
    return r.ok;
  } catch { return false; }
}

// 📅 29 Dec (auto upgrade, "Alert when the return visit is done"): the boss sent him back for the 🚫 places (ReturnVisitAt +
// ReturnVisitPlaces on the job's shared entry). Once every one of them has an after photo taken since then (the same rule
// as "✅ Return visit done" on the job card), the entry gets two times and the alert run rings once per return visit.
export function returnVisitLeft(entry, files) {
  const since = Date.parse(entry?.ReturnVisitAt || "");
  const places = String(entry?.ReturnVisitPlaces || "").split("·").map((p) => p.trim()).filter(Boolean);
  if (!Number.isFinite(since) || !places.length || String(entry.HpdClosedReason || "").trim()) return null;
  const have = (files || []).filter((f) => f.side === "after" && !(Date.parse(f.taken || "") < since)).map((f) => placeKey(f.where));
  return { at: String(entry.ReturnVisitAt), left: places.filter((p) => { const k = placeKey(p); return !have.some((w) => w === k || (w.length > 0 && p.length > 40 && k.startsWith(w) && w.length >= placeKey(p.slice(0, 38)).length)); }) };
}
export async function checkReturnVisit(env, fetcher, job, files, now = new Date()) {
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/overrides`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { asked: true, left: -1, told: false }; // not known: his phone asks once more
    const entry = (await r.json())?.overrides?.[job];
    const visit = returnVisitLeft(entry, files);
    if (!visit) return { asked: false, left: 0, told: false };
    if (visit.left.length) return { asked: true, left: visit.left.length, told: false };
    if (entry.WorkerReturnFor === visit.at) return { asked: true, left: 0, told: true }; // this visit already rang
    const w = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerReturnInAt: now.toISOString(), WorkerReturnFor: visit.at } }) });
    return { asked: true, left: 0, told: w.ok };
  } catch { return { asked: true, left: -1, told: false }; }
}

// 🔔 Clock in / out and "Job done" (30 Nov idea 2: a phone alert to the boss): the job's shared entry gets the kind, the
// time and how far from the building (meters, only when far). No place, names or text on the status server; the
// 10-minute alert run (scripts/send-push.mjs) turns it into an alert.
// 👀 Opened: only the time goes on the job's shared entry (the alert run turns the first one of the day into an alert).
export async function stampWorkerOpened(env, fetcher, job, now = new Date()) {
  if (!JOB_ID.test(job)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerOpenAt: now.toISOString() } }) });
    return r.ok;
  } catch { return false; }
}

// 📶 15 Dec (owner: "photos wait and upload by themselves when signal comes back. Your card shows N waiting on his phone"):
// the number of photos / messages kept on his phone and the time. Nothing else.
export async function stampWorkerWaiting(env, fetcher, job, n, now = new Date()) {
  if (!JOB_ID.test(job)) return false;
  const count = Math.max(0, Math.min(999, Math.round(Number(n) || 0)));
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerWaiting: count, WorkerWaitingAt: now.toISOString() } }) });
    return r.ok;
  } catch { return false; }
}

export async function stampWorkerClock(env, fetcher, job, kind, dist, now = new Date(), left = []) {
  if (!JOB_ID.test(job) || !["in", "out", "done", "onway"].includes(kind)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  const far = Number.isFinite(Number(dist)) && Number(dist) > 150 ? Math.round(Number(dist)) : 0;
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerClockAt: now.toISOString(), WorkerClockKind: kind, WorkerClockFar: far, ...(kind === "out" ? { WorkerClockLeft: leftPlaces(left).join(" · ") } : {}) } }) });
    return r.ok;
  } catch { return false; }
}

// 🚪 3 Dec (owner, ER11183): the worker tapped No access / Refused / Done by someone else: the job's shared entry gets the
// key and the time (no words), so the owner's map records it and starts the 72-hour counter by itself.
// The same chat lines as lib/worker-outcome.ts workerOutcomeText ("🚪 HPD job ER00108 · No access: nobody let me in. ...").
const WORKER_OUTCOME_LINES = { no_access: ["🚪", "No access: nobody let me in"], refused_access: ["🚫", "Refused access: they would not let me do the work"], completed_by_others: ["👷", "Done by someone else: the work was already done"] };
export const WORKER_OUTCOME_KEYS = Object.keys(WORKER_OUTCOME_LINES);
export function workerOutcomeKey(text) {
  const s = String(text || "");
  return WORKER_OUTCOME_KEYS.find((k) => s.startsWith(`${WORKER_OUTCOME_LINES[k][0]} HPD job `) && s.includes(` · ${WORKER_OUTCOME_LINES[k][1]}.`)) || "";
}
export async function stampWorkerOutcome(env, fetcher, job, outcome, at = new Date().toISOString()) {
  if (!JOB_ID.test(job) || !WORKER_OUTCOME_KEYS.includes(outcome)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerOutcome: outcome, WorkerOutcomeAt: at } }) });
    return r.ok;
  } catch { return false; }
}

// 🔨 3 Dec (owner, ER00186: "It's still saying visiting ... the Worker has already started the job"): the worker's
// "▶ Yes, I'm in: start the job" (the chat line "▶ HPD job ER00186: I got in, starting the work.") stamps the job's
// shared entry, so the owner's map shows 🔨 Working (lib/on-site.ts). Job number and time only.
export const isWorkerStartText = (text) => /^▶ HPD job \S+: I got in\b/.test(String(text || ""));
export async function stampWorkerStarted(env, fetcher, job, at = new Date().toISOString()) {
  if (!JOB_ID.test(job)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerStartedAt: at } }) });
    return r.ok;
  } catch { return false; }
}

// 🔄 22 Dec: the worker reset his card (lib/card-reset.ts workerResetText): his outcome is taken back; the clock stays as it was.
export const isWorkerResetText = (text) => /^🔄 HPD job \S+ · Card reset to correct a mistake\.$/u.test(String(text || ""));
export async function stampWorkerReset(env, fetcher, job, clock = "", at = new Date().toISOString()) {
  if (!JOB_ID.test(job)) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerResetAt: at, WorkerOutcome: "", WorkerStartedAt: "", WorkerClockKind: ["in", "out", "onway"].includes(clock) ? clock : "" } }) });
    return r.ok;
  } catch { return false; }
}

// 📅 22 Dec: the appointment the worker saved (lib/worker-appt.ts workerApptText): only the day, the time and the state go on
// the job's shared entry, never his note or the tenant.
export function workerApptStamp(text) {
  const m = /^📅 HPD job \S+ · Appointment (confirmed|asked, waiting for an answer|cancelled): \w{3} (\d\d)\/(\d\d)\/(\d{4}), (\d{1,2}):(\d\d) ([AP]M) to (\d{1,2}):(\d\d) ([AP]M)\./u.exec(String(text || ""));
  if (!m) return "";
  const t = (h, mm, ap) => `${String((Number(h) % 12) + (ap === "PM" ? 12 : 0)).padStart(2, "0")}:${mm}`;
  return `${m[4]}-${m[2]}-${m[3]} ${t(m[5], m[6], m[7])}-${t(m[8], m[9], m[10])} ${m[1] === "confirmed" || m[1] === "cancelled" ? m[1] : "requested"}`;
}
export async function stampWorkerAppt(env, fetcher, job, stamp, at = new Date().toISOString()) {
  if (!JOB_ID.test(job) || !stamp) return false;
  const worker = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
  try {
    const r = await fetcher(`${worker}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: job, merge: true, patch: { WorkerAppt: stamp, WorkerApptAt: at } }) });
    return r.ok;
  } catch { return false; }
}

// The worker's phone (no sign-in): only with a valid pass for that job. getAccess() renews the owner's Google access
// from the saved, encrypted sign-in.
// 📲 18 Dec (owner: "Start the visit means the job is sent to the worker ... it should automatically go to the worker's page,
// he should see which job came in today"): the jobs sent to him (WorkerSentAt on the job's shared entry, last 45 days, not
// sent to HPD or closed), newest first, at most 30. Job number and the time only; his phone asks with a pass it already has.
export function workerJobsFrom(overrides, now = Date.now()) {
  return Object.entries(overrides || {})
    .filter(([id, v]) => JOB_ID.test(id) && v && typeof v === "object" && v.WorkerSentAt && now - Date.parse(v.WorkerSentAt) < PASS_DAYS * 86400000
      && !v.PaperworkSentAt && !v.PackageEmailedAt && !v.HpdClosedReason)
    .map(([id, v]) => ({ id, sentAt: String(v.WorkerSentAt) }))
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .slice(0, 30);
}
export async function handleWorkerPublic(request, action, env, fetcher, getAccess, isOwner = async () => false) {
  try {
    const job = String(request.headers.get("X-HPD-Job") || "").toUpperCase();
    if (!(await checkPass(env, job, request.headers.get("X-HPD-Pass")))) fail("This link has no upload pass or it ended: ask your boss to send the job again.", 403);
    if (action === "worker-piece") return handleDriveVideos(request, "video-piece", {}, fetcher);
    if (action === "worker-jobs") {
      const status = String(env?.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
      const r = await fetcher(`${status}/overrides`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) fail("Could not read your jobs right now.", 502);
      const d = await r.json().catch(() => ({}));
      const jobs = workerJobsFrom(d?.overrides);
      return reply({ jobs: await Promise.all(jobs.map(async (j) => ({ ...j, pass: await makePass(env, j.id) }))) });
    }
    if (action === "worker-chat") {
      let b = {};
      try { b = JSON.parse(await request.text() || "{}"); } catch { fail("Invalid request.", 400); }
      // 👀 The worker opened the job link (owner, 11 Dec: "how will you know that he opened it from his phone ... sometime I
      // open it also"): the owner's phone (signed in to the app, or marked as the boss's phone) is not counted.
      // 📶 15 Dec: how many photos / messages still wait on his phone (no signal there): a count only, on the job's shared entry.
      if (typeof b.waiting === "number" && !b.text && !b.clock && !b.done && !b.spot && !b.onway) return reply({ counted: await stampWorkerWaiting(env, fetcher, job, b.waiting) });
      if (b.opened === true) {
        const boss = b.boss === true || (await isOwner().catch(() => false));
        if (boss) return reply({ counted: false, boss: true });
        return reply({ counted: await stampWorkerOpened(env, fetcher, job) });
      }
      const access = await getAccess();
      if (!access) fail("Your boss's Google sign-in needs renewing: ask your boss to open the app.", 503);
      const drive = driveCalls({ Authorization: `Bearer ${access}` }, fetcher);
      const at = new Date().toISOString();
      // 🚗 On my way (1 Dec idea 1): one text to the tenant (the same fixed words every time, once per job in 2 hours),
      // and a line in the chat so the boss knows. No text service or no tenant phone: the phone's own Messages opens.
      if (b.onway === true) {
        const minutes = Math.max(5, Math.min(120, Math.round(Number(b.minutes) || 20)));
        const before = await chat(drive, job, null);
        const recent = before.some((m) => m && m.onway && Date.now() - Date.parse(m.at) < 2 * 3600000);
        const words = onMyWayText({ job, address: b.address, minutes });
        const phone = usPhone(b.phone);
        let texted = false, why = "";
        if (recent) why = "already";
        else if (!phone) why = "no-phone";
        else if (!smsReady(env)) why = "not-set-up";
        else { const r = await sendSms(env, phone, words, fetcher); texted = r.sent; why = r.sent ? "" : String(r.reason || "not sent").slice(0, 160); }
        const messages = recent ? before : await chat(drive, job, { at, from: "worker", text: `🚗 On my way · about ${minutes} min${texted ? " · the tenant got a text" : ""}`, onway: true });
        if (!recent) await stampWorkerClock(env, fetcher, job, "onway");
        return reply({ messages, texted, why, text: words });
      }
      if (b.spot && !b.clock && !b.text) {
        // 🚗 11 Dec: a spot from "On my way" (before the clock in): shown on the job card, not counted at the building, no alert.
        const way = b.spot.way === true;
        const ok = await setSpot(drive, job, b.spot, at, null, way ? null : { dist: b.spot.dist, kind: "spot" });
        const far = ok && !way ? awayFar(b.spot) : 0;
        if (far) await stampWorkerAway(drive, env, fetcher, job, far, at).catch(() => false);
        return reply({ ok });
      }
      // 📸 His after photo just arrived: is everything the boss asked for in? (Read from the chat and Drive, not from his phone.)
      if (b.askedIn === true && !b.text && !b.clock && !b.done) {
        const inNow = await sentFiles(drive, job, true); // with the time taken: stays here, never sent to his phone
        const asked = askedAfterLeft(await chat(drive, job, null), inNow);
        const all = Boolean(asked && !asked.left.length);
        return reply({ asked: Boolean(asked), left: asked ? asked.left.length : 0, told: all ? await stampAskedAfterIn(env, fetcher, job, asked.at) : false, ...(b.revisit === true ? { visit: await checkReturnVisit(env, fetcher, job, inNow) } : {}) });
      }
      const clock = clockEntry(b.clock, at);
      const text = cleanText(b.text);
      const messages = await chat(drive, job, clock || (text ? { at, from: "worker", text, ...(b.done === true ? { done: true } : {}) } : null));
      if (clock) {
        await stampWorkerClock(env, fetcher, job, clock.clock.kind, clock.clock.dist, undefined, clock.clock.left);
        await setSpot(drive, job, clock.clock.kind === "out" ? null : Number.isFinite(clock.clock.lat) ? clock.clock : undefined, at, visitProps(clock.clock.kind, at), { dist: clock.clock.dist, kind: clock.clock.kind }).catch(() => false);
      }
      else if (text && b.done === true) await stampWorkerClock(env, fetcher, job, "done");
      else if (text && workerOutcomeKey(text)) await stampWorkerOutcome(env, fetcher, job, workerOutcomeKey(text), at);
      else if (text && isWorkerResetText(text)) await stampWorkerReset(env, fetcher, job, [...messages].reverse().find((m) => m.clock)?.clock?.kind || "", at);
      else if (text && workerApptStamp(text)) await stampWorkerAppt(env, fetcher, job, workerApptStamp(text), at);
      else if (text && isWorkerStartText(text)) await stampWorkerStarted(env, fetcher, job, at);
      // ✅ The worker's own sent files (side, room, 👍) for the room checklist: no names, links or other jobs.
      return reply(b.files === true ? { messages, files: await sentFiles(drive, job) } : { messages });
    }
    if (!request.headers.get("Content-Type")?.startsWith("application/json")) fail("JSON request required.", 415);
    let body;
    try { body = JSON.parse(await request.text()); } catch { fail("Invalid request.", 400); }
    const mediaId = String(body.mediaId || "");
    const size = Number(body.size);
    const side = body.side === "after" ? "after" : "before";
    if (!/^[\w:.+-]{1,100}$/.test(mediaId)) fail("Invalid file id.", 400);
    if (!Number.isInteger(size) || size <= 0 || size > MAX_BYTES) fail("This file is too big (200 MB at most): record a shorter video.", 400);
    const mime = /^(image|video)\/[\w.+-]+$/.test(body.mimeType || "") ? body.mimeType : "";
    if (!mime) fail("Only photos and videos.", 400);
    const access = await getAccess();
    if (!access) fail("Your boss's Google sign-in needs renewing: ask your boss to open the app.", 503);
    const { call, findOne, jobFolder } = driveCalls({ Authorization: `Bearer ${access}` }, fetcher);
    const dir = await jobFolder(job);
    const existing = await findOne(`'${dir}' in parents and appProperties has { key='hpdMediaId' and value='${quote(mediaId)}' }`);
    if (existing) return reply({ done: true, id: existing });
    const ext = mime.startsWith("video/") ? (mime.includes("quicktime") ? "mov" : "mp4") : (mime.includes("png") ? "png" : mime.includes("heic") ? "heic" : "jpg");
    // Numbering counts what is already in the job's folder (owner, 25 Nov: "is photo numbering good"): a fresh opening of
    // the worker link no longer starts again at 1, so there are never two "BEFORE photo 1" files.
    // 📍 Where it was taken (Kitchen, Bathroom…): in the name and numbered per spot.
    const spotRaw = String(body.where || "").replace(/[^\p{L}\p{N} #'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 48);
    const spot = spotRaw ? spotRaw[0].toUpperCase() + spotRaw.slice(1) : "";
    const label = `${job} ${side === "after" ? "AFTER" : "BEFORE"} ${spot ? `${spot} ` : ""}${mime.startsWith("video/") ? "video" : "photo"} `;
    let n = Math.max(1, Math.min(999, Number(body.n) || 1));
    const have = await call(`${DRIVE}/files?${new URLSearchParams({ q: `trashed = false and '${dir}' in parents and appProperties has { key='hpdKind' and value='${FILE_KIND}' }`, fields: "files(name)", pageSize: "1000" })}`);
    if (have.ok) {
      let top = 0;
      for (const f of (await have.json()).files || []) {
        const name = String(f.name || "");
        if (name.startsWith(label)) top = Math.max(top, parseInt(name.slice(label.length), 10) || 0);
      }
      n = Math.min(999, top + 1);
    }
    // The day it was taken in the name (owner, 25 Nov: "the date you can save in the file name itself").
    const taken = Number.isFinite(Date.parse(body.takenAt)) ? new Date(body.takenAt) : new Date();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(taken);
    // 25 Nov: "labeled" = the worker's phone already printed OMO / location / address / date on the photo (not printed twice).
    const labeled = body.labeled === true && !mime.startsWith("video/") ? " labeled" : "";
    // 📷 15 Dec (owner: "in the file name ... work order number, address, location like the kitchen, apt number ... everything
    // detailed"): "EQ24929 AFTER 4th room from north window upper sash photo 2 2026-12-15 - Apt 3G - 123 Main St.jpg".
    // The job, side, place and number stay first (the numbering above and the app read them); the date (not the time, owner), apartment and address follow.
    const clean = (v, max) => String(v || "").replace(/,\s*\d{5}$/, "").replace(/[^\p{L}\p{N} #'.,-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
    const aptRaw = clean(String(body.apt || "").replace(/^apt\.?\s*/i, ""), 12);
    const where = [aptRaw ? `Apt ${aptRaw.toUpperCase()}` : "", clean(body.address, 60)].filter(Boolean).join(" - ");
    const name = `${label}${n} ${day}${where ? ` - ${where}` : ""}${labeled}.${ext}`;
    const start = await call(`${UPLOAD}?uploadType=resumable&fields=id`, { method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(size) },
      body: JSON.stringify({ name, parents: [dir], appProperties: { hpdKind: FILE_KIND, hpdMediaId: mediaId, hpdSide: side, hpdJob: job, hpdTaken: taken.toISOString(), ...(spot ? { hpdWhere: spot } : {}) } }) });
    const session = start.headers.get("Location") || "";
    if (!start.ok || !SESSION_URL.test(session)) fail(`The upload could not start (HTTP ${start.status}).`);
    // 📸 New worker photos (plan item 43): the first photo of the worker's visit stamps the job's shared entry, so the
    // boss's map and Home card show "new from worker". Job number and time only; once per visit (status server limits).
    const afterIn = body.afterIn === true && side === "after";
    if (body.announce === true || afterIn) await announceWorkerNew(env, fetcher, job, new Date(), afterIn);
    return reply({ session });
  } catch (e) {
    return reply({ error: e.status ? e.message : "The upload could not start. Try again." }, e.status || 503);
  }
}
