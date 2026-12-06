// What to buy for a job (plan 65, "Material list from the job"): worked out from the same job summary that
// feeds "My price" (lib/job-summary.ts), so one trip to the store covers it. HPD's sizes are approximate,
// so sheet goods get 10% extra and everything rounds UP to whole sheets / gallons / boxes / bags.
import { jobSummary, type SummaryLine } from "./job-summary";

export type BuyItem = { qty: number | null; unit: string; item: string; key: string };

const up = (n: number) => Math.max(1, Math.ceil(n - 1e-9));
const EXTRA = 1.1; // 10% for cuts and waste

// Coverage used (store numbers): a 4×8 sheet = 32 sq ft; a 4.5 gal bucket of joint compound ≈ 250 sq ft;
// a gallon of paint ≈ 350 sq ft per coat (2 coats); a gallon of primer ≈ 300 sq ft; a box of 12×12 tile ≈ 10 sq ft;
// a 50 lb bag of thinset ≈ 50 sq ft; a bag of grout ≈ 100 sq ft; a box of VCT = 45 sq ft; a box of wood / laminate ≈ 20 sq ft.
function forLine(l: SummaryLine, paintFrom: number): BuyItem[] {
  const q = l.qty;
  const k = l.key;
  const unknown = (item: string): BuyItem[] => [{ qty: null, unit: "", item: `${item}: size not given, measure at the building`, key: k }];
  switch (k) {
    case "sheetrock": case "ceiling": case "wall":
      if (!q) return unknown("Sheetrock");
      return [
        { qty: up((q * EXTRA) / 32), unit: "sheets", item: "1/2\" sheetrock 4×8", key: k },
        { qty: up(q / 250), unit: "buckets", item: "joint compound", key: k },
        { qty: 1, unit: "roll", item: "joint tape", key: k },
        { qty: 1, unit: "box", item: "sheetrock screws", key: k },
      ];
    case "paint": {
      const area = q || paintFrom;
      if (!area) return unknown("Paint");
      return [
        { qty: up((area * 2) / 350), unit: "gal", item: "paint (2 coats)", key: k },
        { qty: up(area / 300), unit: "gal", item: "primer", key: k },
        { qty: 1, unit: "kit", item: "roller, tray & tape", key: k },
      ];
    }
    case "floor": {
      if (!q) return unknown(l.detail || "Floor");
      const mat = (l.detail || "").toLowerCase();
      if (/vct/.test(mat)) return [{ qty: up((q * EXTRA) / 45), unit: "boxes", item: "VCT tile (45 sq ft a box)", key: k }, { qty: up(q / 200), unit: "gal", item: "VCT adhesive", key: k }];
      if (/wood|laminate|parquet|hardwood/.test(mat)) return [{ qty: up((q * EXTRA) / 20), unit: "boxes", item: `${l.detail?.replace(/ floor$/, "") || "wood"} flooring (~20 sq ft a box)`, key: k }];
      if (/vinyl|linoleum|rubber|carpet/.test(mat)) return [{ qty: Math.ceil(q * EXTRA), unit: "sq ft", item: `${l.detail?.replace(/ floor$/, "") || "vinyl"} + adhesive`, key: k }];
      return [
        { qty: up((q * EXTRA) / 10), unit: "boxes", item: `${/ceramic|porcelain|quarry|marble/.test(mat) ? l.detail!.replace(/ floor$/, "") + " " : ""}tile (~10 sq ft a box)`, key: k },
        { qty: up(q / 50), unit: "bags", item: "thinset 50 lb", key: k },
        { qty: up(q / 100), unit: "bags", item: "grout", key: k },
      ];
    }
    case "closer": case "ada-closer": return [{ qty: q || 1, unit: "", item: k === "ada-closer" ? "ADA / electronic door closer" : "door closer", key: k }];
    case "hinges": return [{ qty: q || 1, unit: "sets", item: "self-closing hinges", key: k }];
    case "lock": return [{ qty: q || 1, unit: "", item: "lockset", key: k }];
    case "entrance-lock": return [{ qty: q || 1, unit: "", item: "entrance lock (Adams Rite / mortise)", key: k }];
    case "pushbar": return [{ qty: q || 1, unit: "", item: "push bar / panic bar", key: k }];
    case "door-new": return [{ qty: q || 1, unit: "", item: "door (measure the opening first)", key: k }];
    case "secure-tech": return [{ qty: q || 1, unit: "", item: "Secure Tech lock", key: k }];
    case "electric-strike": return [{ qty: q || 1, unit: "", item: "electric strike", key: k }];
    case "glass": return [{ qty: q || 1, unit: "panes", item: `glass${l.detail ? ` (${l.detail})` : " (measure each pane)"}`, key: k }, { qty: 1, unit: "", item: "glazing points & putty", key: k }];
    case "window-hardware": return [{ qty: q || 1, unit: "pairs", item: "window balances", key: k }];
    case "window-new": return [{ qty: q || 1, unit: "", item: "window (measure the opening first)", key: k }];
    case "detector": return [{ qty: q || 1, unit: "", item: "smoke / CO detector", key: k }];
    case "stair-tread": return [{ qty: q || 1, unit: "", item: `stair tread${l.detail ? ` (${l.detail.split(" · ")[0]})` : ""}`, key: k }];
    case "stair-riser": return [{ qty: q || 1, unit: "", item: "stair riser", key: k }];
    case "mold": return q ? [{ qty: up(q / 100), unit: "gal", item: "mold cleaner", key: k }] : [{ qty: 1, unit: "gal", item: "mold cleaner", key: k }];
    case "masonry": return q ? [{ qty: up(q / 20), unit: "bags", item: "mortar / cement mix", key: k }] : unknown("Mortar / cement");
    case "plumbing": case "leak": return [{ qty: 1, unit: "", item: "plumbing fittings & Teflon tape", key: k }];
    default: return [];
  }
}

const WORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, both: 2 };
const NAMED: Record<string, string> = { closer: "clos(?:er|ure)s?", "ada-closer": "clos(?:er|ure)s?", hinges: "hinges", lock: "lock ?sets?|locks?", pushbar: "(?:push|panic) ?bars?", "window-hardware": "balances?" };
// "two new door closers", "(3) locksets": the count HPD writes next to the item itself.
function namedCount(text: string, key: string) {
  const noun = NAMED[key];
  if (!noun) return 0;
  let best = 0;
  for (const m of text.matchAll(new RegExp(String.raw`\(?\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|both)\)?\s+(?:new\s+|defective\s+)?(?:(?:door|self[- ]closing|heavy[- ]duty|window)\s+)?(?:${noun})\b`, "gi"))) best = Math.max(best, WORD[m[1].toLowerCase()] || Number(m[1]));
  return best <= 20 ? best : 0;
}

// measured: square feet the owner measured at the building, by line key (plan 66); they replace HPD's sizes.
export function materialList(description: string, measured: Record<string, number> = {}): BuyItem[] {
  const summary = jobSummary(description || "");
  for (const l of summary.lines) { const n = namedCount(description || "", l.key); if (n > l.qty) l.qty = n; if (l.unit === "sqft" && measured[l.key] > 0) l.qty = measured[l.key]; }
  // "Repair sheetrock and paint" with sq ft given only once: paint the same area.
  const patch = summary.lines.find((l) => ["sheetrock", "ceiling", "wall"].includes(l.key) && l.qty)?.qty || 0;
  const out: BuyItem[] = [];
  let sheetDone = false; // ceiling + walls share one sheetrock area: count it once
  for (const l of summary.lines) {
    if (["sheetrock", "ceiling", "wall"].includes(l.key)) { if (sheetDone) continue; sheetDone = true; }
    for (const b of forLine(l, patch)) {
      const same = out.find((x) => x.item === b.item && x.unit === b.unit);
      if (!same) out.push(b);
      else if (same.qty != null && b.qty != null) same.qty += b.qty;
    }
  }
  // HPD asks for 5/8" (fire-rated / type X) sheetrock: buy that, not 1/2".
  if (/5\/8/.test(description || "")) for (const b of out) if (b.item.startsWith('1/2" sheetrock')) b.item = b.item.replace('1/2"', '5/8"');
  if (out.length) out.push({ qty: 1, unit: "box", item: "contractor trash bags", key: "basic" });
  return out;
}

const ONE: Record<string, string> = { sheets: "sheet", buckets: "bucket", boxes: "box", bags: "bag", panes: "pane", pairs: "pair", sets: "set" };

// "3 sheets 1/2\" sheetrock 4×8", "1 bag grout", "2 × door closer".
export function buyText(b: BuyItem) {
  if (b.qty == null) return b.item;
  if (!b.unit) return `${b.qty} × ${b.item}`;
  return `${b.qty} ${b.qty === 1 ? ONE[b.unit] || b.unit : b.unit} ${b.item}`;
}

// 🛒 One store list for the whole day (plan): What to buy for every open stop on Today's route, added up.
// Same item + unit add together; a size HPD didn't give stays one line per job, with the job's work order.
// measured: { OMO: { line key: sq ft } } the owner saved on the bid (📏 kept with the job): they replace HPD's sizes.
export function dayBuyList(jobs: { id: string; scope?: string }[], measured: Record<string, Record<string, number>> = {}): { items: (BuyItem & { jobs: string[] })[]; count: number; measured: number } {
  const items: (BuyItem & { jobs: string[] })[] = [];
  let count = 0, usedMeasured = 0;
  for (const j of jobs) {
    const list = materialList(j.scope || "", measured[j.id] || {}).filter((b) => b.key !== "basic");
    if (!list.length) continue;
    count++;
    if (measured[j.id] && Object.keys(measured[j.id]).length) usedMeasured++;
    for (const b of list) {
      const item = b.qty == null ? `${b.item} (${j.id})` : b.item;
      const same = items.find((x) => x.item === item && x.unit === b.unit && (x.qty == null) === (b.qty == null));
      if (!same) items.push({ ...b, item, jobs: [j.id] });
      else { if (same.qty != null && b.qty != null) same.qty += b.qty; if (!same.jobs.includes(j.id)) same.jobs.push(j.id); }
    }
  }
  if (count) items.push({ qty: 1, unit: "box", item: "contractor trash bags", key: "basic", jobs: [] });
  return { items, count, measured: usedMeasured };
}
