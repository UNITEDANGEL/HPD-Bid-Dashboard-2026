// 🌓 Finds text you can't read: dark on dark or light on light (owner, 17 Dec: "make sure nothing like that happens in the
// app ever again"). Runs inside the page: page.evaluate(contrastScan, rootSelector) → [{ text, color, bg, ratio, where }].
// The background is the first painted one going up (a gradient counts by its first color, see-through ones are blended).
export function contrastScan(root = "body", min = 3) {
  const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const layers = [];
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const st = getComputedStyle(p);
      let c = parse(st.backgroundColor);
      if ((!c || c.a === 0) && st.backgroundImage && st.backgroundImage !== "none" && !/url\(/.test(st.backgroundImage)) c = parse(st.backgroundImage);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 0.95) break; }
    }
    let out = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i -= 1) out = mix(layers[i], out);
    return out;
  };
  const top = document.querySelector(root);
  if (!top) return [];
  const bad = [];
  const seen = new Set();
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent.trim();
    if (text.length < 2 || !/[A-Za-z0-9]/.test(text)) continue;
    const el = n.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || Number(st.opacity) < 0.3) continue;
    if (el.closest("svg, canvas, .leaflet-tile-pane, .leaflet-marker-pane, [aria-hidden='true']")) continue;
    const fg = parse(st.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const f = mix(fg, bg);
    const L1 = lum(f), L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    if (ratio < min) bad.push({ text: text.slice(0, 40), color: st.color, bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`, ratio: Math.round(ratio * 100) / 100, where: `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0] || ""} < ${String(el.parentElement?.className || "").split(" ")[0]}` });
  }
  return bad;
}
