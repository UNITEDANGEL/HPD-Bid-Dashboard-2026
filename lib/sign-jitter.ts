// ✍️ A signature that looks signed by hand on each copy (owner, 10 Nov: "can you do placement a little different in every
// invoice and signature so they look real"): a small shift, tilt and size change per job and per page, the same every
// time that job's copy is made again (so a re-made copy matches the one sent before).
export type SignJitter = { dx: number; dy: number; rotate: number; scale: number; skew: number; stretch: number; ink: number };

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  // 3 Dec: a final mix (murmur3 fmix32). Without it, jobs whose numbers look alike got almost the same shift, which is
  // why the owner saw "the same signature on every affidavit".
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
// 0..1 from the hash, a different one per "slot".
const unit = (seed: string, slot: number) => (hash(`${slot}#${seed}#${slot * 7919}`) % 10007) / 10007;

export function signJitter(job: string, page: string): SignJitter {
  const seed = `${String(job || "").toUpperCase()}|${page}`;
  return {
    // 3 Dec (owner: "they look same on every affidavit ... there's such a big area to do the signature, a little bit
    // offset"): it now moves along the whole signing line (mostly to the right, never off the line's start), a clearly
    // different size and tilt, and a slightly lighter or darker ink, so no two affidavits look like the same stamp.
    dx: Math.round((unit(seed, 1) * 26 - 6) * 10) / 10,     // 6 pt left .. 20 pt right, along the line
    dy: Math.round((unit(seed, 2) * 8 - 4) * 10) / 10,      // ±4 pt up / down
    rotate: Math.round((unit(seed, 3) * 9 - 4.5) * 10) / 10, // ±4.5°
    // 17 Dec (owner: "zoom in and out a little bit, make a little bit bigger"): 98%-124%.
    scale: Math.round((0.98 + unit(seed, 4) * 0.26) * 100) / 100,
    ink: Math.round((0.84 + unit(seed, 7) * 0.16) * 100) / 100,  // 84%-100% ink (pen pressure)
    // The hand itself (10 Nov: "a small variation in the writing"): a slight slant and a little wider / narrower.
    skew: Math.round((unit(seed, 5) * 8 - 4) * 10) / 10,             // ±4° slant
    stretch: Math.round((0.92 + unit(seed, 6) * 0.16) * 100) / 100,  // 92%-108% width
  };
}
