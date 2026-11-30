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
