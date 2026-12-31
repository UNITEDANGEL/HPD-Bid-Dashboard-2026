// 🚪 Public hallway or apartment? (owner, 30 Dec: "Just let me know if it's a public hallway or apartment. That's all I wanna
// know"), read from HPD's description. kind "" = the description doesn't say; then nothing is guessed.
export type BidPlace = { kind: "hall" | "area" | "apt" | ""; label: string; detail: string };

const th = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} + ${a[a.length - 1]}`);

export function placeOf(description: string): BidPlace {
  const t = String(description || "").toLowerCase().replace(/\s+/g, " ")
    .replace(/\b(?:private|pvt\.?) hall(?:way)?s?\b/g, "foyer") // inside an apartment
    .replace(/\bapt\b[\s.:#]*(?=(?:bulkhead|roof|public|cellar|basement|boiler|building|bldg|vestibule|lobby|stair|yard|compactor|hopper)\b)/g, ""); // "APT # BULKHEAD": HPD fills the apartment line with a public place
  if (!t.trim()) return { kind: "", label: "", detail: "" };
  const floors = [...new Set([...t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)[ .-]+(?:story|sty|floor|fl)\b/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
  const floor = !floors.length ? "" : floors.length > 3 ? `${floors.length} floors` : `${list(floors.map(th))} floor`;
  // "APT 4B", "APT: #1D", "APT # 1AB", "APT 2CW", "APT I,"; "APT: 1ST FLOOR" is a floor, not a number.
  const apts = [...new Set([...t.matchAll(/\b(?:apts?|apartments?|unit)\b[\s.:#]*(?!\d{1,2}(?:st|nd|rd|th)\b)([a-z]?\d{1,4}[a-z]{0,2}|[a-z]{1,2}\d{1,3}|ph[a-z0-9]?|[a-z](?=[,.;:]))(?![a-z0-9])/g)].map((m) => m[1].toUpperCase()))];
  const roof = /\broof\b|bulkhead/.test(t), low = /\bcellar\b|\bbasement\b|boiler/.test(t), door = /(?:building|bldge?\.?|main|front) ent|vestibule|lobby/.test(t);
  if (apts.length) {
    // Work outside the apartment too ("the probable source is roof", the boiler in the basement): say so.
    const also = [roof ? "roof" : "", low ? "basement" : "", door ? "building entrance" : ""].filter(Boolean);
    return { kind: "apt", label: `${apts.length > 1 ? "Apartments" : "Apartment"} ${list(apts.slice(0, 4))}`, detail: [floor, also.length ? `also ${list(also)}` : ""].filter(Boolean).join(" · ") };
  }
  const closet = /compactor|hopper/.test(t) ? "compactor closet" : "";
  if (/public hall|hallway|corridor|\bph\b|stairwell|elevator|public stair|stair [a-f]\b/.test(t) || closet) {
    const at = closet || (door ? "building entrance" : roof ? "roof door" : /stair/.test(t) ? "stairs" : "");
    return { kind: "hall", label: "Public hallway", detail: [floor, at].filter(Boolean).join(" · ") };
  }
  const inside = /\bapt\b|\bapartment\b/.test(t);
  const area = inside ? "" : low ? "basement" : roof ? "roof" : door ? "building entrance" : /\byard\b/.test(t) ? "yard" : /fire escape/.test(t) ? "fire escape" : /courtyard/.test(t) ? "courtyard" : /laundry room/.test(t) ? "laundry room" : /mailroom|mail room/.test(t) ? "mail room" : /facade|building front|sidewalk/.test(t) ? "outside" : /stair|landing/.test(t) ? "stairs" : /public (?:parts?|areas?)/.test(t) ? "public part" : "";
  if (area) return { kind: "area", label: "Public area", detail: [area, floor].filter(Boolean).join(" · ") };
  if (inside || /kitchen|bath ?room|bed ?room|living ?room|foyer/.test(t)) return { kind: "apt", label: "Apartment", detail: floor || "HPD gives no number" };
  return { kind: "", label: "", detail: "" };
}
