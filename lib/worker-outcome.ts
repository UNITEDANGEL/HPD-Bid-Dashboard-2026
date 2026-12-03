// 🚪 When the worker can't do the job (owner, 30 Nov, ER00108: "we got no access or ... the work was done by somebody
// else, partial work done or refused, that needs to be in the job card for the worker ... and push it over there"):
// the worker taps what happened on the job link; it goes into the job's chat, and the owner's job card turns that
// message into the matching affidavit button (the same outcomes as the paperwork page).
export const WORKER_OUTCOMES = [
  { key: "no_access", icon: "🚪", label: "No access", says: "No access: nobody let me in" },
  { key: "refused_access", icon: "🚫", label: "Refused access", says: "Refused access: they would not let me do the work" },
  { key: "completed_by_others", icon: "👷", label: "Done by someone else", says: "Done by someone else: the work was already done" },
  { key: "partial_work_completed", icon: "🔁", label: "Partial work", says: "Partial work: started, need to go back" },
] as const;
export type WorkerOutcomeKey = (typeof WORKER_OUTCOMES)[number]["key"];

// The chat line: "🚪 HPD job ER00108 · No access: nobody let me in. Before photos: 1, after: 0. Note: super not home".
export function workerOutcomeText(jobId: string, key: WorkerOutcomeKey, before: number, after: number, note = "") {
  const o = WORKER_OUTCOMES.find((x) => x.key === key) || WORKER_OUTCOMES[0];
  const n = note.trim().replace(/\s+/g, " ").slice(0, 300);
  return `${o.icon} HPD job ${jobId} · ${o.says}. Before photos: ${before}, after: ${after}.${n ? ` Note: ${n}` : ""}`;
}

// The outcome a worker's chat line reports, or null.
export function workerOutcomeOf(text: string) {
  const t = String(text || "");
  return WORKER_OUTCOMES.find((o) => t.startsWith(`${o.icon} HPD job `) && t.includes(` · ${o.says}.`)) || null;
}

// 🚪 3 Dec (owner, ER11183: "We use a Job card to click no access. It should be automatically recorded on Job card on my end
// saying that we got no access today and this is the counter that started on this job for the 72 hours"): the server
// stamps the job with WorkerOutcome + WorkerOutcomeAt when the worker taps what happened; the owner's app turns it into
// the same outcome as the job card button, once (WorkerOutcomeApplied = that time).
export const WORKER_TO_FIELD_OUTCOME: Record<string, string> = {
  no_access: "NO_ACCESS_1_WAITING_72H",
  refused_access: "REFUSED_ACCESS",
  completed_by_others: "WORK_COMPLETED_BY_OTHERS",
};
export function pendingWorkerOutcome(job: Record<string, unknown>) {
  const key = String(job.WorkerOutcome || "");
  const at = String(job.WorkerOutcomeAt || "");
  const outcome = WORKER_TO_FIELD_OUTCOME[key];
  if (!outcome || !Number.isFinite(Date.parse(at)) || String(job.WorkerOutcomeApplied || "") === at) return null;
  return { key, at, outcome };
}
