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

// 🚫 11 Dec (owner, ER07755 with 10 doors: "we can mark the other items as refused access ... bulkhead has an alarm ...
// You need to have the reason over there for not taking the picture ... This job turned into a partial work completed"):
// each place on the worker's page has a Can't do button with the reason. The page stops asking for it, the boss gets a
// chat line, and Job done is sent as Partial work with the places not done and why.
// 17 Dec (owner: "maybe we can do the entrance door today ... and then we have to come back another day"): Next visit.
export const SKIP_REASONS = ["Next visit (another day)", "Refused access", "Alarm on the door", "Locked, no key"] as const;
const one = (v: string, n: number) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
// "⛔ HPD job ER07755 · Can't do #9 Bulkhead door: Alarm on the door." (⛔, not 🚫, so it is never read as the whole job refused).
export const skipText = (jobId: string, place: string, reason: string) => `⛔ HPD job ${jobId} · Can't do ${one(place, 40)}: ${one(reason, 80) || "no reason given"}.`;
// "Not done: #9 Bulkhead door (Alarm on the door); #10 Roof door (Refused access)."
export function skipNote(skip: Record<string, string>, note = "") {
  const list = Object.entries(skip).filter(([p]) => p).map(([p, r]) => `${one(p, 40)} (${one(r, 40) || "no reason"})`);
  return [list.length ? `Not done: ${list.join("; ")}.` : "", one(note, 200)].filter(Boolean).join(" ");
}

// 🚫 13 Dec plan: the places the worker marked Can't do, read back from his ⛔ chat lines (newest wins), so the owner's
// 📍 places list shows them with his reason. Key = the place as skipText wrote it, lower case (40 letters at most).
export const skipKey = (place: string) => one(place, 40).toLowerCase();
// ↩ 14 Dec plan: when he taps Undo on a Can't do place, his page sends "↩ HPD job ER07755 · Back on the list: #9 Bulkhead door."
// and the owner's card drops the 🚫 for it (the newest line wins, so a later Can't do puts it back).
export const unskipText = (jobId: string, place: string) => `↩ HPD job ${jobId} · Back on the list: ${one(place, 40)}.`;
// 🔄 22 Dec: "🔄 HPD job ER00108 · Card reset to correct a mistake." (lib/card-reset.ts): what he tapped before it is taken back.
export const isResetLine = (text: string) => /^🔄 HPD job \S+ · Card reset/u.test(String(text || ""));
export function skipsOf(jobId: string, texts: string[]) {
  const head = `⛔ HPD job ${jobId} · Can't do `;
  const back = `↩ HPD job ${jobId} · Back on the list: `;
  const out: Record<string, string> = {};
  for (const raw of texts) {
    const t = String(raw || "");
    if (isResetLine(t)) { for (const k of Object.keys(out)) delete out[k]; continue; } // 🔄 his card was reset: nothing is Can't do yet
    if (t.startsWith(back)) { delete out[skipKey(t.slice(back.length).replace(/\.$/, ""))]; continue; }
    if (!t.startsWith(head)) continue;
    const m = /^(.+?): (.*?)\.?$/.exec(t.slice(head.length));
    if (m) out[skipKey(m[1])] = m[2].trim();
  }
  return out;
}

// 📷 16 Dec plan: the same places read back from a "Not done: #9 Bulkhead door (Alarm on the door); #10 Roof door (Refused
// access)." note (skipNote, also when the package's text has it in capitals), for the partial-work package.
export function skipsFromNote(note: string) {
  const out: Record<string, string> = {};
  const m = /not done:\s*(.+?)(?:\.\s|\.?$)/i.exec(String(note || "").replace(/\s+/g, " "));
  if (!m) return out;
  for (const part of m[1].split(";")) {
    const p = /^\s*(.+?)\s*\(([^()]*)\)\s*$/.exec(part);
    if (p) out[skipKey(p[1])] = p[2].trim();
  }
  return out;
}

// 🚫 16 Dec plan: the partial-work package's empty "why partial" box (item 6) fills itself from his Can't do places,
// written the same "Not done: place (reason)" way so the photo pages still find them if the owner edits it.
export function partialReasonFromSkips(skips: Record<string, string>) {
  const clean = (v: string) => String(v || "").replace(/[()]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const list = Object.entries(skips || {}).filter(([p]) => clean(p)).map(([p, r]) => `${clean(p)} (${clean(r) || "NO REASON GIVEN"})`);
  return list.length ? `NOT DONE: ${list.join("; ")}.` : "";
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
