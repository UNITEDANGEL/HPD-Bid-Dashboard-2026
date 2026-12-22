// 👷 Worker live (owner, 8 Dec: "let the worker do every move worker does, i need to be notified on real job card very
// clearly"): every move of the worker on this job, newest first, from his chat (on my way, clock in / out, outcome,
// job done, his messages), his photos (grouped), the job's shared record (when the chat can't be read) and the time
// the owner sent him the job. The job card shows the newest move big at the top and the rest under it.
import { workerOutcomeOf } from "./worker-outcome";
import { metersBetween } from "./worker-route";
import { apptLabel, workerApptOf } from "./worker-appt";

export type LiveMsg = { at: string; from: "boss" | "worker"; text: string; done?: boolean; onway?: boolean; clock?: { kind: "in" | "out"; dist?: number } };
export type LiveFile = { side: "before" | "after"; taken?: string };
export type LiveTone = "sent" | "go" | "on" | "photo" | "done" | "bad" | "msg";
export type LiveMove = { at: string; icon: string; text: string; tone: LiveTone; key: string };

const ms = (s: unknown) => { const t = Date.parse(String(s || "")); return Number.isFinite(t) ? t : 0; };
const near = (a: number, b: number) => Math.abs(a - b) < 3 * 60000;

export function workerMoves({ msgs = [], files = [], rec = {}, sentAt = "" }: { msgs?: LiveMsg[]; files?: LiveFile[]; rec?: Record<string, unknown>; sentAt?: string }): LiveMove[] {
  const out: LiveMove[] = [];
  const add = (at: string | number, icon: string, text: string, tone: LiveTone) => {
    const t = typeof at === "number" ? at : ms(at);
    if (!t) return;
    out.push({ at: new Date(t).toISOString(), icon, text, tone, key: `${t}|${icon}|${text}` });
  };
  if (ms(sentAt)) add(sentAt, "📤", "You sent him the job", "sent");
  for (const m of msgs) {
    if (m.from !== "worker") continue;
    const text = String(m.text || "");
    const out1 = workerOutcomeOf(text);
    if (m.clock?.kind === "in") add(m.at, "🕘", typeof m.clock.dist === "number" && m.clock.dist > 150 ? `Clocked in, but ${Math.round(m.clock.dist)} m away from the building` : "Clocked in at the building", typeof m.clock.dist === "number" && m.clock.dist > 150 ? "bad" : "on");
    else if (m.clock?.kind === "out") add(m.at, "🕔", "Clocked out", "msg");
    else if (m.onway || /^🚗 On my way/.test(text)) add(m.at, "🚗", text.replace(/^🚗\s*/, "").replace(/ · /g, ", ") || "On my way", "go");
    else if (out1) add(m.at, out1.icon, `${out1.label}${/Note: (.+)$/.exec(text) ? `: “${/Note: (.+)$/.exec(text)![1].slice(0, 60)}”` : ""}`, "bad");
    // ⏳ 18 Dec (owner: "I see he's clocked in but I have no clue where he's at ... waiting to get inside the building or at the
    // apartment door"): where he is waiting, from his two buttons.
    else if (/^⏳ HPD job \S+: waiting outside/.test(text)) add(m.at, "⏳", "Waiting outside the building to get in", "on");
    else if (/^🛎 HPD job \S+: inside/.test(text)) add(m.at, "🛎", "Inside the building, waiting at the apartment door", "on");
    else if (workerApptOf(text)) { const a = workerApptOf(text)!; add(m.at, "📅", `${a.state === "cancelled" ? "Appointment cancelled" : a.state === "confirmed" ? "Appointment set" : "Appointment asked, no answer yet"}: ${apptLabel(a)}${a.note ? `, “${a.note.slice(0, 80)}”` : ""}`, a.state === "cancelled" ? "bad" : "on"); }
    else if (/^🔄 HPD job \S+ · Card reset/u.test(text)) add(m.at, "🔄", "Reset his card to correct a mistake", "msg");
    else if (/^📝 HPD job \S+ · Note: /u.test(text)) add(m.at, "📝", `Note: “${text.split(" · Note: ").slice(1).join(" ").slice(0, 120)}”`, "msg");
    else if (m.done || /^HPD job \S+ is done\./.test(text)) add(m.at, "✅", "Job done", "done");
    else if (/starting the work/i.test(text)) add(m.at, "🔨", "Started the work", "on");
    else if (text.trim()) add(m.at, "💬", `“${text.trim().replace(/\s+/g, " ").slice(0, 70)}${text.trim().length > 70 ? "…" : ""}”`, "msg");
  }
  // Photos: one line per side per 20 minutes ("📸 3 before photos").
  for (const side of ["before", "after"] as const) {
    const times = files.filter((f) => f.side === side).map((f) => ms(f.taken)).filter(Boolean).sort((a, b) => a - b);
    let start = 0, n = 0, last = 0;
    const flush = () => { if (n) add(last, "📸", `${n} ${side} photo${n === 1 ? "" : "s"}`, "photo"); };
    for (const t of times) { if (n && t - start > 20 * 60000) { flush(); n = 0; } if (!n) start = t; n++; last = t; }
    flush();
  }
  // The shared record (stamped by the server): shows even when this phone can't read the chat.
  const have = (icon: string, t: number) => out.some((m) => m.icon === icon && near(ms(m.at), t));
  const ck = String(rec.WorkerClockKind || ""), ca = ms(rec.WorkerClockAt);
  if (ca) {
    if (ck === "in" && !have("🕘", ca)) add(ca, "🕘", "Clocked in", "on");
    if (ck === "out" && !have("🕔", ca)) add(ca, "🕔", "Clocked out", "msg");
    if (ck === "onway" && !have("🚗", ca)) add(ca, "🚗", "On his way", "go");
    if (ck === "done" && !have("✅", ca)) add(ca, "✅", "Job done", "done");
  }
  const oa = ms(rec.WorkerOutcomeAt);
  if (oa && !out.some((m) => m.tone === "bad" && near(ms(m.at), oa))) {
    const o = { no_access: "🚪 No access", refused_access: "🚫 Refused access", completed_by_others: "👷 Done by someone else", partial_work_completed: "🔁 Partial work" }[String(rec.WorkerOutcome || "")];
    if (o) add(oa, o.slice(0, 2), o.slice(3), "bad");
  }
  const op = ms(rec.WorkerOpenAt);
  if (op) add(op, "👀", "Opened the job link on his phone", "msg");
  const sa = ms(rec.WorkerStartedAt);
  if (sa && !have("🔨", sa)) add(sa, "🔨", "Started the work", "on");
  const away = ms(rec.WorkerAwayAt);
  if (away && Number(rec.WorkerAwayFar) > 0) add(away, "🚶", `Left the building while clocked in (${Math.round(Number(rec.WorkerAwayFar))} m away)`, "bad");
  return out.sort((a, b) => ms(b.at) - ms(a.at));
}

