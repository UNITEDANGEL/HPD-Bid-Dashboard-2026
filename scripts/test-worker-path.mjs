// 🛣 18 Dec (owner: "why is it a straight line, you should've followed my path"): his spots of the day are kept as a short
// trail on the job's chat file (Drive appProperties, each value under 124 bytes) and read back in time order; the map
// line goes stop → his real spots → next stop.
import assert from "node:assert/strict";
import { trailProps, trailFrom, nyDate } from "../server/worker-uploads.mjs";
import { loadLib } from "./daily-report.mjs";

const day = nyDate(new Date("2026-12-18T15:00:00Z"));
let props = { hpdJob: "ER11127" };
const pts = Array.from({ length: 60 }, (_, i) => ({ lat: 40.66 + i * 0.001, lng: -73.9 - i * 0.0005, at: new Date(Date.parse("2026-12-18T14:00:00Z") + i * 120000).toISOString() }));
for (const p of pts) props = { ...props, ...trailProps(props, p, p.at) };
for (const [k, v] of Object.entries(props)) if (v) assert.ok(k.length + String(v).length <= 124, `${k} fits Drive's limit`);
const back = trailFrom([{ appProperties: props }], day);
assert.equal(back.length, 52, "about 2 hours kept (the newest)");
assert.equal(back.at(-1).lat, 40.719, "newest point back to 11 m");
assert.ok(Math.abs(back.at(-1).lng - (-73.9295)) < 0.0002);
assert.ok(back.every((p, i) => !i || p.min >= back[i - 1].min), "in time order");
assert.equal(back[0].min, 9 * 60 + 16, "New York minute of day (9:16 AM)");
assert.deepEqual(trailProps({}, { lat: 34.05, lng: -118.2 }, pts[0].at), {}, "outside New York: not kept");
assert.equal(trailFrom([{ appProperties: { ...props, hpdTrDay: "2026-12-17" } }], day).length, 0, "only today's");
const fresh = trailProps({ ...props, hpdTrDay: "2026-12-17" }, pts[0], pts[0].at);
assert.equal(trailFrom([{ appProperties: { hpdJob: "ER11127", ...fresh } }], day).length, 1, "a new day starts a new trail");

const { dayTrail, thinLine } = await loadLib("worker-spot");
const where = (j) => (j === "ER00001" ? { lat: 40.6, lng: -73.95 } : j === "ER00002" ? { lat: 40.7, lng: -73.85 } : null);
const visits = [{ job: "ER00001", in: "2026-12-18T14:00:00Z", out: "2026-12-18T15:00:00Z" }, { job: "ER00002", in: "2026-12-18T16:00:00Z", out: "" }];
const path = [{ job: "ER00002", min: 10 * 60 + 20, lat: 40.65, lng: -73.93 }, { job: "ER00002", min: 10 * 60 + 40, lat: 40.68, lng: -73.88 }];
const t = dayTrail(visits, [], where, path);
assert.deepEqual(t.line, [[40.6, -73.95], [40.65, -73.93], [40.68, -73.88], [40.7, -73.85]], "stop → his spots → next stop");
assert.equal(thinLine(Array.from({ length: 80 }, (_, i) => [i, i])).length, 25);
assert.deepEqual(thinLine(Array.from({ length: 80 }, (_, i) => [i, i])).at(-1), [79, 79], "last point kept");
console.log("PASS worker path: ~2 hours of his spots kept per job (fits Drive), read back in order; map line follows them between stops");
