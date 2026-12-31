// 📍 The bid pins (owner's picks: smart pin 19 on 30 Dec; 31 Dec: "I don't like the bids are cluttered together", every bid by
// itself, no boxes). First every bid gets its own small round picture: on its building, or moved just enough not to touch another
// one. Then, where there is room, a pin grows: a slim tag with the price, then a full pin (price, time, chance), most urgent first.
// A pin with no room straight above its point leans right or left: full / slim = how many px it leans.
export type PinSpot = { id: string; x: number; y: number; rank: number; full: boolean; w: number; slimW?: number };
export type Box = [number, number, number, number]; // left, top, right, bottom
export type PinRoom = { free?: Box; keep?: Box[]; tags?: boolean }; // the part of the map in sight, buttons on it, prices on the pins or not

const FULL_H = 70; // a full pin stands on its point
const SLIM_H = 48; // a slim tag, on its point too
const SIZES = [21, 17, 14, 11]; // half of a small round pin, centred on its point: the biggest that fits
const NEAR = 40; // a smaller pin is better than one moved farther than this
const hits = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const byRank = (a: PinSpot, b: PinSpot) => a.rank - b.rank || a.id.localeCompare(b.id);

// Each pin at the free place nearest its building. The picked one (rank below 0) stays exactly on it.
function spread(spots: PinSpot[], r: number, free: Box | undefined, keep: Box[]) {
  const tryOrder = (order: PinSpot[]) => {
    const at = new Map<string, [number, number]>();
    let far = 0;
    for (const s of order) {
      const seen = free && s.x >= free[0] && s.x <= free[2] && s.y >= free[1] && s.y <= free[3];
      const ok = (x: number, y: number) => {
        if (seen && (x - r < free[0] || x + r > free[2] || y - r < free[1] || y + r > free[3] || keep.some((k) => hits([x - r, y - r, x + r, y + r], k)))) return false;
        for (const [ax, ay] of at.values()) if (Math.hypot(ax - x, ay - y) < 2 * r + 4) return false;
        return true;
      };
      let spot: [number, number] = [s.x, s.y];
      if (s.rank >= 0 && !ok(s.x, s.y)) {
        let found = false;
        search: for (let d = 3; d < 420; d += 3) for (let i = 0, n = Math.max(8, Math.round(d / 1.5)); i < n; i++) {
          const a = (i / n) * 2 * Math.PI, x = s.x + d * Math.cos(a), y = s.y + d * Math.sin(a);
          if (ok(x, y)) { spot = [x, y]; far = far >= 9999 ? far : Math.max(far, d); found = true; break search; }
        }
        if (!found) far += 9999; // no room at this size: a smaller one
      }
      at.set(s.id, spot);
    }
    return { at, far };
  };
  const first = spots.filter((s) => s.rank < 0), rest = spots.filter((s) => s.rank >= 0).sort(byRank);
  const a = tryOrder([...first, ...rest]), b = tryOrder([...first, ...[...rest].sort((p, q) => p.y - q.y || p.id.localeCompare(q.id))]);
  return b.far < a.far ? b : a;
}

export function pinLayout(spots: PinSpot[], width = 0, { free, keep = [], tags = true }: PinRoom = {}): { full: Map<string, number>; slim: Map<string, number>; move: Map<string, [number, number]>; r: number } {
  let r = SIZES[0], best = spread(spots, r, free, keep);
  for (const next of SIZES.slice(1)) {
    if (best.far <= NEAR) break;
    const got = spread(spots, next, free, keep);
    if (got.far < best.far) { best = got; r = next; }
  }
  const move = new Map<string, [number, number]>(spots.map((s) => { const [x, y] = best.at.get(s.id)!; return [s.id, [Math.round(x - s.x), Math.round(y - s.y)]]; }));
  const single = spots.map((s) => ({ ...s, x: s.x + move.get(s.id)![0], y: s.y + move.get(s.id)![1] })).sort(byRank);
  const mini = (s: PinSpot): Box => [s.x - r, s.y - r, s.x + r, s.y + r];
  const full = new Map<string, number>(), slim = new Map<string, number>();
  const placed = new Map<string, Box>(); // the pins that grew already
  // Straight up first; the other two ways to try lean as far as they can, to leave room for a neighbor.
  const LEANS = [[0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1], [1, -1, 0.75, -0.75, 0.5, -0.5, 0.25, -0.25, 0], [-1, 1, -0.75, 0.75, -0.5, 0.5, -0.25, 0.25, 0]];
  const place = (s: PinSpot, w: number, h: number, into: Map<string, number>, way = 0) => {
    for (const lean of LEANS[way].map((k) => Math.round(k * (w / 2 - 22)))) {
      const box: Box = [s.x + lean - w / 2 - 2, s.y - h - 1, s.x + lean + w / 2 + 2, s.y];
      if (width && s.x >= 0 && s.x <= width && (box[0] < 0 || box[2] > width)) continue; // never cut by the side of the phone
      if (single.some((o) => o.id !== s.id && hits(box, placed.get(o.id) || mini(o)))) continue;
      into.set(s.id, lean);
      placed.set(s.id, box);
      return;
    }
  };
  if (tags) {
    // One left without a tag because a neighbor took its spot: it goes first and all are placed again; the best try stays.
    let turn = single.filter((s) => s.slimW), top: { slim: [string, number][]; at: [string, Box][] } = { slim: [], at: [] };
    for (let tries = 0; tries < 18; tries++) {
      slim.clear(); placed.clear();
      for (const s of turn) place(s, s.slimW!, SLIM_H, slim, tries % 3);
      if (slim.size > top.slim.length) top = { slim: [...slim], at: [...placed] };
      const out = turn.filter((s) => !slim.has(s.id));
      if (!out.length) break;
      turn = [...out, ...turn.filter((s) => slim.has(s.id))];
    }
    slim.clear(); placed.clear();
    top.slim.forEach(([id, lean]) => slim.set(id, lean));
    top.at.forEach(([id, box]) => placed.set(id, box));
  }
  for (const s of single) if (s.full && (tags || s.rank < 0)) { place(s, s.w, FULL_H, full); if (full.has(s.id)) slim.delete(s.id); }
  if (tags) for (const s of single) if (s.slimW && !full.has(s.id) && !slim.has(s.id)) place(s, s.slimW, SLIM_H, slim);
  return { full, slim, move, r };
}
