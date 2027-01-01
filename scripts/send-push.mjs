// Phone alerts (owner, 20 Oct: "ring for all notifications", app closed / phone locked). Runs in the 10-minute fetcher
// after the emails and invitations are read: anything new since the last run -> an alert to every phone that turned
// alerts on (Alerts page). Each kind its own alert (20 Oct: "unique alerts for bids, notices, rejections, requests"):
// 💰 you won a job (cha-ching), ⏱ 24/72-hour notice, 📋 documents request (Gafur / AEP), 💵 payment rejected, 📩 message / reply (Lewis...),
// 🧾 new invitation to bid, ⏰ a 24-hour notice under 6 hours.
// What was already alerted is kept as short hashes in data/push_state.json (no names, no text). The first run only
// remembers. Needs VAPID_PRIVATE_KEY (GitHub secret) and HPD_PRIVATE_DATA_KEY; without them it does nothing.
//
//   node scripts/send-push.mjs            (CI)
//   node scripts/send-push.mjs --dry-run  (show what would be sent, send nothing)
import "./status-key.mjs"; // 🔒 the status server answers only with the key
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { nightBeforeText, sendSms, smsReady, usPhone } from "../server/tenant-sms.mjs";

const ROOT = process.cwd();
const DRY = process.argv.includes("--dry-run");
const ALERT = process.argv.includes("--alert"); // one alert to every phone: --title "…" --body "…" --url "/map/…" (Claude finished a request)
const TEST = process.argv.includes("--test") || ALERT;
const argOf = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] || "" : ""; };
const BRIEF_NOW = process.argv.includes("--briefing"); // the morning briefing right now (owner asked to see it)
const WRAP_NOW = process.argv.includes("--wrapup");
const MONEY_NOW = process.argv.includes("--money"); // the Friday money report right now // the evening wrap-up right now // one test alert to every phone, nothing else (owner asked to try it)
const STATE = path.join(ROOT, "data", "push_state.json");
const WORKER = (process.env.HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev").replace(/\/$/, "");
const SITE = "https://hpd-bid-dashboard-2026.pages.dev";
export const PUSH_PUBLIC_KEY = "BBmtmIohi2rinq4pj68d--uCtbicYU9SraMID56vmadykHCEtF0kuoEBQshq0N81V7BhHK-ovdLmvLrutzdv1M0";

const h = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
const money = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
function keyBuf() {
  const file = path.join(ROOT, "data/private/HPD_PRIVATE_DATA_KEY.txt");
  const text = process.env.HPD_PRIVATE_DATA_KEY || (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
  const k = Buffer.from(text.trim(), "base64");
  return k.length === 32 ? k : null;
}
export function openSealed(buf, k) {
  const d = crypto.createDecipheriv("aes-256-gcm", k, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]);
}
function vapidPrivate() {
  if (process.env.VAPID_PRIVATE_KEY) return process.env.VAPID_PRIVATE_KEY.trim();
  const f = path.join(ROOT, "data/private/VAPID_KEYS.json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).privateKey : "";
}
const name = (from) => String(from || "").replace(/<[^>]*>/g, "").replace(/"/g, "").replace(/\s*\(HPD\)\s*/i, "").replace(/^([^,]+),\s*(.+)$/, "$2 $1").trim();

// Weekdays 8 AM - 8 PM in New York (repeat reminders only then; no 3 AM alerts).
export function workingHours(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  const hour = Number(p.hour);
  return !["Sat", "Sun"].includes(p.weekday) && hour >= 8 && hour < 20;
}

// Quiet hours (owner idea, 3 Nov): no phone alerts 9 PM - 7 AM New York time, except 24-hour notices and emergencies.
// Held alerts are not marked as sent, so they go out with the first run after 7 AM.
export function quietHours(now = Date.now()) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date(now)));
  return hour >= 21 || hour < 7;
}
export const QUIET_EXEMPT = new Set(["urgent", "notice"]);
export function holdQuiet(list, now = Date.now()) {
  if (!quietHours(now)) return { send: list, held: [] };
  return { send: list.filter((a) => QUIET_EXEMPT.has(a.kind)), held: list.filter((a) => !QUIET_EXEMPT.has(a.kind)) };
}

// 🌙 Forgot to clock out: 6 PM New York on the day he clocked in, or 10 hours after the clock in.
export function forgotClockOut(inAt, now = Date.now()) {
  if (now - inAt >= 10 * 3600000) return true;
  const a = nyParts(inAt), n = nyParts(now);
  return `${a.year}-${a.month}-${a.day}` === `${n.year}-${n.month}-${n.day}` && Number(n.hour) >= 18;
}

