// 📏 Say the real size, the price updates (plan 66): HPD's sizes are approximate. At the building the owner types
// or says what was measured ("it's 150 square feet", "12 by 10", "12'6 x 10") and My price + What to buy use it.
import type { JobSummary } from "./job-summary";

const WORDS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

// "one hundred fifty" -> "150" (dictation sometimes writes numbers as words).
function wordsToNumbers(s: string) {
  return s.replace(/\b(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|and)[\s-]*)+/g, (m) => {
    const parts = m.trim().split(/[\s-]+/).filter((w) => w !== "and");
    if (!parts.length || parts.every((w) => w === "hundred" || w === "thousand")) return m;
    let total = 0, cur = 0;
    for (const w of parts) {
      if (w === "hundred") cur = (cur || 1) * 100;
      else if (w === "thousand") { total += (cur || 1) * 1000; cur = 0; }
      else cur += WORDS[w] ?? 0;
    }
    return `${total + cur} `;
  });
}

// Feet from "12", "12'6", "12' 6\"", "12.5", "12 feet 6 inches".
function feet(s: string) {
  const m = /^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)?\s*(?:(\d{1,2})\s*(?:"|in|inch|inches)?)?$/.exec(s.trim());
  if (!m) return NaN;
  return Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0);
}

// What was measured, in square feet (whole number), or null if it can't be read.
export function parseMeasured(text: string): number | null {
  let s = wordsToNumbers(String(text || "").toLowerCase()).replace(/,(?=\d{3})/g, "").replace(/[’′]/g, "'").replace(/[”″]/g, '"');
  s = s.replace(/\b(?:it'?s|it is|about|around|roughly|approx\w*|measured|i measured|the room is|room is)\b/g, " ");
  const by = /(\d+(?:\.\d+)?\s*(?:'|ft|feet|foot)?\s*(?:\d{1,2}\s*(?:"|in|inch|inches)?)?)\s*(?:x|×|by|\*)\s*(\d+(?:\.\d+)?\s*(?:'|ft|feet|foot)?\s*(?:\d{1,2}\s*(?:"|in|inch|inches)?)?)/.exec(s);
  if (by) {
    const a = feet(by[1]), b = feet(by[2]);
    if (a > 0 && b > 0) { const area = Math.round(a * b); return area > 0 && area <= 20000 ? area : null; }
  }
  const one = /(\d+(?:\.\d+)?)/.exec(s);
  if (!one) return null;
  const n = Math.round(Number(one[1]));
  return n > 0 && n <= 20000 ? n : null;
}

// The job summary with the measured square feet in place of HPD's (only square-foot lines change).
export function withMeasured(summary: JobSummary, sizes: Record<string, number>): JobSummary {
  if (!Object.keys(sizes).length) return summary;
  return { ...summary, lines: summary.lines.map((l) => (l.unit === "sqft" && sizes[l.key] > 0 ? { ...l, qty: sizes[l.key] } : l)) };
}

// 📏 Keep the size you measured with the job (plan): saved on the status server as MEASURED-<OMO> {sizes}, so the
// worker's page, Today's store list and the invoice use it later (square feet by line key; numbers only, no tenant data).
export const measuredKey = (omo: string) => `MEASURED-${omo}`;
const LOCAL = "hpd-measured-v1";

function cleanSizes(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, n] of Object.entries(v as Record<string, unknown>)) { const x = Math.round(Number(n)); if (/^[a-z-]{2,30}$/.test(k) && x > 0 && x <= 20000) out[k] = x; }
  return out;
}

// Every job's measured sizes from the status server's overrides: { OMO: { key: sq ft } }.
export function measuredFromOverrides(overrides: Record<string, unknown> | null | undefined): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [k, v] of Object.entries(overrides || {})) {
    if (!k.startsWith("MEASURED-")) continue;
    const sizes = cleanSizes((v as { sizes?: unknown } | null)?.sizes);
    if (Object.keys(sizes).length) out[k.slice(9)] = sizes;
  }
  return out;
}

function readLocal(): Record<string, Record<string, number>> {
  try { const o = JSON.parse(localStorage.getItem(LOCAL) || "{}"); const out: Record<string, Record<string, number>> = {}; for (const [omo, s] of Object.entries(o || {})) { const c = cleanSizes(s); if (Object.keys(c).length) out[omo] = c; } return out; } catch { return {}; }
}
function writeLocal(all: Record<string, Record<string, number>>) { try { localStorage.setItem(LOCAL, JSON.stringify(all)); } catch { /* full / private mode */ } }

let cache: { at: number; all: Record<string, Record<string, number>> } | null = null;
// All measured sizes: the status server (kept 2 min), falling back to this phone's copy when offline.
// pass: the worker's job link (he isn't signed in): only his own job's sizes come back.
export async function loadMeasured(workerUrl: string, mine?: { job: string; pass: string }): Promise<Record<string, Record<string, number>>> {
  if (cache && Date.now() - cache.at < 120000) return cache.all;
  try {
    const r = await fetch(`${workerUrl.replace(/\/$/, "")}${mine?.pass ? `/mine/overrides?job=${encodeURIComponent(mine.job)}&pass=${encodeURIComponent(mine.pass)}` : "/overrides"}`, { cache: "no-store" });
    const data = r.ok ? await r.json() : null;
    if (data?.overrides) { const all = { ...readLocal(), ...measuredFromOverrides(data.overrides) }; cache = { at: Date.now(), all }; writeLocal(all); return all; }
  } catch { /* offline */ }
  return readLocal();
}

// Save one job's sizes (an empty object clears them). The caller waits until typing stops (daily write limit).
export async function saveMeasured(workerUrl: string, omo: string, sizes: Record<string, number>): Promise<boolean> {
  const clean = cleanSizes(sizes);
  const all = { ...readLocal() };
  if (Object.keys(clean).length) all[omo] = clean; else delete all[omo];
  writeLocal(all);
  if (cache) cache = { at: cache.at, all };
  try {
    const r = await fetch(`${workerUrl.replace(/\/$/, "")}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: measuredKey(omo), patch: { sizes: clean, at: new Date().toISOString() } }) });
    return r.ok;
  } catch { return false; }
}
