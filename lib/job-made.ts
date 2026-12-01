// What each job really made (idea, 14 Nov): after a job closes, the award minus your costs (receipts), and the money per
// hour on site when the visit was timed. Numbers only. Your own time is not charged (no hourly rate is set).
import { costTotal, usd, type JobCost } from "./job-costs";

export type JobMade = { made: number; award: number; costs: number; perHour: number | null; text: string };

export function jobMade(input: { award: number; costs: JobCost[]; closed: boolean; minutesOnSite?: number | null }): JobMade | null {
  const award = Number(input.award) || 0;
  if (!input.closed || !(award > 0) || !input.costs.length) return null;
  const costs = costTotal(input.costs);
  const made = Math.round((award - costs) * 100) / 100;
  const mins = Number(input.minutesOnSite) || 0;
  const perHour = mins >= 15 && made > 0 ? Math.round((made / mins) * 60) : null;
  const sign = made < 0 ? "Lost" : "Made";
  const text = `💰 ${sign} ${usd(Math.abs(made))} on this job: ${usd(award)} award − ${usd(costs)} costs${perHour ? ` · about ${usd(perHour)} an hour on site` : ""}`;
  return { made, award, costs, perHour, text };
}

// 💵 Profit per job (1 Dec idea 3: "bid price minus worker hours × the hourly pay you set once minus materials, on the
// job card; red when a job lost money"). Shown while the job is open too ("so far"). The worker's hours come from the
// clock in / out on the job (a missing clock out isn't counted). No hourly pay set: the worker part is left out and
// the line says so.
export type JobProfit = { profit: number; award: number; materials: number; labor: number; minutes: number; rate: number; lost: boolean; text: string; detail: string };
export function jobProfit(input: { award: number; costs: JobCost[]; workerMinutes: number; rate: number; closed: boolean }): JobProfit | null {
  const award = Number(input.award) || 0;
  if (!(award > 0)) return null;
  const materials = costTotal(input.costs);
  const minutes = Math.max(0, Math.round(Number(input.workerMinutes) || 0));
  const rate = Math.max(0, Number(input.rate) || 0);
  const labor = Math.round((minutes / 60) * rate * 100) / 100;
  const profit = Math.round((award - materials - labor) * 100) / 100;
  const hm = `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} m`;
  const lost = profit < 0;
  const text = `💵 ${input.closed ? "Profit" : "Profit so far"}: ${lost ? "−" : ""}${usd(Math.abs(profit))}${lost ? " (lost money)" : ""}`;
  const detail = `${usd(award)} award − ${usd(materials)} materials − ${rate ? `${usd(labor)} worker (${hm} × ${usd(rate)}/h)` : minutes ? `worker ${hm} (set the hourly pay)` : "$0 worker"}`;
  return { profit, award, materials, labor, minutes, rate, lost, text, detail };
}
export function readWorkerRate(): number {
  try { const n = Number(localStorage.getItem("hpd-worker-rate")); return Number.isFinite(n) && n > 0 && n < 500 ? n : 0; } catch { return 0; }
}
export function saveWorkerRate(n: number) {
  try { if (Number.isFinite(n) && n > 0 && n < 500) localStorage.setItem("hpd-worker-rate", String(Math.round(n * 100) / 100)); else localStorage.removeItem("hpd-worker-rate"); } catch { /* private mode */ }
}