export function workerClockAlerts(records = {}, now = Date.now()) {
  const out = [];
  for (const [k, v] of Object.entries(records || {})) {
    const omo = k.trim().toUpperCase();
    if (!/^[A-Z]{2}\d{5,6}$/.test(omo)) continue;
    // 👀 The worker opened the job link (11 Dec): one alert per job per New York day (the owner's own opens aren't stamped).
    const openAt = Date.parse(v?.WorkerOpenAt || "");
    if (Number.isFinite(openAt) && now - openAt <= 3 * 3600000 && openAt - now <= 600000) {
      const p = nyParts(openAt);
      const t = new Date(openAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
      out.push({ key: `wo:${h(`${omo}|${p.year}-${p.month}-${p.day}`)}`, kind: "message", title: `👀 Worker opened the job link · ${omo}`, body: `At ${t} on his phone.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `wo-${omo}` });
    }
    if (!v?.WorkerClockAt) continue;
    // 🚶 Left while clocked in (plan 6 Dec item 6): one alert per WorkerAwayAt (the server writes it once per job a day);
    // none if he clocked out after it.
    const awayAt = Date.parse(v.WorkerAwayAt || "");
    const outAfter = v.WorkerClockKind === "out" && Date.parse(v.WorkerClockAt) >= awayAt;
    if (Number.isFinite(awayAt) && now - awayAt <= 3 * 3600000 && awayAt - now <= 600000 && !outAfter && Number(v.WorkerAwayFar) > 0) {
      const far = Math.round(Number(v.WorkerAwayFar));
      const t = new Date(awayAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
      out.push({ key: `wa:${h(`${omo}|${v.WorkerAwayAt}`)}`, kind: "message", title: `🚶 Worker left the building · ${omo}`, body: `At ${t} his phone was ${far < 1000 ? `${far} m` : `${(far / 1609.34).toFixed(1)} miles`} from the building and he is still clocked in. Open the job to see the 👷 dot.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `wa-${omo}` });
    }
    const at = Date.parse(v.WorkerClockAt);
    // 🌙 Forgot to clock out (owner, 11 Dec: "add it"): still clocked in at 6 PM New York time (same day), or 10+ hours
    // after his clock in. One alert per clock in.
    if (v.WorkerClockKind === "in" && Number.isFinite(at) && at <= now && forgotClockOut(at, now)) {
      const time = new Date(at).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
      out.push({ key: `fo:${h(`${omo}|${v.WorkerClockAt}`)}`, kind: "message", title: `🌙 Worker is still clocked in · ${omo}`, body: `He clocked in at ${time} and never clocked out. Call him, or his hours will keep counting.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `fo-${omo}` });
    }
    if (!Number.isFinite(at) || now - at > 3 * 3600000 || at - now > 600000) continue;
    // 📷 No before photo yet (plan 9 Dec item 12): clocked in 20+ minutes (still in) and no photo came in since
    // (WorkerNewAt is stamped by every Before / After upload). One alert per clock in; the alert job runs every 30 min.
    const newAt = Date.parse(v.WorkerNewAt || "");
    if (v.WorkerClockKind === "in" && now - at >= 20 * 60000 && !(Number.isFinite(newAt) && newAt >= at)) {
      const mins = Math.round((now - at) / 60000);
      out.push({ key: `nb:${h(`${omo}|${v.WorkerClockAt}`)}`, kind: "message", title: `📷 No before photo yet · ${omo}`, body: `Your worker clocked in ${mins} min ago and no before photo came in. Ask him to take it before he starts.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `nb-${omo}` });
    }
    const kind = v.WorkerClockKind;
    const far = Number(v.WorkerClockFar) || 0;
    const time = new Date(at).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    const away = far ? ` · ⚠️ ${far < 1000 ? `${far} m` : `${(far / 1609.34).toFixed(1)} miles`} from the building` : "";
    // 🚪 13 Dec (plan item 22): he tapped Clock out anyway with HPD's places still missing their after photo.
    const left = kind === "out" ? String(v.WorkerClockLeft || "").trim().slice(0, 200) : "";
    const title = left ? `🚪 Left without an after photo · ${omo}` : kind === "in" ? `🟢 Worker clocked in · ${omo}` : kind === "out" ? `🔴 Worker clocked out · ${omo}` : kind === "done" ? `✅ Worker finished · ${omo}` : kind === "onway" ? `🚗 Worker on the way · ${omo}` : "";
    if (!title) continue;
    const body = left ? `At ${time} he clocked out with no after photo for: ${left}${away}. Call him before he drives away.` : kind === "done" ? `At ${time}. Open the job: the finished report, photos and hours are on the card.` : kind === "onway" ? `At ${time}. The tenant was told (when the text service could reach them).` : `At ${time}${away}.`;
    out.push({ key: `wc:${h(`${omo}|${v.WorkerClockAt}|${kind}`)}`, kind: "message", title, body, url: `/map/?view=all&map=1&omo=${omo}`, tag: `wc-${omo}` });
  }
  return out;
}

// 🔔 A new job for the worker (plan 13 Dec item 4): when the boss sends him a job (WorkerSentAt on the job's shared
// entry), the worker's own phone rings (only phones that turned alerts on from his My jobs icon: role "worker").
// OMO number only: the tenant stays in the boss's message. Only the last 3 hours, so an old one never rings late.
export function workerJobAlerts(records = {}, now = Date.now()) {
  const out = [];
  for (const [k, v] of Object.entries(records || {})) {
    const omo = k.trim().toUpperCase();
    if (!/^[A-Z]{2}\d{5,6}$/.test(omo)) continue;
    const at = Date.parse(v?.WorkerSentAt || "");
    if (!Number.isFinite(at) || now - at > 3 * 3600000 || at - now > 600000) continue;
    out.push({ key: `wj:${h(`${omo}|${v.WorkerSentAt}`)}`, kind: "worker", for: "worker", title: `🔔 New job · ${omo} (Trabajo nuevo)`, body: "Your boss sent you a new job. Tap here, then open the link in your boss's message.", url: `/worker/?new=${omo}`, tag: `wj-${omo}` });
  }
  return out;
}
// Who gets an alert: the worker's phone only his new jobs; every other phone everything else.
export const alertFor = (alert, sub) => (sub.role === "worker" ? alert.for === "worker" : alert.for !== "worker");

// What is new since last time: [{ key, title, body, url, tag }].
export async function findAlerts({ conversations, bids, sent, requests, now = Date.now(), loadLib, records = {}, pip = null, payments = null, addresses = {}, descriptions = {}, market = null, awards = null, closed = null }) {
  const out = [];
  // The work in plain words, from the job file (for the award alert).
  const jobWords = await (async () => {
    if (!loadLib) return () => "";
    try {
      const { jobSummary, lineText } = await loadLib("job-summary");
      return (omo) => { const d = String(descriptions[omo] || ""); if (!d) return ""; const s = jobSummary(d); return (s.lines.length ? s.lines.map(lineText).join(", ") : d.replace(/\s+/g, " ").split(/(?<=\.)\s/)[0]).slice(0, 120); };
    } catch { return () => ""; }
  })();
  const kinds = loadLib ? await loadLib("alert-kinds") : null;
  // What they want in plain words (22 Oct): the alert text on a locked phone, instead of the email subject.
  const summary = loadLib ? await loadLib("alert-summary") : null;
  // HPD wrote or replied (last 2 days): a notice, a documents request, a rejection or a message.
  for (const t of conversations?.threads || []) {
    for (const m of t.messages || []) {
      if (!m.hpd || m.mine || now - Date.parse(m.at) > 2 * 86400000) continue;
      const omo = (t.omos || [])[0] || "";
      const who = name(m.from);
      const replied = (t.messages || []).some((x) => x.mine && x.at < m.at);
      const subject = String(t.subject || m.subject || "");
      const kind = kinds ? kinds.emailKind(subject, t.kind || "", m.from || "") : "message";
      const title = kinds ? kinds.emailTitle(kind, who, omo, replied, subject) : `📩 ${who || "HPD"} ${replied ? "replied" : "wrote"}${omo ? ` · ${omo}` : ""}`;
      // A new award (owner, 23 Oct: "the AI should let me know the location and work description"): where and what.
      if (kind === "award" && omo) {
        const address = String(addresses[omo] || "").replace(/,\s*\d{5}$/, "");
        const work = jobWords(omo);
        if (address || work) {
          out.push({ key: `e:${h(`${t.id}|${m.at}`)}`, kind, title: `💰 You won ${omo}${address ? ` · ${address}` : ""}`, body: (work || "Open the job to see the work.").slice(0, 160), url: `/map/?view=all&map=1&omo=${omo}`, tag: `a-${omo}` });
          continue;
        }
      }
      out.push({ key: `e:${h(`${t.id}|${m.at}`)}`, kind, title, body: (summary ? summary.summarizeHpd({ kind, subject, text: m.text || "", omo }) : String(m.subject || t.subject || "")).slice(0, 160), url: kind === "rejection" ? `/map/?view=all&map=1&money=1&omo=${omo}` : kind === "award" ? `/map/?view=all&map=1&omo=${omo}` : `/map/?view=all&map=1&board=1&omo=${omo}`, tag: `t-${h(t.id)}` });
    }
  }
  // 📸 After photos in: send it (plan item 60, 30 Nov): the worker's After photos came in (WorkerAfterAt, one per visit) and
  // the paperwork isn't sent: one alert that opens the paperwork preview (nothing is sent until you tap send). OMO only.
  if (loadLib) {
    try {
      const { afterPhotosIn } = await loadLib("worker-new");
      const { paperworkNextHref } = await loadLib("field-next-action");
      // 📸 28 Dec (auto upgrade): the after photo you asked your worker for (📩) came in: one alert per ask, and no second
      // "After photos in" for the same photos. Same rules: not for sent / closed jobs, last 2 days.
      // 📅 29 Dec (auto upgrade): the after photo of the last place of a 📅 return visit came in: one alert per return visit,
      // instead of the two below for the same photos. A visit sent again since then waits for its own photos.
      const visitIn = (v) => (v?.WorkerReturnInAt && v.WorkerReturnFor && v.WorkerReturnFor === v.ReturnVisitAt ? Date.parse(v.WorkerReturnInAt) : 0);
      const backIn = Object.fromEntries(Object.entries(records || {}).filter(([, v]) => visitIn(v)).map(([k, v]) => [k, { ...v, WorkerAfterAt: v.WorkerReturnInAt }]));
      for (const a of afterPhotosIn({ overrides: backIn, sent, closed, now })) {
        out.push({ key: `rv:${h(`${a.omo}|${records[a.omo].WorkerReturnFor}`)}`, kind: "message", title: `📅 Return visit done · ${a.omo}`, body: "Every after photo is in. Tap to send the paperwork to HPD (you see the preview first).", url: paperworkNextHref(a.omo, a.outcome), tag: `wa-${a.omo}` });
      }
      const askedIn = Object.fromEntries(Object.entries(records || {}).filter(([, v]) => v?.WorkerAskedInAt).map(([k, v]) => [k, { ...v, WorkerAfterAt: v.WorkerAskedInAt }]));
      for (const a of afterPhotosIn({ overrides: askedIn, sent, closed, now })) {
        if (Math.abs(visitIn(records[a.omo]) - Date.parse(a.at)) < 60000) continue;
        out.push({ key: `ai:${h(`${a.omo}|${records[a.omo].WorkerAskedAt}`)}`, kind: "message", title: `📸 The after photo you asked for is in · ${a.omo}`, body: "Tap to send the paperwork to HPD (you see the preview first).", url: paperworkNextHref(a.omo, a.outcome), tag: `wa-${a.omo}` });
      }
      for (const a of afterPhotosIn({ overrides: records, sent, closed, now })) {
        if (Date.parse(a.at) <= Date.parse(records[a.omo].WorkerAskedInAt || "") || Date.parse(a.at) <= visitIn(records[a.omo])) continue;
        out.push({ key: `wa:${h(`${a.omo}|${a.at}`)}`, kind: "message", title: `📸 After photos in for ${a.omo}`, body: "Tap to send the paperwork to HPD (you see the preview first).", url: paperworkNextHref(a.omo, a.outcome), tag: `wa-${a.omo}` });
      }
    } catch { /* no After-photo alert this time */ }
  }
  // Payment rejections (HPD's notices, last 7 days).
  for (const [omo, j] of Object.entries(requests?.jobs || {})) {
    const at = j?.rejectedAt;
    if (!at || now - Date.parse(at) > 7 * 86400000) continue;
    out.push({ key: `r:${h(`${omo}|${at}`)}`, kind: "rejection", title: `💵 Payment rejected · ${omo}`, body: String(j.rejectedReason || "Fix it and send it back.").slice(0, 120), url: `/map/?view=all&map=1&money=1&omo=${omo}`, tag: `r-${omo}` });
  }
  // New invitations to bid (still open).
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  for (const b of bids || []) {
    if (!b.omo || !b.bidDue || b.bidDue < today) continue;
    out.push({ key: `b:${h(`${b.omo}|${b.bidDue}`)}`, kind: "bid", title: `🧾 New invitation to bid · ${b.omo}`, body: `${b.address || ""} · due ${b.bidDue.slice(5).replace("-", "/")} ${b.bidDueTime || ""}`.trim(), url: `/map/?bids=1&omo=${b.omo}`, tag: `b-${b.omo}` });
  }
  // A 24-hour notice under 6 hours with nothing sent (the board's own rule).
  if (loadLib && conversations?.threads) {
    try {
      const { buildBoard, urgentRows, hoursLeft } = await loadLib("notice-board");
      const threads = conversations.threads.map((t) => ({ ...t, omos: t.omos || [], people: t.people || [], subject: t.subject || "", messages: (t.messages || []).map((m) => ({ ...m, text: m.text || "", files: m.files || [] })) }));
      const rows = buildBoard({ threads, sent: sent || {}, marks: {}, now });
      const handled = (r) => { const h = records[`HANDLED-${r.omo}`]; return !!h?.at && Date.parse(h.at) > Date.parse(r.noticeAt); };
      for (const r of urgentRows(rows, now).filter((x) => !handled(x))) {
        const left = Math.round(hoursLeft(r, now));
        out.push({ key: `u:${h(r.key)}`, kind: "urgent", title: `⏰ ${r.omo}: ${left <= 0 ? "notice overdue" : `${left} h left on the notice`}`, body: "Nothing sent yet: answer it now.", url: `/map/?view=all&map=1&board=1&omo=${r.omo}`, tag: `u-${r.omo}` });
        // No repeats (owner, 22 Oct: "the urgent alert I want to hear once, then it says on screen; ER01987 keeps
        // repeating"): one alert per notice; after that it stays on the board, in 🔔 and in the morning briefing.
      }
      // ⚠️ HPD found a problem with paperwork you sent (app idea list: "a phone alert the minute HPD writes 'blank' or
      // 'errors' about paperwork you sent"): once per HPD email, with their first words. Still open on the board only
      // (not fixed / marked handled since).
      for (const r of rows.filter((x) => x.problem && x.next && !handled(x) && now - Date.parse(x.problem.at) < 3 * 86400000)) {
        const words = String(r.problem.text || "").replace(/\[cid:[^\]]*\]/gi, " ").replace(/\s+/g, " ").replace(/^(good (day|morning|afternoon)|hello|hi|dear)\b[^,.!:]{0,30}[,.!:]?\s*/i, "").trim();
        out.push({ key: `p:${h(`${r.omo}|${r.problem.at}`)}`, kind: "notice", title: `⚠️ HPD found a problem · ${r.omo}`, body: `${(r.who || "HPD").split(/[\s,]+/)[0]}: "${words.slice(0, 110)}${words.length > 110 ? "…" : ""}" Fix it with the same dates and send it again.`, url: `/map/?view=all&map=1&board=1&omo=${r.omo}`, tag: `p-${r.omo}` });
      }
      // 💤 No word to vendor tracking in 2+ working days (owner, 9 Nov: "100% every time ... reply back to Lewis, let
      // her know what's going on"): one alert a day for all of them together, not one per notice.
      try {
        const { silentDays } = await loadLib("notice-fix");
        const quiet = rows.filter((r) => r.next && !handled(r) && silentDays(r, now) >= 2).sort((a, b) => silentDays(b, now) - silentDays(a, now));
        const day = new Date(now).toISOString().slice(0, 10);
        if (quiet.length) out.push({ key: `s:${h(day)}`, kind: "notice", title: `💤 ${quiet.length} notice${quiet.length === 1 ? "" : "s"}: no word to ${(quiet[0].who || "vendor tracking").split(/\s+/).pop()} in 2+ working days`, body: `${quiet.slice(0, 4).map((r) => `${r.omo} (${silentDays(r, now)} d)`).join(", ")}${quiet.length > 4 ? "…" : ""}. Tap 📋 One status email to update them all.`, url: "/map/?view=all&map=1&board=1", tag: "silent-notices" });
        // 📋 Friday afternoon (owner's list, 9 Nov: a Friday reminder for the status email): once, from 1 PM, while
        // notices are open: one email tells Lewis where every job stands before the weekend.
        const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
        const open = rows.filter((r) => r.next && !handled(r));
        if (p.weekday === "Fri" && Number(p.hour) >= 13 && open.length) out.push({ key: `f:${h(day)}`, kind: "notice", title: `📋 Friday: one status email to ${(open[0].who || "vendor tracking").split(/\s+/).pop()} (${open.length} open job${open.length === 1 ? "" : "s"})`, body: "Tell them where every job stands before the weekend: tap 📋 One status email on the notices board, then Send.", url: "/map/?view=all&map=1&board=1", tag: "friday-status" });
      } catch (e) { console.log(`silence check skipped: ${e.message}`); }
    } catch (e) { console.log(`notice check skipped: ${e.message}`); }
  }
  // ⏳ A bid you priced but didn't fax, due within 45 minutes (bids plan: "30-minute deadline alert"): once per bid.
  {
    const p = nyParts(now);
    const today = `${p.year}-${p.month}-${p.day}`;
    const nowMin = Number(p.hour) * 60 + Number(p.minute);
    for (const [k, r] of Object.entries(records || {})) {
      if (!k.startsWith("BID-") || !r || r.status !== "saved" || r.bidDue !== today || !r.bidDueTime) continue;
      const left = minutesOf(r.bidDueTime) - nowMin;
      if (left <= 0 || left > 45) continue;
      out.push({ key: `d:${h(`${r.omo}|${r.bidDue}`)}`, kind: "urgent", title: `⏳ ${r.omo} bid not sent: ${left} min left`, body: `Priced at $${Number(r.price || 0).toLocaleString("en-US")} but not faxed yet (due ${r.bidDueTime}). Tap to send it now.`, url: `/map/?bids=1&omo=${r.omo}`, tag: `d-${r.omo}` });
    }
  }
  // ⏰ Jobs due soon (plan, 21 Nov): once each weekday from 7 AM, the awarded jobs late or due in the next 2 days.
  const due = await dueSoonAlert({ awards, sent, closed, now, loadLib });
  if (due) out.push(due);
  // 🔔 3 PM check (plan item 28, 22 Nov): weekdays from 3 PM, jobs due today (HPD finish date) still not done.
  const dueToday = await dueTodayAlert({ awards, sent, closed, now, loadLib });
  if (dueToday) out.push(dueToday);
  // ☀️ Morning briefing (owner, 21 Oct "next upgrade"): once each weekday from 8 AM New York, the day in one alert.
  const brief = await morningBriefing({ conversations, bids, sent, requests, now, loadLib, records, awards, closed });
  if (brief) out.push(brief);
  // 🌆 Evening wrap-up (owner, 21 Oct "next upgrade"): once each weekday from 6 PM, what got done and what's left.
  const wrap = await eveningWrapup({ conversations, bids, sent, records, now, loadLib, awards, closed });
  if (wrap) out.push(wrap);
  // 📞 Call the tenant (owner, 22 Oct: "if they follow up, remind me to give them a call"): texted from the job card and
  // no visit / appointment by the next morning, or they replied. Once per text, working hours only.
  if (loadLib && workingHours(now)) {
    try {
      const { tenantStep } = await loadLib("tenant-text");
      for (const [omo, rec] of Object.entries(records || {})) {
        if (!/^[A-Z]{2}\d{5}$/.test(omo) || !rec?.TenantTextedAt) continue;
        const step = tenantStep(rec, now);
        if (step.state !== "call") continue;
        const address = String(addresses?.[omo] || rec.BuildingAddress || "").replace(/,\s*\d{5}$/, "");
        out.push({ key: `c:${h(`${omo}|${step.textedAt}|${step.repliedAt}`)}`, kind: "message", title: `📞 Call the tenant${address ? ` at ${address}` : ""}`, body: `${omo}: ${step.why}`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `c-${omo}` });
      }
    } catch (e) { console.log(`tenant call reminders skipped: ${e.message}`); }
  }
  // 📅 An appointment within the next hour (23 Oct): one alert, even with the app closed.
  if (loadLib) {
    try {
      const { activeAppointment, appointmentTiming, appointmentLabel } = await loadLib("appointments");
      for (const [omo, rec] of Object.entries(records || {})) {
        if (!/^[A-Z]{2}\d{5}$/.test(omo)) continue;
        const a = activeAppointment(rec || {});
        if (!a) continue;
        const { startsIn } = appointmentTiming(a, new Date(now));
        if (startsIn < 0 || startsIn > 70) continue;
        const address = String(addresses?.[omo] || rec.BuildingAddress || "").replace(/,\s*\d{5}$/, "");
        out.push({ key: `ap:${h(`${omo}|${a.date}|${a.start}`)}`, kind: "message", title: `📅 Appointment in ${startsIn <= 5 ? "a few minutes" : `${startsIn} min`}${address ? ` · ${address}` : ""}`, body: `${omo} · ${appointmentLabel(a)}${a.contact && a.contact !== "Tenant" ? ` · ${a.contact}` : ""}`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `ap-${omo}` });
      }
    } catch (e) { console.log(`appointment alerts skipped: ${e.message}`); }
  }
  // 🔒 2nd try due (owner, 31 Oct "do 2"): a no-access job whose 2nd try is allowed (72 hours after the 1st), once, from
  // 10 AM on a weekday (a 2nd try due on the weekend rings Monday 10 AM). The job is on Today's route from that day too.
  if (loadLib && workingHours(now) && Number(nyParts(now).hour) >= 10) {
    try {
      const { secondTryState } = await loadLib("field-next-action");
      for (const [omo, rec] of Object.entries(records || {})) {
        if (!/^[A-Z]{2}\d{5}$/.test(omo)) continue;
        const t2 = secondTryState(rec || {}, new Date(now));
        if (!t2?.due) continue;
        const address = String(addresses?.[omo] || rec.BuildingAddress || "").replace(/,\s*\d{5}$/, "");
        out.push({ key: `t2:${h(`${omo}|${t2.firstDay}`)}`, kind: "message", title: `🔒 2nd try due${address ? ` · ${address}` : ""}`, body: `${omo}: no access ${t2.firstLabel}. Knock again; the affidavit needs both tries. It's on Today's route.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `t2-${omo}` });
      }
    } catch (e) { console.log(`2nd try alerts skipped: ${e.message}`); }
  }
  // 💵 Paid (owner, 23 Oct "build the paid alert"): a payment from HPD in PIP, and each job PIP now shows as paid. Only
  // the last 7 days, so turning this on doesn't ring for old payments.
  const recentDay = (d) => d && now - Date.parse(`${d}T12:00:00Z`) <= 7 * 86400000;
  for (const p of payments?.recent || []) {
    if (!/paid/i.test(p.status || "") || !recentDay(p.date) || !(p.amount > 0)) continue;
    out.push({ key: `pay:${h(`${p.id}|${p.amount}`)}`, kind: "award", title: `💵 HPD paid you ${money(p.amount)}`, body: `${/eft/i.test(p.id || "") ? "Direct deposit" : "Check"} dated ${p.date.slice(5).replace("-", "/")} (PIP).`, url: "/map/?view=all&map=1&money=1", tag: `pay-${h(p.id || p.date)}` });
  }
  for (const [omo, j] of Object.entries(pip?.jobs || {})) {
    if (!(j?.paid > 0) || !/paid/i.test(j.status || "") || /not paid/i.test(j.status || "") || !recentDay(j.lastDate)) continue;
    const address = String(addresses[omo] || "").replace(/,\s*\d{5}$/, "");
    out.push({ key: `pj:${h(`${omo}|${j.paid}`)}`, kind: "award", title: `💵 Paid · ${omo}`, body: `${money(j.paid)}${address ? ` · ${address}` : ""}${j.outstanding > 0 ? ` · ${money(j.outstanding)} still owed` : ""}`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `pj-${omo}` });
  }
  // 🔔 Your worker clocked in / out or tapped Job done (30 Nov idea 2), from the job's shared entry (kind, time, meters
  // from the building only when far). Only the last 3 hours, so an old one never rings late.
  for (const a of workerClockAlerts(records, now)) out.push(a);
  for (const a of workerJobAlerts(records, now)) out.push(a);
  // 💵 Friday money report (owner, 22 Oct "next upgrade"): once each Friday from 2 PM, what HPD owes and what holds it up.
  const cash = await moneyReport({ pip, payments, requests, sent, now, loadLib });
  if (cash) out.push(cash);
  const lost = lostReview({ market, records, now });
  if (lost) out.push(lost);
  return out;
}

// 📉 Monday lost-bids review (bids plan item 5): once each Monday from 9 AM, the bids you faxed that HPD awarded to
// someone else in the last 7 days (NYC Open Data award = the winning price), yours next to it, and how far under you
// the winners were. Only bids sent from the app (their price is on the status server).
export function lostReview({ market, records, now = Date.now(), force = false }) {
  const p = nyParts(now);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(now));
  if (!force && (weekday !== "Mon" || Number(p.hour) < 9 || Number(p.hour) >= 20)) return null;
  const today = `${p.year}-${p.month}-${p.day}`;
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
  const usd = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const rows = [];
  for (const j of market?.jobs || []) {
    if (j.won || !(j.amount > 0) || !j.awardDate || j.awardDate < since || j.awardDate > today) continue;
    const r = records?.[`BID-${j.omo}`];
    const mine = Number(r?.sentPrice || r?.price || 0);
    if (!r || !r.sentAt || !(mine > 0)) continue;
    rows.push({ omo: j.omo, mine, won: Number(j.amount), under: (mine - Number(j.amount)) / mine });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => b.under - a.under);
  const avg = rows.reduce((a, r) => a + r.under, 0) / rows.length;
  const tip = avg > 0.15 ? `Winners were ${Math.round(avg * 100)}% under you on average: price these kinds lower.` : avg > 0 ? `Close: winners were ${Math.round(avg * 100)}% under you on average.` : "Some went higher than you: those weren't lost on price (late fax or not received?).";
  return {
    key: `l:${today}`, kind: "message",
    title: `📉 Last week: ${rows.length} bid${rows.length === 1 ? "" : "s"} lost`,
    body: `${rows.slice(0, 3).map((r) => `${r.omo}: you ${usd(r.mine)}, won at ${usd(r.won)}`).join(" · ")}${rows.length > 3 ? ` (+${rows.length - 3} more)` : ""}. ${tip}`,
    url: "/map/?bids=1", tag: "lost-review",
  };
}

// The day's results from the bid records on the status server (BID-<OMO> / NOBID-<OMO>), the emails and tomorrow's bids.
export async function eveningWrapup({ conversations, bids, sent, records = {}, now = Date.now(), loadLib, force = false, awards = null, closed = null }) {
  const p = nyParts(now);
  const hour = Number(p.hour);
  if (!force && (!workingHours(now - 2 * 3600000) || hour < 18 || hour >= 22)) return null; // weekdays 6-10 PM
  const today = `${p.year}-${p.month}-${p.day}`;
  const dayOf = (iso) => { if (!iso) return ""; const q = nyParts(Date.parse(iso)); return `${q.year}-${q.month}-${q.day}`; };
  const lines = [];
  const faxed = Object.entries(records).filter(([k, v]) => k.startsWith("BID-") && v && dayOf(v.sentAt) === today);
  if (faxed.length) {
    const ok = faxed.filter(([, v]) => v.status === "confirmed").length;
    const bad = faxed.filter(([, v]) => v.status === "failed").length;
    const wait = faxed.length - ok - bad;
    lines.push(`📠 ${faxed.length} bid${faxed.length === 1 ? "" : "s"} faxed (${[ok ? `${ok} confirmed` : "", wait ? `${wait} waiting` : "", bad ? `${bad} failed` : ""].filter(Boolean).join(", ")})`);
  }
  const noBids = Object.entries(records).filter(([k, v]) => k.startsWith("NOBID-") && v && !v.undone && dayOf(v.faxedAt || v.at) === today);
  if (noBids.length) lines.push(`🚫 ${noBids.length} NO BID${noBids.length === 1 ? "" : "s"}`);
  // Notices / requests you answered today (your email in their thread).
  const answered = new Set();
  for (const t of conversations?.threads || []) {
    const isVendor = /poor performance|missing documents|\b(24|72)[ -]?h(ou)?r/i.test(t.subject || "") || ["past due", "AEP", "correction"].includes(t.kind);
    if (isVendor && (t.messages || []).some((m) => m.mine && dayOf(m.at) === today)) for (const o of t.omos || []) answered.add(o);
  }
  if (answered.size) lines.push(`✉ ${answered.size} notice${answered.size === 1 ? "" : "s"} / request${answered.size === 1 ? "" : "s"} answered`);
  if (loadLib && conversations?.threads) {
    try {
      const { buildBoard, hoursLeft } = await loadLib("notice-board");
      const threads = conversations.threads.map((t) => ({ ...t, omos: t.omos || [], people: t.people || [], subject: t.subject || "", messages: (t.messages || []).map((m) => ({ ...m, text: m.text || "", files: m.files || [] })) }));
      const late = buildBoard({ threads, sent: sent || {}, marks: {}, now }).filter((r) => r.next && r.kind === "ppn" && !r.steps.sent.done && hoursLeft(r, now) < 24);
      if (late.length) lines.push(`⏰ still open: ${late.slice(0, 3).map((r) => r.omo).join(", ")}${late.length > 3 ? ` +${late.length - 3}` : ""}`);
    } catch (e) { console.log(`wrap-up notices skipped: ${e.message}`); }
  }
  const tomorrow = (() => { const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + 1)); return d.toISOString().slice(0, 10); })();
  const dueTomorrow = (bids || []).filter((b) => b.bidDue === tomorrow).sort((a, b) => minutesOf(a.bidDueTime) - minutesOf(b.bidDueTime));
  const sentFor = new Set(Object.entries(records).filter(([k, v]) => k.startsWith("BID-") && v?.sentAt && v.bidDue === tomorrow).map(([k]) => k.slice(4)));
  const toBid = dueTomorrow.filter((b) => !sentFor.has(b.omo));
  if (toBid.length) lines.push(`🧾 tomorrow: ${toBid.length} bid${toBid.length === 1 ? "" : "s"} to send (first ${toBid[0].bidDueTime})`);
  // 🏁 Jobs due tomorrow (plan item 31, 23 Nov): open awarded jobs whose HPD finish date is tomorrow, so the morning is
  // planned for them. OMO numbers only (the alert is not private).
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown } = await loadLib("award-countdown");
      const jobs = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }).filter((c) => c.days === 1);
      if (jobs.length) lines.push(`🏁 finish tomorrow: ${jobs.slice(0, 4).map((c) => c.omo).join(", ")}${jobs.length > 4 ? ` +${jobs.length - 4}` : ""}`);
    } catch (e) { console.log(`wrap-up jobs due tomorrow skipped: ${e.message}`); }
  }
  // 📷 Evening After-photo reminder (plan item 47, 27 Nov): open awarded jobs due in the next 2 days (or late) that have
  // Before photos saved on the job but no After yet, so the affidavit isn't held up. OMO numbers only.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown, maturityNeedsAfter } = await loadLib("award-countdown");
      const soon = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }).filter((c) => c.days <= 2);
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const need = maturityNeedsAfter(soon, { overrides });
      if (need.length) lines.push(`📷 After photos still missing: ${need.slice(0, 4).join(", ")}${need.length > 4 ? ` +${need.length - 4}` : ""}`);
    } catch (e) { console.log(`wrap-up After photos skipped: ${e.message}`); }
  }
  // ⏳ Stuck jobs (plan item 52, 28 Nov): open awarded jobs whose first Before photo is 3+ days old with no After yet,
  // longest stuck first, so the worker gets a call before the next day. OMO numbers and days only.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown, maturityStuck } = await loadLib("award-countdown");
      const open = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today });
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const stuck = Object.entries(maturityStuck(open, { overrides, now })).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (stuck.length) lines.push(`⏳ stuck, call the worker: ${stuck.slice(0, 4).map(([omo, d]) => `${omo} (${d}d)`).join(", ")}${stuck.length > 4 ? ` +${stuck.length - 4}` : ""}`);
    } catch (e) { console.log(`wrap-up stuck jobs skipped: ${e.message}`); }
  }
  // 🏁 Work done, not sent (plan item 50, 27 Nov): jobs whose work is done (or After photos saved) 2+ days ago and whose
  // paperwork still isn't sent to HPD, oldest first. OMO numbers only.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { doneNotSent } = await loadLib("monday-sweep");
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const late = doneNotSent({ awards, overrides, sent: sent || {}, closed: closed || {}, today, now });
      if (late.length) lines.push(`🏁 work done, not sent to HPD: ${late.slice(0, 4).map((c) => `${c.omo} (${c.days}d)`).join(", ")}${late.length > 4 ? ` +${late.length - 4}` : ""}`);
    } catch (e) { console.log(`wrap-up done-not-sent skipped: ${e.message}`); }
  }
  // 🌆 Places still missing a photo (plan item 23, 13 Dec): today's jobs where the worker tapped Clock out anyway with one
  // of HPD's places still missing its after photo (WorkerClockLeft on the job's record). OMO numbers and HPD's place
  // words only ("Bathroom", "#3 Hopper door"), never the tenant.
  const placesLeft = Object.entries(records || {})
    .filter(([k, v]) => /^[A-Z]{2}\d{4,6}$/i.test(k.trim()) && v && v.WorkerClockKind === "out" && String(v.WorkerClockLeft || "").trim() && dayOf(v.WorkerClockAt) === today)
    .sort((a, b) => String(a[1].WorkerClockAt).localeCompare(String(b[1].WorkerClockAt)));
  if (placesLeft.length) lines.push(`📍 places with no after photo: ${placesLeft.slice(0, 3).map(([k, v]) => `${k.trim().toUpperCase()} (${String(v.WorkerClockLeft).trim().slice(0, 80)})`).join(", ")}${placesLeft.length > 3 ? ` +${placesLeft.length - 3}` : ""}`);
  return {
    key: `w:${today}`, kind: "message",
    title: "🌆 Today's wrap-up",
    body: lines.length ? lines.join(" · ") : "A quiet day: nothing sent, nothing waiting. See you tomorrow.",
    url: "/map/?view=all&map=1&today=1", tag: "wrapup",
  };
}

// From PIP (pip_paid.json: owed per job; pip_payments.json: payments by date) and the rejections. PIP comes in when
// the owner downloads the summaries, so the report says how old the numbers are and asks for new ones after a week.
export async function moneyReport({ pip, payments, requests, sent, now = Date.now(), loadLib, force = false }) {
  const p = nyParts(now);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(now));
  const hour = Number(p.hour);
  if (!force && (weekday !== "Fri" || hour < 14 || hour >= 20)) return null; // Fridays 2-8 PM
  if (!pip?.jobs) return null;
  const today = `${p.year}-${p.month}-${p.day}`;
  const usd = (n) => "$" + `${Math.round(n).toLocaleString("en-US")}`;
  const lines = [];
  const owed = Object.entries(pip.jobs).filter(([, j]) => !j.closed && j.outstanding > 0);
  const owedSum = owed.reduce((a, [, j]) => a + j.outstanding, 0);
  if (owed.length) lines.push(`💰 HPD owes ${usd(owedSum)} on ${owed.length} job${owed.length === 1 ? "" : "s"}`);
  // Paid in the last 7 days (as far as PIP's numbers go).
  const weekAgo = new Date(now - 7 * 86400000).toISOString().slice(0, 10);
  const paid = (payments?.recent || []).filter((x) => x.date > weekAgo && x.date <= today && /paid|disbursed/i.test(x.status || ""));
  if (paid.length) lines.push(`✅ paid this week: ${usd(paid.reduce((a, x) => a + (Number(x.amount) || 0), 0))} (${paid.length} payment${paid.length === 1 ? "" : "s"})`);
  // Rejections until HPD pays: the same numbers as the app (💰 To get paid).
  if (loadLib) {
    try {
      const { paperworkRejections } = await loadLib("job-followup");
      const { trackPayments } = await loadLib("payment-track");
      const t = trackPayments({ rejections: paperworkRejections(requests?.jobs || {}, [], pip.jobs), corrections: [], sent: sent || {}, now }).summary;
      if (t.heldCount) lines.push(`💵 ${t.toFix} rejection${t.toFix === 1 ? "" : "s"} to fix · ${usd(t.held)} held up`);
    } catch (e) { console.log(`money report rejections skipped: ${e.message}`); }
  }
  // The oldest money: owed the longest.
  const oldest = owed.filter(([, j]) => j.lastDate).sort((a, b) => a[1].lastDate.localeCompare(b[1].lastDate))[0];
  if (oldest && now - Date.parse(oldest[1].lastDate) > 60 * 86400000) lines.push(`⌛ oldest: ${oldest[0]} ${usd(oldest[1].outstanding)} since ${oldest[1].lastDate.slice(5).replace("-", "/")}`);
  const asOf = String(payments?.generatedAt || pip.generatedAt || "").slice(0, 10);
  const stale = asOf && now - Date.parse(asOf) > 7 * 86400000;
  if (stale) lines.push(`📥 PIP numbers from ${asOf.slice(5).replace("-", "/")}: download the new summaries`);
  return {
    key: `f:${today}`, kind: "message",
    title: `💵 Friday money${owed.length ? `: ${usd(owedSum)} owed` : ""}`,
    body: lines.join(" · ") || "Nothing owed in PIP.",
    url: "/map/?view=all&map=1&money=all", tag: "money",
  };
}

const nyParts = (now) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
const minutesOf = (t) => { const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(t || ""); return m ? ((Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2]) : 24 * 60; };
// ⏰ 7 AM alert for jobs due soon (plan, 21 Nov 2026): weekdays from 7 AM New York, one alert listing the open awarded
// jobs (lib/award-countdown) that are late or due within 2 days, late first. Nothing due -> no alert. OMO numbers only.
export async function dueSoonAlert({ awards, sent, closed, now = Date.now(), loadLib, force = false }) {
  if (!loadLib || !Array.isArray(awards) || !awards.length) return null;
  const p = nyParts(now);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(now));
  if (!force && (["Sat", "Sun"].includes(weekday) || Number(p.hour) < 7 || Number(p.hour) >= 20)) return null;
  const today = `${p.year}-${p.month}-${p.day}`;
  const { awardCountdown, daysLeftText } = await loadLib("award-countdown");
  const list = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }).filter((c) => c.days <= 2);
  if (!list.length) return null;
  const late = list.filter((c) => c.days < 0).length;
  const soon = list.length - late;
  const head = [late ? `${late} late` : "", soon ? `${soon} due in 2 days` : ""].filter(Boolean).join(", ");
  return {
    key: `ds:${today}`, kind: late ? "urgent" : "message",
    title: `⏰ Finish dates: ${head}`,
    body: list.slice(0, 6).map((c) => `${c.omo} ${daysLeftText(c.days)}`).join(" · ") + (list.length > 6 ? ` · +${list.length - 6} more` : ""),
    url: "/", tag: "due-soon",
  };
}

// 🔔 3 PM check for jobs due today (plan item 28, 22 Nov 2026): weekdays from 3 PM New York (until 8 PM), once a day,
// one alert if an open awarded job's HPD finish date is today and its paperwork isn't sent / it isn't closed. OMO numbers only.
export async function dueTodayAlert({ awards, sent, closed, now = Date.now(), loadLib, force = false }) {
  if (!loadLib || !Array.isArray(awards) || !awards.length) return null;
  const p = nyParts(now);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(now));
  if (!force && (["Sat", "Sun"].includes(weekday) || Number(p.hour) < 15 || Number(p.hour) >= 20)) return null;
  const today = `${p.year}-${p.month}-${p.day}`;
  const { awardCountdown } = await loadLib("award-countdown");
  const list = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }).filter((c) => c.days === 0);
  if (!list.length) return null;
  const n = list.length;
  return {
    key: `dt:${today}`, kind: "urgent",
    title: `🔔 ${n} job${n === 1 ? "" : "s"} due today not done yet`,
    body: `${list.slice(0, 6).map((c) => c.omo).join(" · ")}${n > 6 ? ` · +${n - 6} more` : ""}: HPD's finish date is today. Finish the work and send the paperwork.`,
    url: n === 1 ? `/map/?view=all&map=1&omo=${list[0].omo}` : "/", tag: "due-today",
  };
}

// 📅 The return visits still waiting for the worker's photos after RETURN_VISIT_OLD_DAYS (the same 3 days as the red map tag
// in FieldCommandClient.tsx). Closed by HPD, or sent to HPD after the visit was asked for = nothing to go back for.
export const RETURN_VISIT_OLD_DAYS = 3;
export function lateReturnVisits({ records, sent, closed, now = Date.now() }) {
  const out = [];
  for (const [key, r] of Object.entries(records || {})) {
    const at = Date.parse(r?.ReturnVisitAt || "");
    const omo = key.trim().toUpperCase();
    if (Number.isNaN(at) || /^(BID|CHANGE-REQUEST)-|^TEST/.test(omo)) continue;
    if (closed?.[omo] || String(r.HpdClosedReason || "").trim()) continue;
    if (Date.parse(r.WorkerAfterAt || "") >= at || Date.parse(sent?.[omo]?.sentAt || "") >= at) continue;
    const days = Math.floor((now - at) / 86400000);
    if (days >= RETURN_VISIT_OLD_DAYS) out.push({ omo, days });
  }
  return out.sort((a, b) => b.days - a.days || a.omo.localeCompare(b.omo));
}

export async function morningBriefing({ conversations, bids, sent, requests, now = Date.now(), loadLib, force = false, records = {}, awards = null, closed = null }) {
  if (!force && !workingHours(now)) return null;
  const p = nyParts(now);
  const today = `${p.year}-${p.month}-${p.day}`;
  const nowMin = Number(p.hour) * 60 + Number(p.minute);
  const lines = [];
  // Bids due today (still open).
  const dueToday = (bids || []).filter((b) => b.bidDue === today && minutesOf(b.bidDueTime) > nowMin).sort((a, b) => minutesOf(a.bidDueTime) - minutesOf(b.bidDueTime));
  // 🧾 Morning bid brief (bids plan item 4): how many are priced already and for how much; the alert opens the bids.
  const priced = dueToday.map((b) => records?.[`BID-${b.omo}`]).filter((r) => r && Number(r.price) > 0);
  const pricedSum = priced.reduce((a, r) => a + Number(r.price), 0);
  if (dueToday.length) lines.push(`🧾 ${dueToday.length} bid${dueToday.length === 1 ? "" : "s"} due today (first ${dueToday[0].bidDueTime})${priced.length ? `, ${priced.length} priced ($${pricedSum.toLocaleString("en-US")})` : ""}`);
  let lateNotices = 0;
  // Notices: overdue / due today, and documents requests waiting.
  if (loadLib && conversations?.threads) {
    try {
      const { buildBoard, hoursLeft } = await loadLib("notice-board");
      const threads = conversations.threads.map((t) => ({ ...t, omos: t.omos || [], people: t.people || [], subject: t.subject || "", messages: (t.messages || []).map((m) => ({ ...m, text: m.text || "", files: m.files || [] })) }));
      const rows = buildBoard({ threads, sent: sent || {}, marks: {}, now }).filter((r) => r.next);
      const open = rows.filter((r) => r.kind === "ppn" && !r.steps.sent.done);
      const overdue = open.filter((r) => hoursLeft(r, now) < 0);
      const dueSoon = open.filter((r) => hoursLeft(r, now) >= 0 && hoursLeft(r, now) < 24);
      lateNotices = overdue.length;
      if (overdue.length) lines.push(`⏰ ${overdue.length} notice${overdue.length === 1 ? "" : "s"} overdue (${overdue.slice(0, 3).map((r) => r.omo).join(", ")})`);
      if (dueSoon.length) lines.push(`⏱ ${dueSoon.length} notice${dueSoon.length === 1 ? "" : "s"} due within 24 h`);
      const docs = rows.filter((r) => r.kind === "docs" && !r.steps.sent.done);
      if (docs.length) lines.push(`📋 ${docs.length} documents request${docs.length === 1 ? "" : "s"} to send`);
    } catch (e) { console.log(`briefing notices skipped: ${e.message}`); }
  }
  // Payment rejections not answered yet (rejected after the paperwork on record, last 120 days).
  const toFix = Object.entries(requests?.jobs || {}).filter(([omo, j]) => j?.rejectedAt && now - Date.parse(j.rejectedAt) < 120 * 86400000 && !(sent?.[omo]?.sentAt && sent[omo].sentAt > j.rejectedAt));
  if (toFix.length) lines.push(`💵 ${toFix.length} payment rejection${toFix.length === 1 ? "" : "s"} to fix`);
  // 🌅 This week's maturity (plan, 25 Nov): how many open awarded jobs must finish in the next 7 days (the Home card's
  // "Maturity this week") and the award money on them. Counts and money only (no tenant data).
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown, maturityWeek, maturityMoney } = await loadLib("award-countdown");
      const mw = maturityWeek(awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }));
      const money = maturityMoney(mw);
      if (mw.length) lines.push(`🏁 ${mw.length} job${mw.length === 1 ? "" : "s"} to finish this week${money > 0 ? ` ($${Math.round(money).toLocaleString("en-US")})` : ""}`);
    } catch (e) { console.log(`briefing maturity skipped: ${e.message}`); }
  }
  // 📷 After photos in the morning alert (plan, 27 Nov): open awarded jobs due today or tomorrow with no After photo saved
  // on the job yet, so the day starts with them. OMO numbers only.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown } = await loadLib("award-countdown");
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const need = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today }).filter((c) => c.days >= 0 && c.days <= 1 && !(Number(overrides[c.omo.toUpperCase()]?.AfterPhotoCount) > 0)).map((c) => c.omo);
      if (need.length) lines.push(`📷 After photos needed (due today/tomorrow): ${need.slice(0, 4).join(", ")}${need.length > 4 ? ` +${need.length - 4}` : ""}`);
    } catch (e) { console.log(`briefing After photos skipped: ${e.message}`); }
  }
  // ⏳ Stuck jobs in the 8 AM alert (plan item 55, 29 Nov): open awarded jobs whose first Before photo is 3+ days old with
  // no After yet, even when not due soon, longest stuck first, so they go on the day's route. OMO numbers and days only.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { awardCountdown, maturityStuck } = await loadLib("award-countdown");
      const open = awardCountdown({ awards, sent: sent || {}, closed: closed || {}, today });
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const stuck = Object.entries(maturityStuck(open, { overrides, now })).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (stuck.length) lines.push(`⏳ stuck, stop by today: ${stuck.slice(0, 4).map(([omo, d]) => `${omo} (${d}d)`).join(", ")}${stuck.length > 4 ? ` +${stuck.length - 4}` : ""}`);
    } catch (e) { console.log(`briefing stuck jobs skipped: ${e.message}`); }
  }
  // 🏁 Work done, not sent in the 8 AM alert (plan item 58, 29 Nov): the same list as the 6 PM alert and the blue map tag
  // (work done or After photos saved 2+ days ago, paperwork not sent to HPD), oldest first, so they go out first thing.
  if (loadLib && Array.isArray(awards) && awards.length) {
    try {
      const { doneNotSent } = await loadLib("monday-sweep");
      const overrides = Object.fromEntries(Object.entries(records || {}).map(([k, v]) => [k.trim().toUpperCase(), v || {}]));
      const late = doneNotSent({ awards, overrides, sent: sent || {}, closed: closed || {}, today, now });
      if (late.length) lines.push(`🏁 work done, send to HPD first: ${late.slice(0, 4).map((c) => `${c.omo} (${c.days}d)`).join(", ")}${late.length > 4 ? ` +${late.length - 4}` : ""}`);
    } catch (e) { console.log(`briefing done-not-sent skipped: ${e.message}`); }
  }
  // 📅 Late return visits in the 8 AM alert (idea, auto upgrade 25 Dec): a return visit sent 3 days ago or more with no After
  // photo from the worker since, longest wait first, so he is reminded before he plans his day. OMO numbers and days only.
  const waiting = lateReturnVisits({ records, sent, closed, now });
  if (waiting.length) lines.push(`📅 return visits waiting, remind your worker: ${waiting.slice(0, 4).map((c) => `${c.omo} (${c.days}d)`).join(", ")}${waiting.length > 4 ? ` +${waiting.length - 4}` : ""}`);
  return {
    key: `m:${today}`, kind: "message",
    title: dueToday.length ? `☀️ Good morning: ${dueToday.length} bid${dueToday.length === 1 ? "" : "s"} due today` : lines.length ? "☀️ Good morning: your day" : "☀️ Good morning: nothing urgent today",
    body: lines.length ? lines.join(" · ") : "No bids due, no notices running late. Open HPD Field for the map.",
    // Bids due and no late notice: straight to the bids, to start pricing. A late notice comes first otherwise.
    url: dueToday.length && !lateNotices ? "/map/?bids=1" : "/map/?view=all&map=1&today=1", tag: "morning",
  };
}