// "5 min ago", "2 h ago", "yesterday 4:10 PM", "Mon 12/7 9:05 AM" (New York time).
export function agoText(iso: string, now = Date.now()) {
  const t = ms(iso);
  if (!t) return "";
  const m = Math.round((now - t) / 60000);
  const clock = new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const day = (x: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(x));
  if (m < 1) return `just now (${clock})`;
  if (m < 60) return `${m} min ago (${clock})`;
  if (day(t) === day(now)) return `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} m ` : ""}ago (${clock})`;
  if (day(t) === day(now - 86400000)) return `yesterday ${clock}`;
  return new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// 📍 Where he is right now (owner, 11 Dec: "I should know where he's standing in the building ... and the location"):
// his phone's newest spot (sent every 2 minutes while he is on his way or clocked in) against the building, and the
// place of his newest photo (Kitchen, 2nd floor…) from the last 3 hours. Over 15 minutes without a spot: "no news".
export type LiveSpot = { lat: number; lng: number; at: string };
const minAgo = (t: number, now: number) => { const m = Math.max(0, Math.floor((now - t) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min ` : ""}ago`; };
export function workerWhere({ spot, building, files = [], now = Date.now() }: { spot?: LiveSpot | null; building?: { lat: number; lng: number } | null; files?: { side: "before" | "after"; taken?: string; where?: string }[]; now?: number }) {
  let place: { text: string; tone: "on" | "go" | "stale"; dist: number | null } | null = null;
  const t = spot ? ms(spot.at) : 0;
  if (spot && t && Number.isFinite(spot.lat) && Number.isFinite(spot.lng)) {
    const dist = building && Number.isFinite(building.lat) && Number.isFinite(building.lng) ? Math.round(metersBetween(spot, building)) : null;
    const where = dist === null ? "His phone is sharing its place" : dist <= 150 ? "At the building" : `${dist < 1000 ? `${Math.round(dist / 50) * 50} m` : `${(dist / 1000).toFixed(1)} km`} from the building`;
    const stale = now - t > 15 * 60000;
    place = { text: `📍 ${where} · ${minAgo(t, now)}${stale ? " · no news since (page closed or no signal)" : ""}`, tone: stale ? "stale" : dist !== null && dist <= 150 ? "on" : "go", dist };
  }
  const recent = files.filter((f) => String(f.where || "").trim() && ms(f.taken) && now - ms(f.taken) < 3 * 3600000).sort((a, b) => ms(b.taken) - ms(a.taken))[0];
  const room = recent ? `🚪 Working at: ${String(recent.where).trim()} · last ${recent.side} photo ${minAgo(ms(recent.taken), now)}` : "";
  return { place, room };
}

// 📶 15 Dec (owner: "Works with no signal ... your card shows N waiting on his phone"): his phone tells the job's shared
// record how many photos / messages are still kept on it (WorkerWaiting, at WorkerWaitingAt) whenever it reaches the
// internet, and 0 once they are all in. Older than a day = not shown (the count may be old).
export function workerWaiting(rec: Record<string, unknown>, now = Date.now()) {
  const n = Math.round(Number(rec.WorkerWaiting) || 0);
  const t = ms(rec.WorkerWaitingAt);
  if (n <= 0 || !t || now - t > 86400000) return "";
  return `⏳ ${n} waiting on his phone (no signal there): they come in by themselves when he has signal · ${minAgo(t, now)}`;
}

// What the worker is doing now, in one line, from the newest moves.
export function workerNow(moves: LiveMove[]) {
  const top = moves[0];
  if (!top) return null;
  if (top.tone === "sent") return { tone: "sent" as LiveTone, text: "Sent: waiting for his first move" };
  const lastClock = moves.find((m) => m.icon === "🕘" || m.icon === "🕔");
  const done = moves.find((m) => m.tone === "done" || m.icon === "🔄"); // a reset after Done: not done any more
  if (done?.tone === "done" && done === top) return { tone: "done" as LiveTone, text: "Finished the job" };
  if (top.tone === "bad") return { tone: "bad" as LiveTone, text: `${top.icon} ${top.text}` };
  if ((top.icon === "⏳" || top.icon === "🛎") && lastClock?.icon !== "🕔") return { tone: "on" as LiveTone, text: `Clocked in · ${top.icon} ${top.text}` };
  if (lastClock?.icon === "🕘") return { tone: "on" as LiveTone, text: "On site now" };
  if (top.tone === "go") return { tone: "go" as LiveTone, text: "On his way" };
  return { tone: top.tone, text: `${top.icon} ${top.text}` };
}
