// Your costs (owner, 16 Oct 2026): what each kind of work costs you in materials and labor, per the same unit
// the price uses (per door, per sq ft, each, per job), plus a trip cost per job. The bid calculator subtracts them
// to show your profit and % at your price and at the market's best price. Kept on this phone, never published.
// Starting numbers are the owner's own: hollow metal door ~$500, hopper door ~$300, hinges ~$15 each, door closer
// ~$30, electric strike ~$150; 30 Dec: lock ~$10, passage mortise lock $35, Securitech lock $1,500 and up, buzzer from $100,
// window glass $20 to $40 a piece (counted $30), a lock 2 hours, hinges 2 hours (more when the frame isn't aligned). Everything else starts empty for the owner to fill in.

import { stampPricing } from "./pricing-sync";

export type CostEntry = { material: number; labor: number };
export type Costs = Record<string, CostEntry> & { trip?: CostEntry };
export type CostItem = { key: string; label: string; unit: string; note?: string };

const KEY = "hpd-my-costs-v1";

// Kinds of work, the unit their cost is counted in (same as the price), and the owner's starting numbers.
export const COST_ITEMS: CostItem[] = [
  { key: "door-new", label: "New door (hollow metal)", unit: "per door", note: "hopper door ~$300" },
  { key: "hinges", label: "Hinges", unit: "per door", note: "3 hinges x ~$15" },
  { key: "closer", label: "Door closer", unit: "per door" },
  { key: "lock", label: "Lock / latch", unit: "per door" },
  { key: "entrance-lock", label: "Entrance lock (Adams Rite / mortise)", unit: "per door" },
  { key: "secure-tech", label: "Secure Tech lock", unit: "each" },
  { key: "electric-strike", label: "Electric strike", unit: "each" },
  { key: "intercom", label: "Buzzer / intercom", unit: "per job" },
  { key: "pushbar", label: "Push bar / panic bar", unit: "per door" },
  { key: "door-adjust", label: "Door adjust (self-close & latch)", unit: "per door" },
  { key: "glass", label: "Window glass", unit: "per window" },
  { key: "window-hardware", label: "Window balance / sash / guard", unit: "per window" },
  { key: "floor", label: "Floor / tile", unit: "per sq ft" },
  { key: "sheetrock", label: "Sheetrock / plaster", unit: "per sq ft" },
  { key: "paint", label: "Painting", unit: "per sq ft" },
  { key: "leak", label: "Trace & repair leak", unit: "per job" },
  { key: "plumbing", label: "Plumbing", unit: "per job" },
  { key: "trip", label: "Trip (gas, tolls, parking)", unit: "per job" },
];

export const DEFAULT_COSTS: Costs = {
  "door-new": { material: 500, labor: 0 },
  hinges: { material: 45, labor: 0 },
  closer: { material: 30, labor: 0 },
  lock: { material: 10, labor: 0 },
  "entrance-lock": { material: 35, labor: 0 },
  "secure-tech": { material: 1500, labor: 0 },
  intercom: { material: 100, labor: 0 },
  glass: { material: 30, labor: 0 },
  "electric-strike": { material: 150, labor: 0 },
};

export function readCosts(): Costs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_COSTS };
    const parsed = JSON.parse(raw) as Costs;
    return parsed && typeof parsed === "object" ? parsed : { ...DEFAULT_COSTS };
  } catch {
    return { ...DEFAULT_COSTS };
  }
}

export function saveCost(key: string, entry: CostEntry | null): Costs {
  const next: Costs = { ...readCosts() };
  if (entry && (entry.material > 0 || entry.labor > 0)) next[key] = { material: Math.max(0, Math.round(entry.material * 100) / 100), labor: Math.max(0, Math.round(entry.labor * 100) / 100) };
  else delete next[key];
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: lasts this visit */ }
  stampPricing("costs", key); // and to your other devices (lib/pricing-sync.ts)
  return next;
}

// Cost of a job: each line's (material + labor) x its quantity (per-job lines once), plus the trip.
// Lines with no cost set are listed so the owner knows the profit is missing them.
export function jobCost(lines: { key: string; qty: number; unit: string }[], costs: Costs) {
  let material = 0, labor = 0;
  const missing: string[] = [];
  for (const l of lines) {
    if (l.key.startsWith("x-")) continue; // extras (floors, locations, travel) are price, not cost
    const c = costs[l.key];
    if (!c) { missing.push(l.key); continue; }
    const qty = /per job/.test(l.unit) ? 1 : Math.max(1, l.qty || 1);
    material += c.material * qty;
    labor += c.labor * qty;
  }
  const trip = costs.trip ? costs.trip.material + costs.trip.labor : 0;
  const total = Math.round(material + labor + trip);
  return { material: Math.round(material), labor: Math.round(labor), trip: Math.round(trip), total, missing };
}

