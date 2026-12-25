// 📍 22 Dec (owner picked style 5, "Big number", from the pictures): the days late or left are the pin itself, the color says
// how bad it is. No group counts (owner, 25 Dec: "I don't like you clutter together the pins into numbers"): every job has its own mark.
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
