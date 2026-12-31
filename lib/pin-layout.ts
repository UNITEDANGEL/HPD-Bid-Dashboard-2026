// 📍 The smart bid pins (owner's pick, 30 Dec: pin 19 and pop-up B1). Which pin is shown in full (price, time, chance),
// which one shrinks to its job picture, and which ones share one "5 bids" box, so pins never sit on top of each other.
// The most urgent bids get their full pin first; no bid is ever left off the map. A full pin with no room straight above its
// building leans to the right or left (its point stays on the building): full = how many px it leans. No room for a full one: a slim
// tag with the picture and the price (owner, 31 Dec: "I need all data such as price, do not clutter them"), slimW wide.
export type PinSpot = { id: string; x: number; y: number; rank: number; full: boolean; w: number; slimW?: number };
export type PinGroup = { x: number; y: number; ids: string[] };
type Box = [number, number, number, number]; // left, top, right, bottom

const FULL_H = 70; // a full pin stands on its point
const SLIM_H = 48; // a slim tag, on its point too
const MINI = 21;   // half of a small round pin, centred on its point
const hits = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// Half the width and height of the "5 bids" box.
export const BOX_W = 70, BOX_H = 26;

export function pinLayout(spots: PinSpot[], width = 0, groupAt = 46): { full: Map<string, number>; slim: Map<string, number>; groups: PinGroup[] } {
  const inside = (x: number) => (width > 2 * BOX_W + 8 && x >= 0 && x <= width ? Math.max(BOX_W + 4, Math.min(width - BOX_W - 4, x)) : x); // a box is never cut by the side of the phone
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
      heaps = [...heaps.filter((_, n) => n !== i && n !== j), { x: inside(mid("x")), y: mid("y"), its }];
      again = true;
      break;
    }
  }
  const byRank = (a: PinSpot, b: PinSpot) => a.rank - b.rank || a.id.localeCompare(b.id);
  const groups: PinGroup[] = heaps.filter((h) => h.its.length > 1).map((h) => ({ x: h.x, y: h.y, ids: h.its.sort(byRank).map((o) => o.id) }));
  const single = heaps.filter((h) => h.its.length === 1).map((h) => h.its[0]).sort(byRank);
  const mini = (s: PinSpot): Box => [s.x - MINI, s.y - MINI, s.x + MINI, s.y + MINI];
  const taken: Box[] = groups.map((g) => [g.x - BOX_W, g.y - BOX_H, g.x + BOX_W, g.y + BOX_H]);
  const full = new Map<string, number>(), slim = new Map<string, number>();
  const spots1 = new Map<string, Box>(); // the pins already placed
  // Straight up first; the other two ways to try lean as far as they can, to leave room for a neighbor.
  const LEANS = [[0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1], [1, -1, 0.75, -0.75, 0.5, -0.5, 0.25, -0.25, 0], [-1, 1, -0.75, 0.75, -0.5, 0.5, -0.25, 0.25, 0]];
  const place = (s: PinSpot, w: number, h: number, into: Map<string, number>, way = 0) => {
    for (const lean of LEANS[way].map((k) => Math.round(k * (w / 2 - 22)))) {
      const box: Box = [s.x + lean - w / 2 - 2, s.y - h - 1, s.x + lean + w / 2 + 2, s.y];
      if (width && s.x >= 0 && s.x <= width && (box[0] < 0 || box[2] > width)) continue; // never cut by the side of the phone
      if (taken.some((t) => hits(box, t)) || single.some((o) => o !== s && hits(box, spots1.get(o.id) || mini(o)))) continue;
      into.set(s.id, lean);
      spots1.set(s.id, box);
      return;
    }
  };
  // Every bid gets its price first (a slim tag); then, the most urgent first, a pin grows to a full one where there is room.
  // One left without a tag because a neighbor took its spot: it goes first and all are placed again; the best try stays.
  let turn = single.filter((s) => s.slimW), best: { slim: [string, number][]; at: [string, Box][] } = { slim: [], at: [] };
  for (let tries = 0; tries < 18; tries++) {
    slim.clear(); spots1.clear();
    for (const s of turn) place(s, s.slimW!, SLIM_H, slim, tries % 3);
    if (slim.size > best.slim.length) best = { slim: [...slim], at: [...spots1] };
    const out = turn.filter((s) => !slim.has(s.id));
    if (!out.length) break;
    turn = [...out, ...turn.filter((s) => slim.has(s.id))];
  }
  slim.clear(); spots1.clear();
  best.slim.forEach(([id, lean]) => slim.set(id, lean));
  best.at.forEach(([id, box]) => spots1.set(id, box));
  for (const s of single) if (s.full) { place(s, s.w, FULL_H, full); if (full.has(s.id)) slim.delete(s.id); }
  for (const s of single) if (s.slimW && !full.has(s.id) && !slim.has(s.id)) place(s, s.slimW, SLIM_H, slim);
  return { full, slim, groups };
}