// Store prices looked up online on 30 Dec 2026 (Home Depot and suppliers), only for work the owner gave no number for;
// the owner's own number always wins. Used on the bid screen, marked "store price", never in the profit numbers.
// Sheetrock $20 a sheet (32 sq ft) + compound, tape, screws, waste; paint $116 / 5 gal, primer + 2 coats; tile about $1.50
// + mortar and grout; fire-rated panic bar $123 to $162; two balances a window at $9 to $27 each.
export const STORE_PRICES: Record<string, number> = { sheetrock: 1, paint: 0.25, floor: 2.5, pushbar: 160, "window-hardware": 40 };
// Hours the owner gave (30 Dec): a lock usually 2, hinges 2. Other work has no hours until the owner says.
export const JOB_HOURS: Record<string, number> = { lock: 2, "entrance-lock": 2, "secure-tech": 2, hinges: 2 };
// What was counted, in the owner's words ("3 locks"), so a wrong count shows.
const COUNTED: Record<string, string> = { lock: "lock", "entrance-lock": "mortise lock", "secure-tech": "Securitech lock", hinges: "door of hinges", closer: "door closer", "door-new": "new door", "electric-strike": "strike", intercom: "buzzer", pushbar: "push bar", glass: "piece of glass", "window-hardware": "window" };
const some = (n: number, what: string) => `${n} ${n === 1 ? what : what === "door of hinges" ? "doors of hinges" : what === "piece of glass" ? "pieces of glass" : `${what}s`}`;
// 🧮 Materials and hours of a bid, for its screen. A kind of work with no number is named, never guessed.
export function quickCost(lines: { key: string; label: string; qty: number; unit: string }[], saved: Costs) {
  let material = 0, hours = 0;
  const noCost: string[] = [], noHours: string[] = [], counted: string[] = [];
  let store = false;
  for (const l of lines) {
    if (l.key === "door-adjust" || l.key === "aep") continue; // part of the lock / hinge job; AEP is a program, not work
    const area = /sq ?ft/.test(l.unit);
    const own = saved[l.key];
    // $1,000 was the app's old starting number for a Securitech lock, not the owner's.
    const c = own && !(l.key === "secure-tech" && own.material === 1000) ? own : DEFAULT_COSTS[l.key];
    const qty = l.unit === "job" || /per job/.test(l.unit) ? 1 : Math.max(1, l.qty || 1);
    const shop = !c?.material ? STORE_PRICES[l.key] : 0;
    if (area && !(l.qty > 0)) noCost.push(`${l.label} (size not given)`); // never a cost for 1 sq ft
    else if (shop) { material += shop * qty; store = true; counted.push(area ? `${Math.round(qty)} sq ft ${l.label}` : some(qty, COUNTED[l.key] || l.label)); }
    else if (c?.material) { material += c.material * qty; counted.push(some(qty, COUNTED[l.key] || l.label)); } else noCost.push(l.label);
    if (JOB_HOURS[l.key]) hours += JOB_HOURS[l.key] * qty; else noHours.push(l.label);
  }
  return { material: Math.round(material), hours, noCost, noHours, counted, store };
}

// Profit and % (of the price) at a price.
export const profitAt = (price: number, cost: number) => ({ profit: Math.round(price - cost), pct: price > 0 ? Math.round(((price - cost) / price) * 100) : 0 });

// 💵 Profit after HPD paid (plan, Next level item C, 15 Nov): what HPD actually paid for each of your jobs (PIP) minus
// your costs for that job. Only jobs where every kind of work has a cost set count, so a missing cost never shows
// as profit; the rest are counted as "not costed" with the kinds of work to add.
export type PaidJob = { omo: string; paid: number; date: string };
export type PaidRow = PaidJob & { cost: number; profit: number; pct: number };
// costOf: undefined = not one of your jobs we know the work of (left out); null = work not read from the description.
export function paidProfit(paid: PaidJob[], costOf: (omo: string) => { total: number; missing: string[] } | null | undefined) {
  const rows: PaidRow[] = [];
  const missing = new Map<string, number>();
  let notCosted = 0;
  for (const p of paid) {
    if (!(p.paid > 0)) continue;
    const c = costOf(p.omo);
    if (c === undefined) continue;
    if (!c || !c.total || c.missing.length) {
      notCosted++;
      for (const m of c?.missing || []) missing.set(m, (missing.get(m) || 0) + 1);
      continue;
    }
    rows.push({ ...p, cost: c.total, ...profitAt(p.paid, c.total) });
  }
  const totalPaid = rows.reduce((s, r) => s + r.paid, 0), totalCost = rows.reduce((s, r) => s + r.cost, 0);
  return {
    rows: [...rows].sort((a, b) => b.date.localeCompare(a.date)),
    lowest: [...rows].sort((a, b) => a.profit - b.profit).slice(0, 5),
    totalPaid: Math.round(totalPaid), totalCost: Math.round(totalCost), ...profitAt(totalPaid, totalCost),
    notCosted,
    missing: [...missing.entries()].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n })),
  };
}
