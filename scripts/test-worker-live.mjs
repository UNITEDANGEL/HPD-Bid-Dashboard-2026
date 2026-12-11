// 👷 Worker live (8 Dec): every worker move on the job card, newest first; photos grouped; the shared record fills in
// when the chat can't be read; "what he's doing now" in one line.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { workerMoves, workerNow, agoText } = await loadLib("worker-live");

const T = (h, m = 0) => `2026-12-08T${String(h + 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`; // New York hour
let moves = workerMoves({ sentAt: T(8) });
assert.deepEqual(moves.map((m) => m.text), ["You sent him the job"]);
assert.deepEqual(workerNow(moves), { tone: "sent", text: "Sent: waiting for his first move" });
const msgs = [
  { at: T(9), from: "worker", text: "🚗 On my way · about 20 min", onway: true },
  { at: T(9, 25), from: "worker", text: "", clock: { kind: "in", dist: 14 } },
  { at: T(9, 26), from: "boss", text: "ok" },
  { at: T(11), from: "worker", text: "Need a longer hinge screw" },
];
const files = [{ side: "before", taken: T(9, 30) }, { side: "before", taken: T(9, 32) }, { side: "before", taken: T(9, 31) }, { side: "after", taken: T(11, 40) }];
moves = workerMoves({ msgs, files, sentAt: T(8), rec: { WorkerClockKind: "in", WorkerClockAt: T(9, 25) } });
assert.deepEqual(moves.map((m) => `${m.icon} ${m.text}`), ["📸 1 after photo", "💬 “Need a longer hinge screw”", "📸 3 before photos", "🕘 Clocked in at the building", "🚗 On my way, about 20 min", "📤 You sent him the job"], "newest first; the record's clock-in isn't doubled; the boss's line isn't a move");
assert.equal(workerNow(moves).text, "On site now");
// Clocked in far away, then out; an outcome; job done.
moves = workerMoves({ msgs: [{ at: T(9), from: "worker", text: "", clock: { kind: "in", dist: 900 } }] });
assert.equal(moves[0].text, "Clocked in, but 900 m away from the building");
assert.equal(moves[0].tone, "bad");
moves = workerMoves({ msgs: [{ at: T(9), from: "worker", text: "🚪 HPD job ER12092 · No access: nobody let me in. Before photos: 1, after: 0. Note: super not home" }] });
assert.deepEqual([moves[0].icon, moves[0].text, workerNow(moves).text], ["🚪", "No access: “super not home”", "🚪 No access: “super not home”"]);
moves = workerMoves({ msgs: [{ at: T(9), from: "worker", text: "", clock: { kind: "in" } }, { at: T(12), from: "worker", text: "HPD job ER12092 is done. Rooms: 1", done: true }] });
assert.deepEqual(workerNow(moves), { tone: "done", text: "Finished the job" });
// Only the shared record (this phone can't read the chat): it still shows.
moves = workerMoves({ rec: { WorkerClockKind: "onway", WorkerClockAt: T(10), WorkerOutcome: "refused_access", WorkerOutcomeAt: T(10, 40), WorkerAwayAt: T(10, 20), WorkerAwayFar: 640 } });
assert.deepEqual(moves.map((m) => `${m.icon} ${m.text}`), ["🚫 Refused access", "🚶 Left the building while clocked in (640 m away)", "🚗 On his way"]);
assert.deepEqual(workerMoves({}), []);
assert.equal(workerNow([]), null);
// Times in plain words.
const now = Date.parse(T(12));
assert.equal(agoText(T(12), now), "just now (12:00 PM)");
assert.equal(agoText(T(11, 35), now), "25 min ago (11:35 AM)");
assert.equal(agoText(T(9, 30), now), "2 h 30 m ago (9:30 AM)");
assert.equal(agoText("2026-12-07T21:10:00.000Z", now), "yesterday 4:10 PM");
{
  const m = workerMoves({ rec: { WorkerOpenAt: "2026-12-08T14:05:00.000Z" } });
  assert.deepEqual(m.map((x) => `${x.icon} ${x.text}`), ["👀 Opened the job link on his phone"]);
}
console.log("PASS worker live: sent → on my way → clocked in → photos (grouped) → messages, newest first; far clock-in, outcome, done; the shared record alone still shows; times in plain words");
