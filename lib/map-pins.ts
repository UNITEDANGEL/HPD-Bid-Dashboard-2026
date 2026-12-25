// 📍 22 Dec (owner picked style 5, "Big number", from the pictures): the days late or left are the pin itself, the color says
// how bad it is, and when you zoom out close jobs join into one bubble with a count.
import { tradeOf } from "./bid-stats";

export type PinTone = "late" | "overdue" | "soon" | "ok";
export const TONE_COLOR: Record<PinTone, string> = { late: "#dc2626", overdue: "#ea580c", soon: "#facc15", ok: "#2563eb" };

// days: + = late, 0 = today, - = days left. Red over 30 days late, orange late, yellow due within a week, blue on time.
export function pinTone(days: number): PinTone {
  return days > 30 ? "late" : days > 0 ? "overdue" : days >= -7 ? "soon" : "ok";
}

export function pinNumber(days: number): [big: string, small: string] {
  return days === 0 ? ["DUE", "TODAY"] : [String(Math.abs(days)), days > 0 ? "LATE" : "LEFT"];
}

const LINE = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
// 25 Dec (owner picked G, "Dark tile"): drawn tool icons instead of phone emojis (floors was a brown square, paint an artist's palette).
const TRADE_ICON: Record<string, string> = {
"Doors & locks":`<path d="M6 21V3.500h12V21M3.500 21h17" ${LINE}/><circle cx="14.500" cy="12.500" r="1.700" fill="currentColor"/>`,
"Windows & glass":`<rect x="4" y="3.500" width="16" height="17" rx="1" ${LINE}/><path d="M12 3.500v17M4 12h16" ${LINE}/>`,
"Leaks, plaster & paint":`<rect x="3" y="3" width="15" height="6.500" rx="1.500" fill="currentColor"/><path d="M18 6.200h3v6h-9.500v3" ${LINE}/><rect x="9.700" y="14.500" width="3.600" height="7.500" rx="1.200" fill="currentColor"/>`,
"Floors & tile":`<g fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/></g><rect x="14" y="4" width="6" height="6" rx=".5" ${LINE}/><rect x="4" y="14" width="6" height="6" rx=".5" ${LINE}/>`,
"Plumbing":`<path d="M3 8h9a6 6 0 0 1 6 6v.500h-5V14a1.500 1.500 0 0 0-1.500-1.500H3z" fill="currentColor"/><path d="M8 7V3.500M4.500 3.500h7" ${LINE}/><path d="M15.500 16.500c1.300 1.800 2 2.700 2 3.600a2 2 0 0 1-4 0c0-.9.700-1.800 2-3.600z" fill="currentColor"/>`,
"Electrical & detectors":`<path d="M13.500 2L4.500 13.500h6L9.500 22l9.500-12h-6.500z" fill="currentColor"/>`,
"Outside: fire escape, masonry, roof":`<g fill="currentColor"><rect x="2.500" y="4" width="11" height="4.600" rx=".8"/><rect x="15" y="4" width="6.500" height="4.600" rx=".8"/><rect x="2.500" y="10" width="6.500" height="4.600" rx=".8"/><rect x="10.500" y="10" width="11" height="4.600" rx=".8"/><rect x="2.500" y="16" width="11" height="4.600" rx=".8"/><rect x="15" y="16" width="6.500" height="4.600" rx=".8"/></g>`,
"Mixed / several trades":`<path d="M3 5.500l3-3 4.500 1-.500 3L20.500 17a2.300 2.300 0 0 1-3.300 3.300L6.700 9.800l-2.700.700z" fill="currentColor"/><path d="M20.500 5.500a4.500 4.500 0 0 1-5.700 4.300M18.500 3.500a4.500 4.500 0 0 0-4.300 5.700M10 14l-6 6" ${LINE} style="stroke-width:3"/>`,
"Lead abatement (DELEAD)":`<path d="M12 3L22 20.500H2z" ${LINE}/><path d="M12 9.500v5" ${LINE}/><circle cx="12" cy="17.500" r="1.400" fill="currentColor"/>`,
Other:`<path d="M20.500 6.500a5 5 0 0 1-6.700 5.400L7 18.900a2.200 2.200 0 0 1-3.100-3.100l7-6.800A5 5 0 0 1 16.500 2.500l-2.700 3 .7 3 3 .700z" fill="currentColor"/>`,
  "AEP program": `<path d="M5 21V3.500h14V21M3 21h18" ${LINE}/><path d="M9 8h1.500M13.500 8H15M9 12h1.500M13.500 12H15M12 21v-4" ${LINE}/>`,
};

