// 🔢 Your photo order (owner, 1 Dec: "if I upload from the phone, I want it to display the before and after; let me pick
// in the app, like picture number one, number two"). In 👁 See, each Before / After photo has its number; you move it
// up or down. Pair 1 is Before #1 with After #1, and the AFFIDAVIT package keeps your numbers. Kept on this phone per job.
export type Side = "before" | "after";
const k = (job: string, side: Side) => `hpd-photo-order-${String(job || "").trim().toUpperCase()}-${side}`;

export function readOrder(job: string, side: Side): string[] {
  try { const a = JSON.parse(localStorage.getItem(k(job, side)) || "[]"); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
}
export function saveOrder(job: string, side: Side, ids: string[]) {
  try { localStorage.setItem(k(job, side), JSON.stringify(ids.slice(0, 300))); } catch { /* private mode */ }
}
// Picked ones in your order first, then the rest by the time taken.
export function inOrder<T extends { id: string; capturedAt?: string }>(items: T[], order: string[]): T[] {
  const at = (x: T) => { const i = order.indexOf(x.id); return i < 0 ? Infinity : i; };
  return [...items].sort((a, b) => at(a) - at(b) || String(a.capturedAt || "").localeCompare(String(b.capturedAt || "")));
}
// Move one photo up (-1) or down (+1): returns the new full order of these items.
export function moveTo<T extends { id: string; capturedAt?: string }>(items: T[], order: string[], id: string, step: number): string[] {
  const ids = inOrder(items, order).map((x) => x.id);
  const i = ids.indexOf(id), j = i + step;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}
