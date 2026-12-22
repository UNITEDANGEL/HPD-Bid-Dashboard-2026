// 🔄 22 Dec (owner: "I need option to reset job card at bottom if needed, that way if we make a mistake we can go back and
// correct it"): the steps go back to the start; photos, notes, the appointment and the history stay, and it can be undone.
import { startOverPatch } from "./paperwork";
const KEEP = ["FieldVisitHistory", "ArchivedFromMap", "archivedFromMap", "ArchivedAt", "archivedAt"];
type Row = Record<string, unknown>;
const lines = (job: Row) => (Array.isArray(job.FieldVisitHistory) ? job.FieldVisitHistory : []);

export function cardResetPatch(job: Row, now = new Date()) {
  const base: Row = { ...startOverPatch() };
  for (const k of KEEP) delete base[k];
  base.WorkerOutcome = ""; // what the worker tapped is part of the mistake (his photos and messages stay)
  const before: Row = {};
  for (const k of [...Object.keys(base), "RevisitApprovedAt"]) before[k] = job[k] ?? "";
  // RevisitApprovedAt: an old No access / Refused no longer blocks the job.
  const patch: Row = { ...base, RevisitApprovedAt: new Date(now.getTime() + 1000).toISOString(), FieldVisitHistory: [...lines(job), { recordedAt: now.toISOString(), outcome: null, note: "Job card reset to correct a mistake." }] };
  return { patch, before };
}
export function cardResetUndoPatch(job: Row, before: Row, now = new Date()): Row {
  return { ...before, FieldVisitHistory: [...lines(job), { recordedAt: now.toISOString(), outcome: null, note: "Reset undone: the steps are back." }] };
}

// The worker reset his card: an outcome that came from his tap (and nobody changed since) is taken back here too, once.
export const WORKER_TAP_NOTE = "Your worker tapped this on the job link";
export const workerResetText = (id: string) => `🔄 HPD job ${id} · Card reset to correct a mistake.`;
export function pendingWorkerReset(job: Row) {
  const at = String(job.WorkerResetAt || "");
  if (!Number.isFinite(Date.parse(at)) || String(job.WorkerResetApplied || "") === at) return null;
  const last = [...lines(job)].reverse().find((h) => h && (h as Row).outcome) as Row | undefined;
  const now = String(job.FieldOutcome || job.fieldOutcome || "");
  const his = Boolean(now && last && String(last.outcome) === now && String(last.note || "").includes(WORKER_TAP_NOTE) && Date.parse(String(last.recordedAt || "")) <= Date.parse(at));
  return { at, his };
}
