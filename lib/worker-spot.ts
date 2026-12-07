// 👷 Your worker live on the map (plan, 2 Dec item 3): his phone sends its spot every 2 minutes while clocked in
// (server/worker-uploads.mjs worker-spots). The map shows a 👷 dot with the job and how long ago the phone was seen.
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
