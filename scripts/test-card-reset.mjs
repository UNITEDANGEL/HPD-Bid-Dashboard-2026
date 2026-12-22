// 🔄 22 Dec: reset the job card: the steps go back, what must stay stays, Undo brings the steps back, and a worker's reset
// takes back only what he tapped himself.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { isWorkerResetText, stampWorkerReset } from "../server/worker-uploads.mjs";
const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib");
const node = createRequire(import.meta.url);
const load = (file) => { const m = { exports: {} }; new Function("module", "exports", "require", ts.transpileModule(fs.readFileSync(path.join(lib, `${file}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText)(m, m.exports, (n) => (n.startsWith("./") ? (n.endsWith(".json") ? JSON.parse(fs.readFileSync(path.join(lib, n), "utf8")) : load(n.replace("./", ""))) : node(n))); return m.exports; };
const { cardResetPatch, cardResetUndoPatch, pendingWorkerReset, workerResetText, WORKER_TAP_NOTE } = load("card-reset");
const { fieldOutcomePatch } = load("field-next-action");
const { skipsOf, skipText, pendingWorkerOutcome } = load("worker-outcome");

const at = "2026-12-22T15:00:00.000Z";
const base = { OMO: "ER00108", FieldArrivedAt: "2026-12-22T14:00:00.000Z", Appointment: { date: "2026-12-24" }, Notes: "ring the bell", PackageDriveLink: "x", ArchivedFromMap: true };
const job = { ...base, ...fieldOutcomePatch(base, "NO_ACCESS_1_WAITING_72H", WORKER_TAP_NOTE, at), WorkerOutcome: "no_access", WorkerOutcomeAt: at, WorkerOutcomeApplied: at };
assert.ok(job.NoAccessFirstAttemptAt);
const { patch, before } = cardResetPatch(job, new Date("2026-12-22T15:05:00.000Z"));
const after = { ...job, ...patch };
for (const k of ["FieldOutcome", "WorkflowStatus", "NoAccessFirstAttemptAt", "SecondAttemptAvailableAt", "FieldArrivedAt", "PackageDriveLink", "WorkerOutcome"]) assert.equal(after[k], "", `${k} is cleared`);
assert.deepEqual(after.Appointment, base.Appointment); assert.equal(after.Notes, "ring the bell"); assert.equal(after.ArchivedFromMap, true, "a job off the map stays off");
assert.equal(after.FieldVisitHistory.length, 2, "the history is kept, with a line for the reset");
assert.ok(Date.parse(after.RevisitApprovedAt) > Date.parse(at), "the job can be worked again");
assert.equal(pendingWorkerOutcome(after), null, "the old tap doesn't come back");
const undone = { ...after, ...cardResetUndoPatch(after, before) };
for (const k of ["FieldOutcome", "status", "NoAccessFirstAttemptAt", "FieldArrivedAt", "PackageDriveLink", "WorkerOutcome"]) assert.equal(undone[k], job[k], `${k} is back`);
assert.equal(pendingWorkerOutcome(undone), null);

const reset = "2026-12-22T15:05:00.000Z";
assert.deepEqual(pendingWorkerReset({ ...job, WorkerResetAt: reset }), { at: reset, his: true });
assert.equal(pendingWorkerReset({ ...job, WorkerResetAt: reset, WorkerResetApplied: reset }), null, "once");
const mine = { ...job, ...fieldOutcomePatch(job, "REFUSED_ACCESS", "I spoke to them", "2026-12-22T15:02:00.000Z"), WorkerResetAt: reset };
assert.equal(pendingWorkerReset(mine).his, false, "an outcome you saved is never taken back by the worker");
assert.equal(pendingWorkerReset({ ...job, WorkerResetAt: "2026-12-22T14:59:00.000Z" }).his, false, "a tap after the reset stays");

assert.ok(isWorkerResetText(workerResetText("ER00108"))); assert.ok(!isWorkerResetText("please reset it"));
let sent; await stampWorkerReset({}, async (u, i) => { sent = JSON.parse(i.body); return { ok: true }; }, "ER00108", "in", reset);
assert.deepEqual(sent, { key: "ER00108", merge: true, patch: { WorkerResetAt: reset, WorkerOutcome: "", WorkerStartedAt: "", WorkerClockKind: "in" } });
const cant = skipText("ER00108", "#9 Bulkhead door", "Alarm on the door");
assert.equal(Object.keys(skipsOf("ER00108", [cant])).length, 1);
assert.equal(Object.keys(skipsOf("ER00108", [cant, workerResetText("ER00108")])).length, 0);
console.log("PASS card reset: steps cleared, photos/notes/appointment/history kept, undo, only the worker's own tap is taken back");
