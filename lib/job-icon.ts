// A picture for the kind of job (owner, 19 Oct: "show icon of what type of job, like hinges... or a leak job"), from the
// job description: the most telling item wins (a leak over the painting that follows it).

import { readScope } from "./bid-price";

// Most specific first.
const ICONS: [string, string, string][] = [
  ["leak", "💧", "Leak"],
  ["heat", "🔥", "Heat / radiator"],
  ["mold", "🦠", "Mold"],
  ["plumbing", "🚰", "Plumbing"],
  ["electric", "⚡", "Electrical"],
  ["detector", "🚨", "Smoke / CO detector"],
  ["roof", "🏠", "Roof"],
  ["fire-escape", "🪜", "Fire escape"],
  ["window-new", "🪟", "New window"],
  ["glass", "🪟", "Window glass"],
  ["window-hardware", "🪟", "Window hardware"],
  ["hinges", "🔩", "Hinges"],
  ["secure-tech", "🔐", "Secure Tech lock"],
  ["electric-strike", "🔐", "Electric strike"],
  ["entrance-lock", "🔐", "Entrance lock"],
  ["lock", "🔒", "Lock / latch"],
  ["door-new", "🚪", "New door"],
  ["closer", "🚪", "Door closer"],
  ["ada-closer", "♿", "ADA door closer"],
  ["door-adjust", "🚪", "Door adjust"],
  ["pushbar", "🚪", "Push bar"],
  ["intercom", "🔔", "Buzzer / intercom"],
  ["hopper-chute", "🗑️", "Hopper chute"],
  ["compactor-hydraulic", "🗜️", "Compactor"],
  ["paint", "🎨", "Painting"],
  ["sheetrock", "🧱", "Sheetrock / plaster"],
  ["ceiling", "🧱", "Ceiling"],
  ["wall", "🧱", "Walls"],
  ["floor", "🟫", "Floor / tile"],
  ["masonry", "🧱", "Masonry"],
  ["metal", "🔧", "Railing / metal"],
  ["cabinet", "🗄️", "Cabinets"],
  ["obstruction", "🚧", "Remove obstruction"],
  ["seal", "🛡️", "Seal / board up"],
  ["lead", "☣️", "Lead abatement"],
  ["aep", "📋", "AEP"],
];

const KEY_GROUP: Record<string, string> = { "leak": "water", "heat": "heat", "mold": "mold", "plumbing": "pipe", "electric": "power", "detector": "alarm", "roof": "roof", "fire-escape": "ladder", "window-new": "window", "glass": "window", "window-hardware": "window", "hinges": "hinge", "secure-tech": "lock", "electric-strike": "lock", "entrance-lock": "lock", "lock": "lock", "door-new": "door", "closer": "door", "ada-closer": "door", "door-adjust": "door", "pushbar": "door", "intercom": "bell", "hopper-chute": "trash", "compactor-hydraulic": "trash", "paint": "paint", "sheetrock": "wall", "ceiling": "wall", "wall": "wall", "floor": "floor", "masonry": "wall", "metal": "metal", "cabinet": "cabinet", "obstruction": "block", "seal": "shield", "lead": "hazard", "aep": "clip" };

