// 📍 Where the bid pins go (owner, 31 Dec: "one bid at a time", pins that show the job and how much it is worth). Each bid is a small
// card (picture, job, price) on its building, moved just enough that no card covers another one, a button or goes under the bar.
// A building that is off the screen (you zoomed in or moved the map) keeps its card on it.
export type Card = { id: string; x: number; y: number; w: number; h: number; fixed?: boolean };
export type Box = [number, number, number, number]; // left, top, right, bottom
// loose = you zoomed or moved the map by hand: the edges and the buttons push nothing, each card stays with its building.
// The map in sight, the buttons on it; quick = while the map is moving, going on from where the cards are (from).
export type CardRoom = { free: Box; keep?: Box[]; quick?: boolean; loose?: boolean; from?: Map<string, [number, number]> };

const GAP = 4;

export function cardLayout(cards: Card[], { free, keep = [], quick = false, loose = false, from }: CardRoom): { move: Map<string, [number, number]>; touching: number; far: number } {
  // While the map moves they only keep off each other: the bar or the list slides over them, it never pushes them into a heap.
  const [left, top, right] = loose ? [-Infinity, -Infinity, Infinity] : free, bottom = quick || loose ? Infinity : free[3];
  const inSight = (c: Card) => c.x >= left && c.x <= right && c.y >= top && c.y <= bottom;
  const all = cards.map((c) => ({ c, x: c.x, y: c.y, w: c.w + GAP, h: c.h + GAP, still: !!c.fixed || (!quick && !inSight(c)) }));
  const walls = (quick || loose ? [] : keep).map(([a, b, c, d]) => ({ x: (a + c) / 2, y: (b + d) / 2, w: c - a + GAP, h: d - b + GAP, side: (a + c) / 2 > (left + right) / 2 ? -1 : 1 }));
  type P = (typeof all)[number];
  const over = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => [(a.w + b.w) / 2 - Math.abs(a.x - b.x), (a.h + b.h) / 2 - Math.abs(a.y - b.y)];
  const push = (a: P, b: P, k: number) => {
    const [ox, oy] = over(a, b);
    if (ox <= 0 || oy <= 0 || (a.still && b.still)) return;
    const part = a.still || b.still ? 0.5 : 0.25;
    const sideways = ox < oy * k, d = (sideways ? (a.x < b.x ? -ox : ox) : a.y < b.y ? -oy : oy) * part;
    if (!a.still) { if (sideways) a.x += d; else a.y += d; }
    if (!b.still) { if (sideways) b.x -= d; else b.y -= d; }
  };
  let best: { score: number; touching: number; far: number; at: [number, number][] } | null = null;
  // Several ways to push them apart; the one with nothing touching and the shortest moves stays.
  for (const m of quick ? [2] : [1, 2, 3]) for (const k of quick ? [2.5] : [1, 2.5, 5]) {
    for (const p of all) { const f = (quick && !p.still && from?.get(p.c.id)) || [0, 0]; p.x = p.c.x + f[0]; p.y = p.c.y + f[1]; }
    for (let n = 0; n < (quick ? 140 : 450); n++) {
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) push(all[i], all[j], n % m ? 1 : k);
      for (const p of all) {
        if (p.still) continue;
        // Off a button: toward the middle of the map, where there is room, unless a small step up or down does it.
        for (const w of walls) { const [ox, oy] = over(p, w); if (ox > 0 && oy > 0) { if (oy < 10) p.y += p.y < w.y ? -oy : oy; else p.x = w.x + (w.side * (p.w + w.w)) / 2; } }
        p.x = Math.min(right - p.w / 2, Math.max(left + p.w / 2, p.x));
        p.y = Math.min(bottom - p.h / 2, Math.max(top + p.h / 2, p.y));
      }
    }
    // Back home (owner, 31 Dec: "some show out of place when I zoom"): each card goes back toward its building as far as there is
    // room now, the farthest first, so a push that is not needed any more never leaves it standing somewhere else.
    const hits = (p: P, x: number, y: number) => {
      const at = { x, y, w: p.w, h: p.h }; let n = 0;
      for (const q of all) if (q !== p) { const [ox, oy] = over(at, q); if (ox > 0.5 && oy > 0.5) n++; }
      for (const w of walls) { const [ox, oy] = over(at, w); if (ox > 0.5 && oy > 0.5) n++; }
      if (x < left + p.w / 2 - 0.5 || x > right - p.w / 2 + 0.5 || y < top + p.h / 2 - 0.5 || y > bottom - p.h / 2 + 0.5) n++;
      return n;
    };
    const away = (p: P) => Math.hypot(p.x - p.c.x, p.y - p.c.y);
    for (let n = 0; n < (quick ? 4 : 14); n++) {
      let better = false;
      for (const p of [...all].sort((a, b) => away(b) - away(a))) {
        const dx = p.x - p.c.x, dy = p.y - p.c.y, was = Math.hypot(dx, dy);
        if (p.still || was < 1) continue;
        const now = hits(p, p.x, p.y);
        let to: [number, number] | null = null, least = was - 0.5;
        for (const f of [0, 0.25, 0.5, 0.75, 0.9]) for (const [x, y] of [[dx * f, dy * f], [dx * f, dy], [dx, dy * f]]) {
          const d = Math.hypot(x, y);
          if (d < least && hits(p, p.c.x + x, p.c.y + y) <= now) { least = d; to = [x, y]; }
        }
        if (to) { p.x = p.c.x + to[0]; p.y = p.c.y + to[1]; better = true; }
      }
      if (!better) break;
    }
    let touching = 0;
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) { const [ox, oy] = over(all[i], all[j]); if (ox > GAP - 1 && oy > GAP - 1 && !(all[i].still && all[j].still)) touching++; }
      if (!all[i].still) for (const w of walls) { const [ox, oy] = over(all[i], w); if (ox > GAP - 1 && oy > GAP - 1) touching++; }
    }
    const moved = all.map((p) => Math.hypot(p.x - p.c.x, p.y - p.c.y));
    const score = touching * 1000 + moved.reduce((t, d) => t + d, 0) / Math.max(1, all.length);
    if (!best || score < best.score) best = { score, touching, far: Math.max(0, ...moved), at: all.map((p) => [p.x - p.c.x, p.y - p.c.y]) };
  }
  return { move: new Map(cards.map((c, i) => [c.id, best!.at[i]])), touching: best!.touching, far: best!.far };
}
