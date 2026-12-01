// 📄 Best photos for the AFFIDAVIT (owner, 30 Nov: "build all 5", idea 1: "worker photos straight into the AFFIDAVIT
// package: pick best before/after per room, 👍 first"). The package keeps its photos room by room (Before, then After),
// with the ones you marked 👍 Good photo first in each room. "Only 👍" (set per job in 👁 See) leaves out the other photos
// of a room where you picked at least one 👍; a room with no 👍 keeps all of its photos, and videos are never left out.
// The 👍 marks are kept on this device by the photo's taken time (the same key the job card uses for worker photos).

const iso = (t?: string) => { const n = Date.parse(String(t || "")); return Number.isFinite(n) ? new Date(n).toISOString() : ""; };
const goodKey = (job: string) => `hpd-good-${String(job || "").trim().toUpperCase()}`;
const onlyKey = (job: string) => `hpd-only-good-${String(job || "").trim().toUpperCase()}`;

export function readGood(job: string): Set<string> {
  try { const a = JSON.parse(localStorage.getItem(goodKey(job)) || "[]"); return new Set(Array.isArray(a) ? a.map(String) : []); } catch { return new Set(); }
}
export function saveGood(job: string, taken: string | undefined, ok: boolean) {
  const t = iso(taken);
  if (!t) return;
  const s = readGood(job);
  if (ok) s.add(t); else s.delete(t);
  try { localStorage.setItem(goodKey(job), JSON.stringify([...s].slice(-500))); } catch { /* private mode */ }
}
// The worker files list (from Drive) is the truth: every 👍 there is copied here, so another phone knows too.
export function syncGood(job: string, files: { taken?: string; ok?: boolean }[]) {
  const s = new Set<string>();
  for (const f of files) { const t = iso(f.taken); if (t && f.ok) s.add(t); }
  try { localStorage.setItem(goodKey(job), JSON.stringify([...s])); } catch { /* private mode */ }
}
export function readOnlyGood(job: string): boolean {
  try { return localStorage.getItem(onlyKey(job)) === "1"; } catch { return false; }
}
export function saveOnlyGood(job: string, on: boolean) {
  try { if (on) localStorage.setItem(onlyKey(job), "1"); else localStorage.removeItem(onlyKey(job)); } catch { /* private mode */ }
}

// "KITCHEN · Apt 3B" → "kitchen" (the worker's room is printed first on the photo's LOCATION).
export function roomOf(location?: string): string {
  return String(location || "").split(" · ")[0].trim().toLowerCase();
}

type Row = { kind: string; mediaType: string; capturedAt: string; location?: string; id?: string };
// 🔢 1 Dec: when you numbered the photos (👁 See), your numbers decide the order on each side.
export function bestPhotos<T extends Row>(rows: T[], good: Set<string>, onlyGood = false, order: { before?: string[]; after?: string[] } = {}): T[] {
  const picked0 = (r: Row) => { const o = (r.kind === "after" ? order.after : r.kind === "before" ? order.before : null) || []; const i = o.indexOf(String(r.id ?? "")); return i < 0 ? Infinity : i; };
  const side = (k: string) => (k === "before" ? 0 : k === "after" ? 1 : 2);
  const rooms: string[] = [];
  for (const r of [...rows].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))) { const k = roomOf(r.location); if (!rooms.includes(k)) rooms.push(k); }
  const isGood = (r: Row) => r.mediaType === "image" && good.has(iso(r.capturedAt));
  const picked = new Set(rows.filter(isGood).map((r) => `${r.kind}|${roomOf(r.location)}`));
  return rows
    .filter((r) => !onlyGood || r.mediaType !== "image" || isGood(r) || !picked.has(`${r.kind}|${roomOf(r.location)}`))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => side(a.r.kind) - side(b.r.kind)
      || (picked0(a.r) === picked0(b.r) ? 0 : picked0(a.r) - picked0(b.r))
      || rooms.indexOf(roomOf(a.r.location)) - rooms.indexOf(roomOf(b.r.location))
      || Number(isGood(b.r)) - Number(isGood(a.r))
      || a.r.capturedAt.localeCompare(b.r.capturedAt) || a.i - b.i)
    .map((x) => x.r);
}