// The color pictures (owner, 31 Dec: "make bid icons better", picked 1): a small real picture of the job on a white disc, for the
// pins and the list. On a 48 x 48 box.
const O = 'stroke="#1f2937" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"';
export const JOB_PICTURES: Record<string, string> = {
  lock: `<path d="M15 22v-7a9 9 0 0 1 18 0v7" fill="none" stroke="#1f2937" stroke-width="8.4"/><path d="M15 22v-7a9 9 0 0 1 18 0v7" fill="none" stroke="#cbd5e1" stroke-width="4.4"/><rect x="8" y="21" width="32" height="23" rx="5" fill="#fbbf24" ${O}/><path d="M10 25q0-2 2-2h24q2 0 2 2v3H10z" fill="#fde68a"/><circle cx="24" cy="31" r="3.6" fill="#1f2937"/><path d="M22.4 32h3.200l1.2 7h-5.600z" fill="#1f2937"/>`,
  door: `<rect x="9" y="3" width="30" height="42" rx="2" fill="#e2e8f0" ${O}/><rect x="13" y="7" width="22" height="38" fill="#b45309" ${O}/><rect x="17" y="11" width="14" height="11" rx="1" fill="#92400e"/><rect x="17" y="26" width="14" height="14" rx="1" fill="#92400e"/><circle cx="31.5" cy="25" r="2.3" fill="#fde047" stroke="#1f2937" stroke-width="1.2"/>`,
  closer: `<rect x="9" y="12" width="26" height="33" rx="1.5" fill="#b45309" ${O}/><rect x="13" y="24" width="18" height="16" rx="1" fill="#92400e"/><rect x="5" y="3" width="38" height="6" rx="1.5" fill="#cbd5e1" ${O}/><rect x="12" y="14" width="15" height="6" rx="1.5" fill="#e2e8f0" ${O}/><path d="M26 16 39 11 34 7" fill="none" stroke="#1f2937" stroke-width="2.8" stroke-linejoin="round"/><circle cx="31" cy="30" r="2" fill="#fde047"/>`,
  hinge: `<rect x="5" y="7" width="16" height="34" rx="2.5" fill="#cbd5e1" ${O}/><rect x="27" y="7" width="16" height="34" rx="2.5" fill="#cbd5e1" ${O}/><g fill="#94a3b8" ${O}><rect x="20" y="5" width="8" height="10" rx="2"/><rect x="20" y="15" width="8" height="9" fill="#e2e8f0"/><rect x="20" y="24" width="8" height="9"/><rect x="20" y="33" width="8" height="10" rx="2" fill="#e2e8f0"/></g><g fill="#334155"><circle cx="12.5" cy="14" r="2.2"/><circle cx="12.5" cy="24" r="2.2"/><circle cx="12.5" cy="34" r="2.2"/><circle cx="35.5" cy="14" r="2.2"/><circle cx="35.5" cy="24" r="2.2"/><circle cx="35.5" cy="34" r="2.2"/></g>`,
  water: `<path d="M3 8h20a10 10 0 0 1 10 10v3" fill="none" stroke="#1f2937" stroke-width="13"/><path d="M3 8h20a10 10 0 0 1 10 10v3" fill="none" stroke="#94a3b8" stroke-width="8.6"/><path d="M3 6h20" stroke="#e2e8f0" stroke-width="2"/><rect x="25" y="18" width="16" height="6" rx="2" fill="#64748b" ${O}/><path d="M33 28c4 5 6 7.5 6 10.500a6 6 0 0 1-12 0c0-3 2-5.5 6-10.500z" fill="#38bdf8" ${O}/><path d="M14 27c2.5 3.2 4 5 4 7a4 4 0 0 1-8 0c0-2 1.5-3.8 4-7z" fill="#38bdf8" ${O}/>`,
  window: `<rect x="6" y="4" width="36" height="40" rx="2" fill="#f8fafc" ${O}/><rect x="10.5" y="8.5" width="27" height="31" fill="#7dd3fc" ${O}/><path d="M13 20 23 10M13 27l5-5" stroke="#e0f2fe" stroke-width="2.6"/><path d="m27 24-7-6m7 6 8-9m-8 9-6 10m6-10 9 5m-9-5 1 13m-4-18-3 1m13 7 1-5" fill="none" stroke="#1f2937" stroke-width="1.9" stroke-linecap="round"/>`,
  paint: `<rect x="5" y="5" width="30" height="13" rx="3.5" fill="#ec4899" ${O}/><path d="M9 9h20" stroke="#fbcfe8" stroke-width="2.6" stroke-linecap="round"/><path d="M35 11h7v12H22v6" fill="none" stroke="#1f2937" stroke-width="3"/><rect x="17.5" y="28" width="9" height="17" rx="3" fill="#fbbf24" ${O}/>`,
  wall: `<rect x="4" y="6" width="40" height="36" rx="2" fill="#fef3c7" ${O}/><g fill="#ea580c" stroke="#1f2937" stroke-width="1.8"><path d="M4 26h12v8H4zM16 26h14l3 8H16zM4 34h7v8H4zM11 34h14v8H11zM25 34h13l2 8H25z"/></g><path d="M4 26l7-3 6 2 6-4 7 5 3 8 6 2 5 6" fill="none" stroke="#1f2937" stroke-width="2.2"/><path d="M28 6l2 6-3 4" fill="none" stroke="#92400e" stroke-width="1.8"/>`,
  floor: `<path d="M24 5 45 24 24 43 3 24z" fill="#e2e8f0" ${O}/><path d="M24 5l10.5 9.500L24 24 13.5 14.500zM24 24l10.5 9.500L24 43 13.5 33.500z" fill="#0d9488" ${O}/><path d="M13.5 14.5 34.5 33.500M34.5 14.5 13.5 33.5" ${O}/>`,
  roof: `<rect x="9" y="22" width="30" height="22" fill="#fde68a" ${O}/><path d="M24 4 45 24H3z" fill="#dc2626" ${O}/><path d="M12 19h24M17 14h14" stroke="#7f1d1d" stroke-width="2"/><rect x="19" y="30" width="10" height="14" fill="#92400e" ${O}/>`,
  ladder: `<rect x="3" y="3" width="42" height="42" rx="3" fill="#c2410c" ${O}/><path d="M3 13h42M3 24h42M3 35h42M14 3v10M32 3v10M8 13v11M38 13v11M14 24v11M32 24v11M8 35v10M38 35v10" stroke="#7c2d12" stroke-width="1.6"/><path d="M16 3v42M32 3v42M16 11h16M16 20h16M16 29h16M16 38h16" fill="none" stroke="#1f2937" stroke-width="6"/><path d="M16 3v42M32 3v42M16 11h16M16 20h16M16 29h16M16 38h16" fill="none" stroke="#f8fafc" stroke-width="2.8"/>`,
  hazard: `<path d="M24 4 45 42H3z" fill="#facc15" ${O}/><path d="M24 16v12" stroke="#1f2937" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="35.5" r="2.9" fill="#1f2937"/>`,
  pipe: `<path d="M5 36h13V20a8 8 0 0 1 8-8h17" fill="none" stroke="#1f2937" stroke-width="14"/><path d="M5 36h13V20a8 8 0 0 1 8-8h17" fill="none" stroke="#f97316" stroke-width="9.6"/><path d="M6 33.500h9.500V20A10.5 10.5 0 0 1 26 9.500h16" fill="none" stroke="#fdba74" stroke-width="2"/><rect x="3" y="27" width="7" height="18" rx="2" fill="#c2410c" ${O}/><rect x="38" y="3" width="7" height="18" rx="2" fill="#c2410c" ${O}/>`,
  heat: `<path d="M4 14h40M4 37h40" stroke="#1f2937" stroke-width="5" stroke-linecap="round"/><g fill="#f1f5f9" ${O}><rect x="6" y="8" width="8" height="34" rx="4"/><rect x="15.3" y="8" width="8" height="34" rx="4"/><rect x="24.6" y="8" width="8" height="34" rx="4"/><rect x="34" y="8" width="8" height="34" rx="4"/></g><path d="M24 17c1 4 7 6 7 12.500a7 7 0 0 1-14 0c0-3 1.5-5 3-6.5 0 2 1 3.5 2.5 3.5 0-4 .3-6 1.5-9.500z" fill="#f97316" ${O}/>`,
  power: `<rect x="8" y="4" width="32" height="40" rx="4" fill="#f1f5f9" ${O}/><path d="M27 8 14 27h8.500L20 40l14-19h-8.500z" fill="#facc15" ${O}/>`,
  alarm: `<circle cx="24" cy="24" r="20" fill="#f8fafc" ${O}/><circle cx="24" cy="24" r="12.5" fill="#e2e8f0" stroke="#1f2937" stroke-width="1.8"/><path d="M18 19h12M16.5 24h15M18 29h12" stroke="#1f2937" stroke-width="2.2" stroke-linecap="round"/><circle cx="36" cy="12.5" r="4.5" fill="#ef4444" ${O}/>`,
  bell: `<rect x="10" y="3" width="28" height="42" rx="4" fill="#cbd5e1" ${O}/><path d="M16 9.500h16M16 14h16M16 18.500h16" stroke="#475569" stroke-width="2.4" stroke-linecap="round"/><g fill="#fbbf24" ${O}><circle cx="18" cy="27" r="3.4"/><circle cx="30" cy="27" r="3.4"/><circle cx="18" cy="37" r="3.4"/></g><circle cx="30" cy="37" r="3.4" fill="#ef4444" ${O}/>`,
  mold: `<rect x="4" y="4" width="40" height="40" rx="4" fill="#fef3c7" ${O}/><g fill="#16a34a" stroke="#14532d" stroke-width="2"><circle cx="17" cy="19" r="8.5"/><circle cx="31.5" cy="30" r="7.5"/><circle cx="33" cy="13.5" r="4.2"/><circle cx="14" cy="35" r="4.2"/></g><g fill="#14532d"><circle cx="15" cy="17" r="1.8"/><circle cx="20" cy="21.5" r="1.8"/><circle cx="30" cy="28" r="1.7"/><circle cx="34" cy="32.5" r="1.7"/></g>`,
  trash: `<path d="M9 14h30l-3 30H12z" fill="#64748b" ${O}/><rect x="5" y="8" width="38" height="7" rx="2" fill="#94a3b8" ${O}/><path d="M18 8V4h12v4" fill="none" stroke="#1f2937" stroke-width="2.6"/><path d="M18 21l1 16M24 21v16M30 21l-1 16" stroke="#e2e8f0" stroke-width="2.6" stroke-linecap="round"/>`,
  metal: `<path d="M4 44V32h10V22h10V13h20v31z" fill="#cbd5e1" ${O}/><path d="M7 32V16L33 3h11v10M16 22V11.500M26 13V6.5" fill="none" stroke="#1f2937" stroke-width="5" stroke-linejoin="round"/><path d="M7 32V16L33 3h11v10M16 22V11.500M26 13V6.5" fill="none" stroke="#3b82f6" stroke-width="2" stroke-linejoin="round"/>`,
  cabinet: `<rect x="4" y="5" width="40" height="38" rx="2" fill="#d97706" ${O}/><rect x="8" y="9" width="14" height="30" fill="#fbbf24" ${O}/><rect x="26" y="9" width="14" height="30" fill="#fbbf24" ${O}/><path d="M19 21v7M29 21v7" stroke="#1f2937" stroke-width="2.8" stroke-linecap="round"/>`,
  block: `<path d="M20 5h8l9 34H11z" fill="#f97316" ${O}/><path d="M17.4 15h13.200l2.1 8H15.300z" fill="#fff"/><path d="M13.7 29h20.600l1.6 6H12.100z" fill="#fff"/><path d="M20 5h8l9 34H11z" fill="none" ${O}/><rect x="5" y="38" width="38" height="6" rx="2" fill="#c2410c" ${O}/>`,
  shield: `<rect x="7" y="4" width="34" height="40" rx="1.5" fill="#334155" ${O}/><g fill="#eab308" ${O}><path d="M3 9h42v9H3zM3 20h42v9H3zM3 31h42v9H3z"/></g><g fill="#1f2937"><circle cx="8" cy="13.5" r="1.6"/><circle cx="40" cy="13.5" r="1.6"/><circle cx="8" cy="24.5" r="1.6"/><circle cx="40" cy="24.5" r="1.6"/><circle cx="8" cy="35.5" r="1.6"/><circle cx="40" cy="35.5" r="1.6"/></g>`,
  clip: `<rect x="7" y="6" width="34" height="39" rx="3.5" fill="#0d9488" ${O}/><rect x="12" y="12" width="24" height="28" fill="#fff" ${O}/><rect x="16" y="3" width="16" height="9" rx="2.5" fill="#cbd5e1" ${O}/><path d="m15.5 20 2 2 3.5-4M15.5 30l2 2 3.5-4" fill="none" stroke="#16a34a" stroke-width="2.6" stroke-linecap="round"/><path d="M25 20.500h7M25 30.500h7" stroke="#1f2937" stroke-width="2.4" stroke-linecap="round"/>`,
  repair: `<path d="M29 4a11 11 0 0 0-9 15L5 34a5.7 5.7 0 0 0 8 8l15-15A11 11 0 0 0 43 13l-7 6.5-6-1.5-1.5-6L35 5a11 11 0 0 0-6-1z" fill="#94a3b8" ${O}/><circle cx="9.5" cy="37.5" r="2" fill="#1f2937"/>`,
};
// A door closer or a door that needs adjusting is not a new door.
const PICTURE_OF: Record<string, string> = { "closer": "closer", "ada-closer": "closer", "door-adjust": "closer" };

