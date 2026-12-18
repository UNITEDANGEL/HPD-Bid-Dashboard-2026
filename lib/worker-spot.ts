// 👷 Your worker live on the map (plan, 2 Dec item 3): his phone sends its spot every 2 minutes while clocked in
// (server/worker-uploads.mjs worker-spots). The map shows a 👷 dot with the job and how long ago the phone was seen.
import { metersBetween } from "./worker-route";

export type WorkerSpot = { job: string; lat: number; lng: number; at: string };

export function seenAgo(at: string, now = Date.now()): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.floor((now - t) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60), m = min % 60;
  return `${h} h${m ? ` ${m} min` : ""} ago`;
}

// Over 15 minutes without a new spot: the phone closed the page or lost signal, so the dot turns grey.
export const spotStale = (at: string, now = Date.now()) => !(now - Date.parse(at) <= 15 * 60000);

export function cleanSpots(list: unknown): WorkerSpot[] {
  if (!Array.isArray(list)) return [];
  return list.filter((s): s is WorkerSpot => !!s && typeof s === "object" && /^[A-Z]{2}\d{5,6}$/.test(String((s as WorkerSpot).job)) && Number.isFinite((s as WorkerSpot).lat) && Number.isFinite((s as WorkerSpot).lng) && Number.isFinite(Date.parse(String((s as WorkerSpot).at))))
    .map((s) => ({ job: s.job, lat: s.lat, lng: s.lng, at: s.at }));
}

export function workerSpotHtml(s: WorkerSpot, now = Date.now()): string {
  const stale = spotStale(s.at, now);
  return `<div class="fc-worker-live${stale ? " is-stale" : ""}" data-hpd-smoke="fc-worker-live" data-omo="${s.job}"><span class="fc-worker-live-dot">👷</span><span class="fc-worker-live-label">${s.job} · ${seenAgo(s.at, now)}</span></div>`;
}

// 🧭 Your worker's day on the map (plan 8 Dec): each job he clocked in / out at today (times only; the map uses the
// building), joined in order by a thin dashed line, ending at his live dot. Each stop says "1 · 9:05–11:20".
export type WorkerVisit = { job: string; in: string; out: string; near?: number };
export type TrailStop = { lat: number; lng: number; job: string; label: string };
// 🛣 18 Dec: his spots of the day (2 minutes apart), New York minute of the day; the server's trail (server/worker-uploads.mjs).
export type WorkerPoint = { job: string; min: number; lat: number; lng: number };
export function cleanTrail(v: unknown): WorkerPoint[] {
  return (Array.isArray(v) ? v : []).filter((p) => p && /^[A-Z]{2}\d{5}$/.test(String(p.job)) && Number.isFinite(p.min) && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p) => ({ job: String(p.job), min: Number(p.min), lat: Number(p.lat), lng: Number(p.lng) }));
}
const nyMin = (at: string) => { const [h, m] = new Date(at).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour12: false, hour: "2-digit", minute: "2-digit" }).split(":").map(Number); return (h % 24) * 60 + m; };
// At most n points (the road router takes 25), first and last kept, the rest evenly picked.
export function thinLine(line: [number, number][], n = 25): [number, number][] {
  if (line.length <= n) return line;
  return Array.from({ length: n }, (_, i) => line[Math.round((i * (line.length - 1)) / (n - 1))]);
}
const isTime = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v));
export function cleanVisits(list: unknown): WorkerVisit[] {
  if (!Array.isArray(list)) return [];
  return list.filter((v): v is WorkerVisit => !!v && typeof v === "object" && /^[A-Z]{2}\d{5,6}$/.test(String((v as WorkerVisit).job)) && (isTime((v as WorkerVisit).in) || isTime((v as WorkerVisit).out)))
    .map((v) => ({ job: v.job, in: isTime(v.in) ? v.in : "", out: isTime(v.out) ? v.out : "", ...(typeof v.near === "number" && Number.isFinite(v.near) && v.near >= 0 ? { near: Math.round(v.near) } : {}) }));
}
const nyClock = (at: string) => new Date(at).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(/\s?([AP])M$/, (_m, p: string) => p.toLowerCase());
export function dayTrail(visits: WorkerVisit[], spots: WorkerSpot[], where: (job: string) => { lat: number; lng: number } | null, points: WorkerPoint[] = []): { stops: TrailStop[]; line: [number, number][] } {
  const stops: TrailStop[] = [];
  const sorted = [...visits].sort((a, b) => (a.in || a.out).localeCompare(b.in || b.out));
  for (const v of sorted) {
    const p = where(v.job);
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const time = v.in && v.out ? `${nyClock(v.in)}–${nyClock(v.out)}` : v.in ? `${nyClock(v.in)}–now` : `out ${nyClock(v.out)}`;
    stops.push({ lat: p.lat, lng: p.lng, job: v.job, label: `${stops.length + 1} · ${time}` });
  }
  // The stops at their times, and his own spots between them (his real path), in time order.
  const timed: { min: number; at: [number, number] }[] = [];
  let k = 0;
  for (const v of sorted) {
    const p = where(v.job);
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    timed.push({ min: nyMin(v.in || v.out), at: [stops[k].lat, stops[k].lng] }); k++;
  }
  for (const p of points) timed.push({ min: p.min + 0.5, at: [p.lat, p.lng] });
  const line: [number, number][] = timed.sort((a, b) => a.min - b.min).map((x) => x.at);
  const live = [...spots].sort((a, b) => b.at.localeCompare(a.at))[0];
  if (live && line.length && !spotStale(live.at)) line.push([live.lat, live.lng]);
  return { stops, line: line.length >= 2 ? line : [] };
}
export const trailStopHtml = (s: TrailStop) => `<div class="fc-worker-stop" data-hpd-smoke="fc-worker-stop" data-omo="${s.job}" data-n="${String(s.label).split(" ")[0]}">${s.label}</div>`;

// 📏 17 Dec (recommend: "see who is closest when a new job or a 24-hour notice comes in"): every job card says how far
// your worker is from this building, from his newest fresh spot (clocked in, seen in the last 15 minutes). Straight line.
export function workerNear(spots: WorkerSpot[], building: { lat: number; lng: number } | null, omo: string, now = Date.now()): { text: string; miles: number; job: string } | null {
  const live = [...spots].filter((s) => !spotStale(s.at, now)).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!live || !building || !Number.isFinite(building.lat) || !Number.isFinite(building.lng) || (building.lat === 0 && building.lng === 0) || live.job === omo) return null;
  const miles = metersBetween(live, building) / 1609.344;
  const far = miles < 0.1 ? "right by this building" : `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi away`;
  return { text: `👷 Your worker is ${far} (at ${live.job}, ${seenAgo(live.at, now)})`, miles: Math.round(miles * 10) / 10, job: live.job };
}

// 👷 18 Dec (owner, ER10695: "the worker already closed his job, where do you still have him over there?"): his live dot
// stays only while he is on a job: gone once he clocked out of it (after that spot) or the job's package is sent / closed.
export function liveSpots(spots: WorkerSpot[], visits: WorkerVisit[], closed: (job: string) => boolean): WorkerSpot[] {
  return spots.filter((sp) => {
    if (closed(sp.job)) return false;
    const at = Date.parse(sp.at);
    return !visits.some((v) => v.job === sp.job && v.out && Date.parse(v.out) >= at - 60000 && (!v.in || Date.parse(v.in) <= Date.parse(v.out)));
  });
}
