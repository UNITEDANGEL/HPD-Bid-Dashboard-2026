// 🌅 28 Dec (auto upgrade, "Missing photos first on his job list"): the job page keeps, on his phone, the places he left
// without an AFTER photo when he clocked out. From the next day (New York) the job sits on top of "All my jobs" with a red
// tag, until the photos are in, he clocks back in, or the job is finished. Place names only, never tenant data.
const KEY = "hpd-worker-left";
type Left = Record<string, { at: string; places: string[] }>;
const day = (t: string | number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));

export function readLeft(): Left {
  try { const m = JSON.parse(localStorage.getItem(KEY) || "{}"); return m && typeof m === "object" && !Array.isArray(m) ? m : {}; } catch { return {}; }
}
export function keepLeft(id: string, at: string, places: string[]) {
  const m = readLeft();
  if (!places.length && !m[id]) return;
  if (places.length) m[id] = { at, places }; else delete m[id];
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode */ }
}
// The places to name on the list: only when he left on an earlier day.
export function leftPlaces(m: Left, id: string, now: number = Date.now()): string[] {
  const x = m[id];
  if (!x || !Array.isArray(x.places) || !Number.isFinite(Date.parse(x.at)) || day(x.at) >= day(now)) return [];
  return x.places.map(String).filter(Boolean);
}
