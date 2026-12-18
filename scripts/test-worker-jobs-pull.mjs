// 📲 18 Dec (owner: "Start the visit means the job is sent to the worker ... it should automatically go to his page; he should
// see which job came in today"; "I see he's clocked in but I have no clue where he's at"): the server lists the jobs sent to
// him (newest first, not sent to HPD / closed, last 45 days); his "waiting outside" / "at the apartment door" taps show live.
import assert from "node:assert/strict";
import { workerJobsFrom } from "../server/worker-uploads.mjs";
import { loadLib } from "./daily-report.mjs";
const now = Date.parse("2026-12-18T16:00:00Z");
const jobs = workerJobsFrom({
  ER10695: { WorkerSentAt: "2026-12-18T15:00:00Z" },
  ER11127: { WorkerSentAt: "2026-12-17T15:00:00Z" },
  ER00862: { WorkerSentAt: "2026-12-10T15:00:00Z", PaperworkSentAt: "12/18/2026" },
  EQ10001: { WorkerSentAt: "2026-09-01T15:00:00Z" },
  "TEST-0001": { WorkerSentAt: "2026-12-18T15:00:00Z" },
  "APP-ERRORS-x": { WorkerSentAt: "2026-12-18T15:00:00Z" },
  EQ10002: { PaperworkSentAt: "x" },
}, now);
assert.deepEqual(jobs.map((j) => j.id), ["ER10695", "TEST-0001", "ER11127"], JSON.stringify(jobs)); // 🧪 18 Dec: the test job too (owner tries it with his worker)
assert.equal(jobs[0].sentAt, "2026-12-18T15:00:00Z");
const { workerMoves, workerNow } = await loadLib("worker-live");
const msgs = [
  { at: "2026-12-18T15:10:00Z", from: "worker", text: "", clock: { kind: "in" } },
  { at: "2026-12-18T15:12:00Z", from: "worker", text: "⏳ HPD job ER10695: waiting outside the building to get in" },
];
let moves = workerMoves({ msgs }).sort((a, b) => b.at.localeCompare(a.at));
assert.match(workerNow(moves).text, /^Clocked in · ⏳ Waiting outside the building to get in$/);
moves = workerMoves({ msgs: [...msgs, { at: "2026-12-18T15:20:00Z", from: "worker", text: "🛎 HPD job ER10695: inside the building, waiting at the apartment door" }] }).sort((a, b) => b.at.localeCompare(a.at));
assert.match(workerNow(moves).text, /Inside the building, waiting at the apartment door/);
const { liveSpots } = await loadLib("worker-spot");
const spots = [{ job: "ER10695", lat: 40.63, lng: -73.96, at: "2026-12-18T15:40:00Z" }, { job: "ER11127", lat: 40.6, lng: -73.9, at: "2026-12-18T15:50:00Z" }, { job: "EQ30786", lat: 40.64, lng: -73.94, at: "2026-12-18T15:55:00Z" }];
const visits = [{ job: "ER10695", in: "2026-12-18T15:20:00Z", out: "2026-12-18T15:45:00Z" }, { job: "ER11127", in: "2026-12-18T15:30:00Z", out: "" }];
assert.deepEqual(liveSpots(spots, visits, (j) => j === "EQ30786").map((x) => x.job), ["ER11127"], "clocked out (ER10695) and closed (EQ30786) leave the map");
console.log("PASS worker dot: gone after he clocks out or the job is closed (ER10695)");
console.log("PASS worker jobs pull: jobs sent to him, newest first (sent / closed / old left out; TEST-0001 in for practice); waiting outside / at the door shows live to the boss");
