// 🚪 Worker outcomes (30 Nov, ER00108): the chat line the worker sends, and the owner's job card reading it back.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { WORKER_OUTCOMES, workerOutcomeText, workerOutcomeOf } = await loadLib("worker-outcome");
assert.deepEqual(WORKER_OUTCOMES.map((o) => o.key), ["no_access", "refused_access", "completed_by_others", "partial_work_completed"]);
for (const o of WORKER_OUTCOMES) assert.equal(workerOutcomeOf(workerOutcomeText("ER00108", o.key, 1, 0, "  super   not home ")).key, o.key);
assert.equal(workerOutcomeText("ER00108", "no_access", 1, 0, "super not home"), "🚪 HPD job ER00108 · No access: nobody let me in. Before photos: 1, after: 0. Note: super not home");
assert.equal(workerOutcomeOf("HPD job ER00108 is done. Before: 2, after: 3."), null);
assert.equal(workerOutcomeOf("No access today?"), null);
console.log("PASS worker outcomes: no access / refused / done by others / partial work each round-trip through the chat line; plain chat is not an outcome");
