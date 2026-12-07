// 👷 Your worker live on the map (plan, 2 Dec item 3): "seen N min ago", grey after 15 minutes, bad entries dropped.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { seenAgo, spotStale, cleanSpots, workerSpotHtml } = await loadLib("worker-spot");
const now = Date.parse("2026-12-06T15:00:00Z");
assert.equal(seenAgo("2026-12-06T14:59:40Z", now), "just now");
assert.equal(seenAgo("2026-12-06T14:57:00Z", now), "3 min ago");
assert.equal(seenAgo("2026-12-06T13:00:00Z", now), "2 h ago");
assert.equal(seenAgo("2026-12-06T13:45:00Z", now), "1 h 15 min ago");
assert.equal(spotStale("2026-12-06T14:50:00Z", now), false);
assert.equal(spotStale("2026-12-06T14:40:00Z", now), true);
assert.equal(spotStale("bad", now), true);
assert.deepEqual(cleanSpots([{ job: "ER08795", lat: 40.6, lng: -73.9, at: "2026-12-06T14:57:00Z", name: "x" }, { job: "<b>", lat: 1, lng: 1, at: "2026-12-06T14:57:00Z" }, { job: "ER1", lat: "a" }, null]),
  [{ job: "ER08795", lat: 40.6, lng: -73.9, at: "2026-12-06T14:57:00Z" }], "only job, place and time; odd entries dropped");
assert.equal(cleanSpots("x").length, 0);
assert.match(workerSpotHtml({ job: "ER08795", lat: 40.6, lng: -73.9, at: "2026-12-06T14:57:00Z" }, now), /data-omo="ER08795".*ER08795 · 3 min ago/);
assert.match(workerSpotHtml({ job: "ER08795", lat: 40.6, lng: -73.9, at: "2026-12-06T14:00:00Z" }, now), /is-stale/);
console.log("worker spot tests passed");