// The kind of work as an icon, so you know what tools to bring; a wrench when HPD's words don't say. Remembered per text: the map
// redraws on every move.
const iconOf = new Map<string, string>();
export function tradeIcon(description: string): string {
  const key = description.trim();
  if (!key) return TRADE_ICON.Other;
  let icon = iconOf.get(key);
  if (!icon) iconOf.set(key, (icon = TRADE_ICON[tradeOf(key)] || TRADE_ICON.Other));
  return icon;
}

export type BubbleSpot = { id: string; x: number; y: number; days: number | null };
export type Bubble = { x: number; y: number; ids: string[]; size: number; tones: Record<PinTone, number> };

export const bubbleSize = (n: number) => 38 + Math.min(18, n);

// Jobs within `reach` px of each other join; a group of 3 or more is a bubble (2 stay as pins). Bubbles that would touch
// merge, and a lone job under a bubble joins it, so nothing sits on top of anything.
export function mapBubbles(spots: BubbleSpot[], reach = 40): Bubble[] {
  type G = { x: number; y: number; m: BubbleSpot[] };
  const join = (a: G, b: G): G => {
    const n = a.m.length + b.m.length;
    return { x: (a.x * a.m.length + b.x * b.m.length) / n, y: (a.y * a.m.length + b.y * b.m.length) / n, m: [...a.m, ...b.m] };
  };
  const groups: G[] = [];
  for (const s of spots) {
    const one: G = { x: s.x, y: s.y, m: [s] };
    let best = -1, near = reach;
    groups.forEach((g, i) => { const d = Math.hypot(g.x - s.x, g.y - s.y); if (d < near) { near = d; best = i; } });
    if (best < 0) groups.push(one); else groups[best] = join(groups[best], one);
  }
  const room = (g: G) => (g.m.length >= 3 ? bubbleSize(g.m.length) / 2 : 12);
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < groups.length && !again; i++) for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i], b = groups[j];
      if (a.m.length < 3 && b.m.length < 3) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) >= room(a) + room(b) + 4) continue;
      groups[i] = join(a, b); groups.splice(j, 1); again = true; break;
    }
  }
  return groups.filter((g) => g.m.length >= 3).map((g) => {
    const tones: Record<PinTone, number> = { late: 0, overdue: 0, soon: 0, ok: 0 };
    for (const s of g.m) tones[s.days === null ? "ok" : pinTone(s.days)]++;
    return { x: g.x, y: g.y, ids: g.m.map((s) => s.id), size: bubbleSize(g.m.length), tones };
  });
}

// A lit pin (👉 Next, near you) stands on its spot, about 50 px wide and 64 tall above its tip: a bubble under it steps aside, the
// shortest way that touches nothing else, so its count can always be read.
export function clearOfPins(bubbles: Bubble[], pins: { x: number; y: number }[]): Bubble[] {
  const covers = (b: Bubble, p: { x: number; y: number }) => Math.abs(b.x - p.x) < b.size / 2 + 25 && b.y + b.size / 2 > p.y - 64 && b.y - b.size / 2 < p.y;
  const out = bubbles.map((b) => ({ ...b }));
  out.forEach((b, i) => {
    const hit = pins.find((p) => covers(b, p));
    if (!hit) return;
    const r = b.size / 2;
    const free = [{ x: b.x, y: hit.y + r + 2 }, { x: hit.x - 27 - r, y: b.y }, { x: hit.x + 27 + r, y: b.y }]
      .filter((t) => !pins.some((p) => covers({ ...b, ...t }, p)) && !out.some((o, j) => j !== i && Math.hypot(o.x - t.x, o.y - t.y) < (o.size + b.size) / 2 + 2))
      .sort((s, t) => Math.hypot(s.x - b.x, s.y - b.y) - Math.hypot(t.x - b.x, t.y - b.y))[0];
    if (free) Object.assign(b, free);
  });
  return out;
}

// The ring shows the share of each color; the number is how many jobs are inside.
export function bubbleHtml(b: Bubble): string {
  const n = b.ids.length;
  let at = 0;
  const stops = (Object.keys(TONE_COLOR) as PinTone[]).filter((t) => b.tones[t]).map((t) => {
    const from = at; at += (b.tones[t] / n) * 360;
    return `${TONE_COLOR[t]} ${from.toFixed(1)}deg ${at.toFixed(1)}deg`;
  });
  return `<div class="fc-bubble" data-hpd-smoke="fc-bubble" data-count="${n}" style="width:${b.size}px;height:${b.size}px;background:conic-gradient(${stops.join(",")})"><b>${n}</b></div>`;
}

export function bubbleTitle(b: Bubble): string {
  const late = b.tones.late + b.tones.overdue;
  return `${b.ids.length} jobs here${late ? `, ${late} late` : ""}. Tap to zoom in`;
}
