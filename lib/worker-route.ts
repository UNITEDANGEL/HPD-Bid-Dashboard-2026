// 🗺 The worker's day in order (1 Dec idea 5: "Your jobs sorts by shortest drive from where the worker is, with one 🧭
// button that opens the whole route"). Straight-line distance (free, no map service): from where the phone is, the
// nearest open job first, then the nearest to that one, and so on. Finished jobs go last. No place known: the job due
// soonest first. The route opens in Google Maps (from where the phone is, up to 10 stops).
export type Stop = { id: string; lat?: number; lng?: number; by?: string; finished?: boolean; address?: string };

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const placed = (s: Stop): s is Stop & { lat: number; lng: number } => Number.isFinite(s.lat) && Number.isFinite(s.lng) && !(s.lat === 0 && s.lng === 0);

export function dayOrder(start: { lat: number; lng: number } | null, stops: Stop[]): Stop[] {
  const due = (s: Stop) => (Number.isFinite(Date.parse(String(s.by || ""))) ? Date.parse(String(s.by)) : Infinity);
  const open = stops.filter((s) => !s.finished);
  const done = stops.filter((s) => s.finished);
  const byDue = (a: Stop, b: Stop) => due(a) - due(b) || a.id.localeCompare(b.id);
  if (!start) return [...[...open].sort(byDue), ...done];
  const left = open.filter(placed);
  const out: Stop[] = [];
  let at = start;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (metersBetween(at, left[i]) < metersBetween(at, left[best])) best = i;
    const [next] = left.splice(best, 1);
    out.push(next);
    at = next;
  }
  return [...out, ...open.filter((s) => !placed(s)).sort(byDue), ...done];
}

export function milesText(m: number) {
  const mi = m / 1609.34;
  return mi < 0.1 ? "here" : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}

// Google Maps directions through the open stops (the last one is the destination; at most 9 stops in between).
export function routeUrl(stops: Stop[]) {
  const where = stops.filter((s) => !s.finished && (s.address || placed(s))).slice(0, 10).map((s) => (s.address ? `${s.address.replace(/,\s*\d{5}$/, "")}, NY` : `${s.lat},${s.lng}`));
  if (!where.length) return "";
  const p = new URLSearchParams({ api: "1", destination: where[where.length - 1], travelmode: "driving" });
  if (where.length > 1) p.set("waypoints", where.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${p}`;
}
