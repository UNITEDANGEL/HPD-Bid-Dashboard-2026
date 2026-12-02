// ✍️ A signature that looks signed by hand on each copy (owner, 10 Nov: "can you do placement a little different in every
// invoice and signature so they look real"): a small shift, tilt and size change per job and per page, the same every
// time that job's copy is made again (so a re-made copy matches the one sent before).
export type SignJitter = { dx: number; dy: number; rotate: number; scale: number; skew: number; stretch: number };

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// 0..1 from the hash, a different one per "slot".
const unit = (seed: string, slot: number) => (hash(`${slot}#${seed}#${slot * 7919}`) % 10007) / 10007;

export function signJitter(job: string, page: string): SignJitter {
  const seed = `${String(job || "").toUpperCase()}|${page}`;
  return {
    // 2 Dec (owner: "a little bit more offset, look natural every time"): a bit wider than before, still on the line.
    dx: Math.round((unit(seed, 1) * 16 - 8) * 10) / 10,     // ±8 pt left / right
    dy: Math.round((unit(seed, 2) * 8 - 4) * 10) / 10,      // ±4 pt up / down
    rotate: Math.round((unit(seed, 3) * 7 - 3.5) * 10) / 10, // ±3.5°
    scale: Math.round((0.9 + unit(seed, 4) * 0.18) * 100) / 100, // 90%-108%
    // The hand itself (10 Nov: "a small variation in the writing"): a slight slant and a little wider / narrower.
    skew: Math.round((unit(seed, 5) * 8 - 4) * 10) / 10,             // ±4° slant
    stretch: Math.round((0.92 + unit(seed, 6) * 0.16) * 100) / 100,  // 92%-108% width
  };
}