// 8 Dec (owner: "do not auto text tenant let the worker do every move worker does"): OFF unless the 🤖 Autopilot
// switch is turned on again (SETTINGS-AUTOPILOT tenantAutoTexts: true). The worker texts / calls from his job link.
// 📱 The first text to the tenant on a new award, by itself (owner, 23 Oct: "the AI can send texts for me; I'm the
// contractor awarded, I can reach the tenant"). Runs when the text service is set up (TWILIO_* secrets) and
// AUTO_TENANT_TEXT isn't "off": every award of the last 2 days whose tenant wasn't texted yet, in working hours, once per
// job (TenantTextedAt on the job's record). The no-answer clock and the "call the tenant" reminder start from it.
export async function autoTextAwards({ awards, tenants, records, addresses, descriptions, loadLib, env = process.env, now = Date.now(), fetcher = fetch, save }) {
  const done = [];
  // Off from the app's 🤖 Autopilot switch (saved on the status server), or by the AUTO_TENANT_TEXT=off variable.
  if (!smsReady(env) || env.AUTO_TENANT_TEXT === "off" || records?.["SETTINGS-AUTOPILOT"]?.tenantAutoTexts !== true || !workingHours(now)) return done;
  const { tenantTextDraft } = await loadLib("tenant-text");
  const { jobSummary, lineText } = await loadLib("job-summary");
  for (const a of awards) {
    const omo = String(a.tag || "").replace(/^a-/, "");
    const rec = records[omo] || {};
    if (!/^[A-Z]{2}\d{5}$/.test(omo) || rec.TenantTextedAt || rec.AutoTextTried) continue;
    const t = tenants?.jobs?.[omo] || {};
    const phone = usPhone(t.TenantPhone || t.ItbTenantPhone);
    if (!phone) continue;
    const d = String(descriptions[omo] || "");
    const s = d ? jobSummary(d) : { lines: [] };
    const job = s.lines.length ? s.lines.map(lineText).join(", ") : d.replace(/\s+/g, " ").split(/(?<=\.)\s/)[0].slice(0, 120) || "the repair";
    const text = tenantTextDraft({ name: t.TenantName || t.ItbTenantName || "", address: String(addresses[omo] || ""), apt: t.ApartmentUnit || t.ItbTenantApartment || "", job, omo });
    const r = await sendSms(env, phone, text, fetcher);
    const at = new Date(now).toISOString();
    // On the job's contact log like a text from the app (the summary only: no names or phones on the status server).
    const { tenantJobSummary } = await loadLib("tenant-text");
    const log = [...(Array.isArray(rec.FieldVisitHistory) ? rec.FieldVisitHistory : []), { recordedAt: at, outcome: null, note: `Texted the tenant the job summary (automatic, on the award): ${tenantJobSummary(job)}` }];
    await save(omo, r.sent ? { ...rec, TenantTextedAt: at, TenantRepliedAt: "", TenantTextedBy: "auto", FieldVisitHistory: log } : { ...rec, AutoTextTried: at, AutoTextError: String(r.reason || "").slice(0, 160) });
    if (r.sent) done.push({ key: `t:${h(`${omo}|${at}`)}`, kind: "message", title: `📱 Texted the tenant · ${omo}`, body: `${String(addresses[omo] || "").replace(/,\s*\d{5}$/, "")}: asked when they can let us in. Their answer comes to the app.`, url: `/map/?view=all&map=1&omo=${omo}`, tag: `t-${omo}` });
  }
  return done;
}

