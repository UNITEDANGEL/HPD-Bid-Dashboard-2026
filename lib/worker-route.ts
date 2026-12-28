// 🗺 The worker's day in order (1 Dec idea 5: "Your jobs sorts by shortest drive from where the worker is, with one 🧭
// button that opens the whole route"). Straight-line distance (free, no map service): from where the phone is, the
// nearest open job first, then the nearest to that one, and so on. Finished jobs go last. No place known: the job due
// soonest first. The route opens in Google Maps (from where the phone is, up to 10 stops).
import { buildingKey } from "./building-history";

export type Stop = { id: string; lat?: number; lng?: number; by?: string; finished?: boolean; address?: string; first?: boolean };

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
  // 🌅 28 Dec: a job he left without an after photo (first) goes before the others, nearest first among them.
  const byFirst = (a: Stop, b: Stop) => Number(Boolean(b.first)) - Number(Boolean(a.first));
  const byDue = (a: Stop, b: Stop) => byFirst(a, b) || due(a) - due(b) || a.id.localeCompare(b.id);
  if (!start) return [...[...open].sort(byDue), ...done];
  const left = open.filter(placed);
  const out: Stop[] = [];
  let at = start;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if ((byFirst(left[i], left[best]) || metersBetween(at, left[i]) - metersBetween(at, left[best])) < 0) best = i;
    const [next] = left.splice(best, 1);
    out.push(next);
    at = next;
  }
  const noPlace = open.filter((s) => !placed(s)).sort(byDue);
  return [...noPlace.filter((s) => s.first), ...out, ...noPlace.filter((s) => !s.first), ...done];
}

// 🏢 Idea (auto upgrade 22 Dec): two open jobs in the same building = one stop. Same street address (AVE = AVENUE) and,
// when both places are known, within 300 m (the same street name can be in two boroughs). A finished job stays alone.
export function sameBuilding(a: Stop, b: Stop) {
  const key = buildingKey(a.address || "");
  if (!/^\d/.test(key) || key !== buildingKey(b.address || "")) return false;
  if (placed(a) && placed(b)) return metersBetween(a, b) < 300;
  const town = (s: Stop) => String(s.address || "").toUpperCase().replace(/,\s*\d{5}$/, "").split(",").slice(1).join(",").trim();
  return !town(a) || !town(b) || town(a) === town(b);
}
// The list as stops: each job in its order, with the other open jobs of the same building right behind the first one.
export function groupStops(stops: Stop[]): Stop[][] {
  const out: Stop[][] = [];
  for (const s of stops) {
    const mate = s.finished ? undefined : out.find((g) => !g[0].finished && sameBuilding(g[0], s));
    if (mate) mate.push(s); else out.push([s]);
  }
  return out;
}

export function milesText(m: number) {
  const mi = m / 1609.34;
  return mi < 0.1 ? "here" : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}

// Google Maps directions through the open stops (the last one is the destination; at most 9 stops in between).
export function routeUrl(stops: Stop[]) {
  const where = groupStops(stops.filter((s) => !s.finished && (s.address || placed(s)))).map((g) => g[0]).slice(0, 10).map((s) => (s.address ? `${s.address.replace(/,\s*\d{5}$/, "")}, NY` : `${s.lat},${s.lng}`));
  if (!where.length) return "";
  const p = new URLSearchParams({ api: "1", destination: where[where.length - 1], travelmode: "driving" });
  if (where.length > 1) p.set("waypoints", where.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${p}`;
}
