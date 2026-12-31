// 📍 The smart bid pins (owner's pick, 30 Dec: pin 19 and pop-up B1). Which pin is shown in full (price, time, chance),
// which one shrinks to its job picture, and which ones share one "5 bids" box, so pins never sit on top of each other.
// The most urgent bids get their full pin first; no bid is ever left off the map. A full pin with no room straight above its
// building leans to the right or left (its point stays on the building): full = how many px it leans.
export type PinSpot = { id: string; x: number; y: number; rank: number; full: boolean; w: number };
export type PinGroup = { x: number; y: number; ids: string[] };
type Box = [number, number, number, number]; // left, top, right, bottom

const FULL_H = 70; // a full pin stands on its point
const MINI = 21;   // half of a small round pin, centred on its point
const hits = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Half the width and height of the "5 bids" box.
export const BOX_W = 42, BOX_H = 23;

export function pinLayout(spots: PinSpot[], width = 0, groupAt = 34): { full: Map<string, number>; groups: PinGroup[] } {
  const order = [...spots].sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));
  // Bids whose small pins would sit on each other share a box; a box that would sit on a pin or on another box takes it in too.
  let heaps = order.map((s) => ({ x: s.x, y: s.y, its: [s] }));
  const touch = (a: (typeof heaps)[number], b: (typeof heaps)[number]) => {
    if (a.its.length === 1 && b.its.length === 1) return Math.hypot(a.x - b.x, a.y - b.y) < groupAt;
    const half = (h: (typeof heaps)[number]) => (h.its.length > 1 ? [BOX_W, BOX_H] : [MINI - 4, MINI - 4]);
    const [aw, ah] = half(a), [bw, bh] = half(b);
    return Math.abs(a.x - b.x) < aw + bw && Math.abs(a.y - b.y) < ah + bh;
  };
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < heaps.length && !again; i++) for (let j = i + 1; j < heaps.length; j++) {
      if (!touch(heaps[i], heaps[j])) continue;
      const its = [...heaps[i].its, ...heaps[j].its];
      const mid = (k: "x" | "y") => its.reduce((t, o) => t + o[k], 0) / its.length;
      heaps = [...heaps.filter((_, n) => n !== i && n !== j), { x: mid("x"), y: mid("y"), its }];
      again = true;
      break;
    }
  }
  const byRank = (a: PinSpot, b: PinSpot) => a.rank - b.rank || a.id.localeCompare(b.id);
  const groups: PinGroup[] = heaps.filter((h) => h.its.length > 1).map((h) => ({ x: h.x, y: h.y, ids: h.its.sort(byRank).map((o) => o.id) }));
  const single = heaps.filter((h) => h.its.length === 1).map((h) => h.its[0]).sort(byRank);
  const mini = (s: PinSpot): Box => [s.x - MINI, s.y - MINI, s.x + MINI, s.y + MINI];
  const taken: Box[] = groups.map((g) => [g.x - BOX_W, g.y - BOX_H, g.x + BOX_W, g.y + BOX_H]);
  const full = new Map<string, number>();
  for (const s of single) {
    if (!s.full) continue;
    for (const lean of [0, 0.5, -0.5, 1, -1].map((k) => k * Math.round(s.w / 2 - 22))) {
      const box: Box = [s.x + lean - s.w / 2 - 2, s.y - FULL_H - 2, s.x + lean + s.w / 2 + 2, s.y + 2];
      if (width && s.x >= 0 && s.x <= width && (box[0] < 0 || box[2] > width)) continue; // never cut by the side of the phone
      if (taken.some((t) => hits(box, t)) || single.some((o) => o !== s && !full.has(o.id) && hits(box, mini(o)))) continue;
      full.set(s.id, lean);
      taken.push(box);
      break;
    }
  }
  return { full, groups };
}