// 🌙 The night before (1 Dec idea 2: "at 7 PM the tenant of tomorrow's job gets 'reply YES if someone will be home'";
// YES / NO shows on the job, so a NO moves the job before the worker drives there). Tomorrow's appointments (requested
// or confirmed) get one text each, between 7 and 8 PM New York time, when the text service and the 🤖 Autopilot tenant
// texts are on. NightTextFor (the appointment day) on the job's record keeps it to one text; the app reads the answer.
export async function nightBeforeTexts({ tenants, records, addresses, env = process.env, now = Date.now(), fetcher = fetch, save }) {
  const done = [];
  if (!smsReady(env) || env.AUTO_TENANT_TEXT === "off" || records?.["SETTINGS-AUTOPILOT"]?.tenantAutoTexts !== true) return done;
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(now)));
  if (hour !== 19) return done;
  const day = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
  const tomorrow = day(now + 86400000);
  const sentNow = [];
  for (const [k, rec] of Object.entries(records || {})) {
    const omo = k.trim().toUpperCase();
    const a = rec?.Appointment;
    if (!/^[A-Z]{2}\d{5}$/.test(omo) || !a || a.date !== tomorrow || !["requested", "confirmed"].includes(a.state) || rec.NightTextFor === tomorrow || rec.FieldOutcome === "WORK_COMPLETED") continue;
    const t = tenants?.jobs?.[omo] || {};
    const phone = usPhone(t.TenantPhone || t.ItbTenantPhone || a.phone);
    if (!phone) continue;
    const text = nightBeforeText({ job: omo, address: String(addresses[omo] || ""), apt: t.ApartmentUnit || t.ItbTenantApartment || "", date: a.date, start: a.start, end: a.end });
    const r = await sendSms(env, phone, text, fetcher);
    const at = new Date(now).toISOString();
    await save(omo, r.sent ? { NightTextFor: tomorrow, NightTextAt: at, AccessAnswer: "", AccessAnswerAt: "" } : { NightTextFor: tomorrow, NightTextError: String(r.reason || "").slice(0, 160) });
    if (r.sent) sentNow.push(omo);
  }
  if (sentNow.length) done.push({ key: `nb:${tomorrow}`, kind: "message", title: `🌙 Asked ${sentNow.length} tenant${sentNow.length === 1 ? "" : "s"} about tomorrow`, body: `${sentNow.slice(0, 4).join(", ")}${sentNow.length > 4 ? ` +${sentNow.length - 4}` : ""}: their YES / NO shows on the job.`, url: "/map/?view=all&map=1", tag: "night-before" });
  return done;
}

