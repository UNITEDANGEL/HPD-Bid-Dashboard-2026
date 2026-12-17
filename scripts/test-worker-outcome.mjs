// 🚪 Worker outcomes (30 Nov, ER00108): the chat line the worker sends, and the owner's job card reading it back.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { WORKER_OUTCOMES, workerOutcomeText, workerOutcomeOf, skipText, skipNote, SKIP_REASONS, skipsOf, skipKey, unskipText } = await loadLib("worker-outcome");
assert.deepEqual(WORKER_OUTCOMES.map((o) => o.key), ["no_access", "refused_access", "completed_by_others", "partial_work_completed"]);
for (const o of WORKER_OUTCOMES) assert.equal(workerOutcomeOf(workerOutcomeText("ER00108", o.key, 1, 0, "  super   not home ")).key, o.key);
assert.equal(workerOutcomeText("ER00108", "no_access", 1, 0, "super not home"), "🚪 HPD job ER00108 · No access: nobody let me in. Before photos: 1, after: 0. Note: super not home");
assert.equal(workerOutcomeOf("HPD job ER00108 is done. Before: 2, after: 3."), null);
assert.equal(workerOutcomeOf("No access today?"), null);
// 🚫 11 Dec (ER07755, 10 doors): a door he can't do, with the reason; Job done then goes as Partial work listing them.
assert.deepEqual([...SKIP_REASONS], ["Next visit (another day)", "Refused access", "Alarm on the door", "Locked, no key"]);
assert.equal(skipText("ER07755", "#9 Bulkhead door", "Alarm on the door"), "⛔ HPD job ER07755 · Can't do #9 Bulkhead door: Alarm on the door.");
assert.equal(workerOutcomeOf(skipText("ER07755", "#9 Bulkhead door", "Refused access")), null, "one door is not the whole job refused");
const part = workerOutcomeText("ER07755", "partial_work_completed", 10, 8, skipNote({ "#9 Bulkhead door": "Alarm on the door", "#10 Roof door": "Refused access" }));
assert.equal(workerOutcomeOf(part).key, "partial_work_completed");
assert.ok(part.includes("Note: Not done: #9 Bulkhead door (Alarm on the door); #10 Roof door (Refused access)."), part);
assert.equal(skipNote({}, " super not home "), "super not home");
// 🚫 13 Dec plan: the owner's 📍 places list reads the Can't do lines back (newest wins, other jobs ignored).
const lines = [skipText("ER07755", "#9 Bulkhead door", "Refused access"), skipText("ER07755", "#10  Roof door", "Locked, no key"), skipText("ER07755", "#9 Bulkhead door", "Alarm on the door"), skipText("ER09999", "#1 Front door", "Refused access"), "hello"];
assert.deepEqual(skipsOf("ER07755", lines), { "#9 bulkhead door": "Alarm on the door", "#10 roof door": "Locked, no key" });
assert.equal(skipsOf("ER07755", lines)[skipKey("#10 Roof door")], "Locked, no key");
assert.equal(skipsOf("ER07755", [skipText("ER07755", "Hall: 2nd floor", "")])[skipKey("Hall: 2nd floor")], undefined, "a colon in the place: no crash");
// ↩ 14 Dec plan: he takes a Can't do back -> the owner's card drops it; a later Can't do puts it back.
assert.equal(unskipText("ER07755", "#9 Bulkhead door"), "↩ HPD job ER07755 · Back on the list: #9 Bulkhead door.");
assert.deepEqual(skipsOf("ER07755", [...lines, unskipText("ER07755", "#9 BULKHEAD door"), unskipText("ER09999", "#10 Roof door")]), { "#10 roof door": "Locked, no key" });
assert.deepEqual(skipsOf("ER07755", [unskipText("ER07755", "#9 Bulkhead door"), skipText("ER07755", "#9 Bulkhead door", "Refused access")]), { "#9 bulkhead door": "Refused access" });
console.log("PASS worker outcomes: no access / refused / done by others / partial work each round-trip through the chat line; plain chat is not an outcome; Can't do a door + Partial work with the doors not done");