// The job in a word or two, for the pins and the one-line list (owner, 31 Dec: "I need to see what type of job").
const SHORT: Record<string, string> = { "Heat / radiator": "Heat", "Electrical": "Electric", "Smoke / CO detector": "Smoke alarm", "Window glass": "Glass", "Window hardware": "Window", "Secure Tech lock": "Security lock", "Electric strike": "Electric lock", "Lock / latch": "Lock", "ADA door closer": "ADA closer", "Door adjust": "Door fix", "Buzzer / intercom": "Intercom", "Hopper chute": "Hopper door", "Sheetrock / plaster": "Plaster", "Floor / tile": "Floor", "Railing / metal": "Railing", "Remove obstruction": "Clear out", "Seal / board up": "Board up", "Lead abatement": "Lead" };
export const shortJob = (label: string) => SHORT[label] || label;

export function jobPictureSvg(picture: string, size = 30) {
  return `<svg class="fc-glyph" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${JOB_PICTURES[picture] || JOB_PICTURES.repair}</svg>`;
}

export function jobIcon(description: string): { icon: string; label: string; more: number; group: string; picture: string } {
  const items = readScope(description || "").items;
  // A lead abatement contract (owner, 9 Nov: "I want to see the lead abatement job on the bids map") is a lead job,
  // whatever else it mentions; "lead safe work practices" on a painting job is still painting.
  const leadJob = /lead abatement|delead|lead[- ]based paint hazards|lbp rc contract/i.test(description || "");
  const hit = leadJob ? ICONS.find(([k]) => k === "lead") : ICONS.find(([k]) => items.includes(k));
  const group = hit ? KEY_GROUP[hit[0]] || "repair" : "repair";
  const picture = (hit && PICTURE_OF[hit[0]]) || group;
  return hit ? { icon: hit[1], label: hit[2], more: items.filter((k) => k !== hit[0] && k !== "aep").length, group, picture } : { icon: "🛠️", label: "Repair", more: 0, group, picture };
}
