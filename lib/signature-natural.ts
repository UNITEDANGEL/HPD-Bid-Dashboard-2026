// ✍️ 17 Dec (owner: "my signature, you should be able to make it zoom in and out a little bit, make a little bit bigger,
// make it feel more natural. It doesn't have to look exactly the same ... looks more natural, like a copy"): the saved
// signature redrawn per job like a real pen copied on paper: the line wobbles a hair, the ink is heavier in some places
// and lighter in others (pen pressure), and the edge is a little soft like a scan. The same job always gets the same
// look (a copy made again matches the one sent), a different job gets a different one. Browser only (canvas).

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

// Smooth 2-D value noise on a small grid (0..1).
function noiseField(rand: () => number, w: number, h: number, cell: number) {
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
  const g = Array.from({ length: gw * gh }, rand);
  const s = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = s(gx - x0), fy = s(gy - y0);
    const v = (i: number, j: number) => g[(j % gh) * gw + (i % gw)];
    const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * fx;
    const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
}

export type NaturalLook = { wave: number; pressure: number; soft: number };

export function naturalLook(seed: string): NaturalLook {
  const r = seeded(`look|${seed.toUpperCase()}`);
  return { wave: 0.6 + r() * 1.0, pressure: 0.14 + r() * 0.14, soft: 0.25 + r() * 0.3 };
}

export async function naturalSignature(dataUrl: string, seed: string): Promise<string> {
  if (typeof document === "undefined" || !/^data:image\//.test(dataUrl)) return dataUrl;
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return dataUrl;
    const look = naturalLook(seed);
    const rand = seeded(`ink|${seed.toUpperCase()}`);
    const pad = 4;
    const c = document.createElement("canvas");
    c.width = w + pad * 2; c.height = h + pad * 2;
    const g = c.getContext("2d");
    if (!g) return dataUrl;
    // 1. The hand wobbles: each thin band of rows shifts sideways a hair along a slow wave.
    const amp = (look.wave * w) / 400, freq = (1.2 + rand() * 1.8) / h, phase = rand() * Math.PI * 2;
    g.filter = `blur(${look.soft.toFixed(2)}px)`; // 3. a soft scanned edge
    for (let y = 0; y < h; y += 2) {
      const dx = Math.sin(y * freq * Math.PI * 2 + phase) * amp;
      g.drawImage(img, 0, y, w, 2, pad + dx, pad + y, w, 2);
    }
    g.filter = "none";
    // 2. Pen pressure: the ink is a little heavier here, lighter there.
    const data = g.getImageData(0, 0, c.width, c.height);
    const n = noiseField(rand, c.width, c.height, Math.max(8, Math.round(w / 18)));
    const px = data.data;
    for (let y = 0; y < c.height; y += 1) {
      for (let x = 0; x < c.width; x += 1) {
        const i = (y * c.width + x) * 4;
        if (!px[i + 3]) continue;
        const k = 1 - look.pressure * (1 - n(x, y)); // 72%..100% ink, never faded
        px[i + 3] = Math.max(0, Math.min(255, Math.round(px[i + 3] * k)));
      }
    }
    g.putImageData(data, 0, 0);
    // 4. Trim the empty edges (17 Dec): the ink itself fills the signature line, not a box of blank paper around it.
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y += 1) {
      for (let x = 0; x < c.width; x += 1) {
        const i = (y * c.width + x) * 4;
        if (px[i + 3] < 40 || (px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225)) continue; // see-through or paper white
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 > x0 + 4 && y1 > y0 + 4 && (x1 - x0 < c.width - 6 || y1 - y0 < c.height - 6)) {
      const m = 3, cx = Math.max(0, x0 - m), cy = Math.max(0, y0 - m), cw = Math.min(c.width, x1 + m + 1) - cx, ch = Math.min(c.height, y1 + m + 1) - cy;
      const t = document.createElement("canvas");
      t.width = cw; t.height = ch;
      t.getContext("2d")?.drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
      return t.toDataURL("image/png");
    }
    return c.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}
