// 👷 Your worker live on the map (plan, 2 Dec item 3): "seen N min ago", grey after 15 minutes, bad entries dropped.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { seenAgo, spotStale, cleanSpots, workerSpotHtml, workerNear } = await loadLib("worker-spot");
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
// 📏 17 Dec: how far your clocked-in worker is from another job (straight line, fresh spot only).
const spot = { job: "ER08795", lat: 40.7, lng: -73.9, at: "2026-12-06T14:57:00Z" };
const near = workerNear([spot], { lat: 40.7145, lng: -73.9 }, "EQ12345", now);
assert.equal(near.miles, 1, "about 1 mile north");
assert.equal(near.text, "👷 Your worker is 1.0 mi away (at ER08795, 3 min ago)");
assert.match(workerNear([spot], { lat: 40.7005, lng: -73.9 }, "EQ12345", now).text, /right by this building/);
assert.equal(workerNear([spot], { lat: 40.71, lng: -73.9 }, "ER08795", now), null, "his own job: the live box covers it");
assert.equal(workerNear([{ ...spot, at: "2026-12-06T14:00:00Z" }], { lat: 40.71, lng: -73.9 }, "EQ12345", now), null, "old spot: not shown");
assert.equal(workerNear([spot], null, "EQ12345", now), null, "no place for the job");
console.log("worker spot tests passed");