async function main() {
  const k = keyBuf();
  const priv = vapidPrivate();
  if (!k || !priv) { console.log("Phone alerts not set up (needs HPD_PRIVATE_DATA_KEY and VAPID_PRIVATE_KEY): nothing sent."); return; }
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p) : null);
  const convBuf = read(path.join(ROOT, "public/private/conversations.json.enc"));
  const conversations = convBuf ? JSON.parse(openSealed(convBuf, k).toString("utf8")) : null;
  const bids = JSON.parse(read(path.join(ROOT, "public/data/upcoming_bids.json")) || "{}").bids || [];
  const sent = JSON.parse(read(path.join(ROOT, "public/data/sent_paperwork.json")) || "{}").jobs || {};
  const requests = JSON.parse(read(path.join(ROOT, "public/data/hpd_requests.json")) || "{}");
  const { loadLib } = await import("./daily-report.mjs");
  // The bid records (faxes, NO BIDs) for the evening wrap-up.
  let records = {};
  try { const r = await fetch(`${WORKER}/overrides`, { cache: "no-store" }); if (r.ok) records = (await r.json()).overrides || {}; } catch { /* no records: the wrap-up leaves faxes out */ }
  const pip = JSON.parse(read(path.join(ROOT, "public/data/pip_paid.json")) || "null");
  const payments = JSON.parse(read(path.join(ROOT, "public/data/pip_payments.json")) || "null");
  // Job addresses (for the call-the-tenant reminder).
  const coa = JSON.parse(read(path.join(ROOT, "public/data/COA_Fetcher_2026.json")) || "[]");
  const addresses = Object.fromEntries((Array.isArray(coa) ? coa : coa.jobs || []).map((j) => [String(j.OMO || "").toUpperCase(), j.BuildingAddress || ""]));
  const descriptions = Object.fromEntries((Array.isArray(coa) ? coa : coa.jobs || []).map((j) => [String(j.OMO || "").toUpperCase(), j.ItbPage3Description || j.JobDescription || j.description || ""]));
  // What HPD paid on each invitation, whoever won (scripts/update-market-awards.mjs): the Monday lost-bids review.
  const market = JSON.parse(read(path.join(ROOT, "public/data/market_awards.json")) || "null");
  const closedJobs = JSON.parse(read(path.join(ROOT, "public/data/hpd_job_status.json")) || "{}").jobs || {};
  const alerts = TEST || BRIEF_NOW || WRAP_NOW || MONEY_NOW ? [] : await findAlerts({ conversations, bids, sent, requests, loadLib, records, pip, payments, addresses, descriptions, market, awards: Array.isArray(coa) ? coa : coa.jobs || [], closed: closedJobs });
  if (MONEY_NOW) { const f = await moneyReport({ pip, payments, requests, sent, loadLib, force: true }); if (f) alerts.push({ ...f, key: `f:now:${Date.now()}` }); }
  if (WRAP_NOW) { const w = await eveningWrapup({ conversations, bids, sent, records, loadLib, force: true, awards: Array.isArray(coa) ? coa : coa.jobs || [], closed: closedJobs }); if (w) alerts.push({ ...w, key: `w:now:${Date.now()}` }); }
  if (BRIEF_NOW) { const b = await morningBriefing({ conversations, bids, sent, requests, records, loadLib, force: true, awards: Array.isArray(coa) ? coa : coa.jobs || [], closed: closedJobs }); if (b) alerts.push({ ...b, key: `m:now:${Date.now()}` }); }
  const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : null;
  const seen = new Set(state?.seen || []);
  const fresh00 = alerts.filter((a) => !seen.has(a.key));
  const quiet = TEST || BRIEF_NOW || WRAP_NOW || MONEY_NOW ? { send: fresh00, held: [] } : holdQuiet(fresh00);
  const fresh0 = quiet.send;
  if (quiet.held.length) console.log(`Quiet hours: holding ${quiet.held.length} alert(s) until 7 AM.`);
  // Several new invitations at once: one alert with the count (owner, 22 Oct: "you have three new invitations to bid").
  const newBids = fresh0.filter((a) => a.kind === "bid");
  const fresh = newBids.length > 1 ? [...fresh0.filter((a) => a.kind !== "bid"), { key: `bids:${newBids.map((a) => a.key).join(",")}`, kind: "bid", title: `🧾 ${newBids.length} new invitations to bid`, body: newBids.slice(0, 4).map((a) => a.body.split(" · ").slice(-1)[0]).join(" · "), url: "/map/?bids=1", tag: "bids" }] : fresh0;
  const nextState = { note: "Phone alerts already sent (short hashes only). scripts/send-push.mjs", seen: [...new Set([...(state?.seen || []), ...alerts.filter((a) => !quiet.held.includes(a)).map((a) => a.key)])].slice(-3000), dead: state?.dead || [] };
  if (!TEST && !BRIEF_NOW && !WRAP_NOW && !MONEY_NOW && !state) { if (!DRY) fs.writeFileSync(STATE, JSON.stringify(nextState)); console.log(`First run: remembered ${alerts.length} things, nothing sent.`); return; }
  if (!TEST && !DRY && !BRIEF_NOW && !WRAP_NOW && !MONEY_NOW && smsReady(process.env)) {
    try {
      const tenBuf = read(path.join(ROOT, "public/private/tenants.json.enc"));
      const tenants = tenBuf ? JSON.parse(openSealed(tenBuf, k).toString("utf8")) : null;
      const save = async (omo, record) => { await fetch(`${WORKER}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: omo, patch: record }) }); };
      fresh.push(...await autoTextAwards({ awards: alerts.filter((a) => String(a.tag || "").startsWith("a-")), tenants, records, addresses, descriptions, loadLib, save }));
      fresh.push(...await nightBeforeTexts({ tenants, records, addresses, save }));
    } catch (e) { console.log(`automatic tenant texts skipped: ${e.message}`); }
  }
  if (ALERT) fresh.push({ key: "alert", kind: "message", title: argOf("title").slice(0, 80) || "🤖 Claude", body: argOf("body").slice(0, 240), url: argOf("url") || "/map/?view=all&map=1", tag: "hpd-claude" });
  else if (TEST) fresh.push({ key: "test", kind: "award", title: "💰 Test alert from HPD Field", body: "Phone alerts work. Wins ring cha-ching; notices, requests, rejections and new bids each have their own alert.", url: "/map/?view=all&map=1", tag: "hpd-test" });
  if (!fresh.length) { console.log("Phone alerts: nothing new."); return; }
  // Who gets them: the phones that turned alerts on (PUSH-<id> on the status server, encrypted).
  // Straight from storage (/push-subs); the combined list (/overrides) can miss a phone saved at a busy moment.
  let overrides = {};
  const direct = await fetch(`${WORKER}/push-subs`, { cache: "no-store" }).catch(() => null);
  if (direct?.ok) overrides = (await direct.json()).subs || {};
  else { const res = await fetch(`${WORKER}/overrides`, { cache: "no-store" }); overrides = res.ok ? (await res.json()).overrides || {} : {}; }
  const subs = Object.entries(overrides).filter(([key, v]) => key.startsWith("PUSH-") && v?.enc && !v.off && !nextState.dead.includes(key)).map(([key, v]) => {
    try { return { key, full: v.signedIn === true, role: v.role === "worker" ? "worker" : "", sub: JSON.parse(openSealed(Buffer.from(v.enc, "base64"), k).toString("utf8")) }; } catch { return null; }
  }).filter(Boolean);
  // Several new things: one alert each (up to 5), then one "and N more". The worker's phone gets only his new jobs.
  const listFor = (role) => { const mine = fresh.filter((a) => alertFor(a, { role })); return mine.length > 6 ? [...mine.slice(0, 5), { key: "more", title: `🔔 ${mine.length - 5} more updates`, body: "Open HPD Field to see them.", url: "/map/?view=all&map=1", tag: "more" }] : mine; };
  console.log(`Phone alerts: ${fresh.length} new, ${subs.length} phone(s) (${subs.filter((s) => s.role === "worker").length} worker).`);
  if (DRY) { for (const a of fresh) console.log(` - ${a.for === "worker" ? "[worker] " : ""}${a.title} | ${a.body}`); return; }
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(SITE, PUSH_PUBLIC_KEY, priv);
  for (const { key, sub, full, role } of subs) {
    for (const a of listFor(role)) {
      try {
        await webpush.sendNotification(sub, JSON.stringify({ title: a.title, body: full || a.for === "worker" ? a.body : "Open HPD Field to see it.", url: a.url, tag: a.tag, kind: a.kind || "message" }), { TTL: 6 * 3600, urgency: a.kind === "urgent" || a.kind === "notice" || a.kind === "rejection" || a.kind === "award" ? "high" : "normal" });
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { nextState.dead.push(key); console.log(`${key}: phone turned alerts off (removed)`); break; }
        console.log(`${key}: not sent (${e.statusCode || e.message})`);
      }
    }
  }
  if (!TEST && !BRIEF_NOW && !WRAP_NOW && !MONEY_NOW) fs.writeFileSync(STATE, JSON.stringify(nextState));
  else console.log(`${BRIEF_NOW ? "Morning briefing" : WRAP_NOW ? "Evening wrap-up" : MONEY_NOW ? "Friday money report" : ALERT ? "Alert" : "Test alert"} sent to ${subs.length} phone(s).`);
}

if (/send-push\.mjs$/.test(process.argv[1] || "")) {
  main().catch((e) => { console.log(`Phone alerts failed: ${e.message}`); process.exitCode = 0; });
}
