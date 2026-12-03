// 🚪 3 Dec (owner, ER11183: "We use a Job card to click no access. It should be automatically recorded on Job card on my end
// saying that we got no access today and this is the counter that started on this job for the 72 hours and don't include
// Sundays"): the worker's chat line marks the job on the status server (key + time only), the owner's app turns it into
// the 1st no access, and a 2nd try that would land on a Sunday is due the Monday.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { workerOutcomeKey, stampWorkerOutcome } from "../server/worker-uploads.mjs";

const load = (file) => {
  const src = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function("module", "exports", "require", js)(m, m.exports, createRequire(import.meta.url));
  return m.exports;
};
const { workerOutcomeText, pendingWorkerOutcome } = load("../lib/worker-outcome.ts");
const { fieldOutcomePatch, secondTryState } = load("../lib/field-next-action.ts");

// The server knows the worker's lines (the same words as the worker page writes).
assert.equal(workerOutcomeKey(workerOutcomeText("ER11183", "no_access", 0, 0, "")), "no_access");
assert.equal(workerOutcomeKey(workerOutcomeText("ER11183", "refused_access", 1, 0, "super said no")), "refused_access");
assert.equal(workerOutcomeKey(workerOutcomeText("ER11183", "completed_by_others", 0, 0)), "completed_by_others");
assert.equal(workerOutcomeKey(workerOutcomeText("ER11183", "partial_work_completed", 2, 0)), "", "partial work is not an affidavit outcome");
assert.equal(workerOutcomeKey("No access: nobody let me in."), "");

// It writes only the key and the time for that job (no words, no names).
const sent = [];
const ok = await stampWorkerOutcome({}, async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true }; }, "ER11183", "no_access", "2026-12-03T20:20:00.000Z");
assert.equal(ok, true);
assert.match(sent[0].url, /\/override$/);
assert.deepEqual(sent[0].body, { key: "ER11183", merge: true, patch: { WorkerOutcome: "no_access", WorkerOutcomeAt: "2026-12-03T20:20:00.000Z" } });
assert.equal(await stampWorkerOutcome({}, async () => ({ ok: true }), "../x", "no_access"), false);

// The owner's app: pending once, then applied.
const at = "2026-12-03T20:20:00.000Z"; // Thursday 3:20 PM in New York
const job = { OMO: "ER11183", WorkerOutcome: "no_access", WorkerOutcomeAt: at };
const p = pendingWorkerOutcome(job);
assert.deepEqual(p, { key: "no_access", at, outcome: "NO_ACCESS_1_WAITING_72H" });
assert.equal(pendingWorkerOutcome({ ...job, WorkerOutcomeApplied: at }), null);
const patch = fieldOutcomePatch(job, p.outcome, "Your worker tapped this on the job link", p.at);
assert.equal(patch.NoAccessFirstAttemptAt, at);
assert.equal(patch.StatusOverride, "No Access 1st - Waiting 72h");

// Thursday + 3 days = Sunday: the 2nd try is due Monday 12/07.
const wait = secondTryState({ ...job, ...patch }, new Date("2026-12-04T15:00:00Z"));
assert.equal(wait.firstDay, "2026-12-03");
assert.equal(wait.dueDay, "2026-12-07");
assert.equal(wait.dueLabel, "Mon 12/07");
assert.equal(wait.due, false);
assert.equal(secondTryState({ ...job, ...patch }, new Date("2026-12-06T18:00:00Z")).due, false, "not due on the Sunday");
assert.equal(secondTryState({ ...job, ...patch }, new Date("2026-12-07T14:00:00Z")).due, true);
// A Monday 1st try stays 3 days: Thursday.
assert.equal(secondTryState({ FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-12-07T15:00:00Z" }).dueDay, "2026-12-10");

console.log("PASS worker no access: the server marks ER11183 (key + time only), the owner's app saves the 1st try once, the 72-hour counter skips Sunday (Thu -> Mon 12/07)");
