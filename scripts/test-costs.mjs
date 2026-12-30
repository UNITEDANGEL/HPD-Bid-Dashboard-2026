// Your costs: the owner's starting numbers, a job's cost from its lines, profit and %.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { jobCost, profitAt, quickCost, DEFAULT_COSTS } = await loadLib("costs");
assert.equal(DEFAULT_COSTS["door-new"].material, 500);
assert.equal(DEFAULT_COSTS.closer.material, 30);
// 2 doors: new door + hinges + closer, Brooklyn travel (an extra: price only, not cost), trip $25.
const costs = { ...DEFAULT_COSTS, trip: { material: 25, labor: 0 }, closer: { material: 30, labor: 60 } };
const lines = [{ key: "door-new", qty: 2, unit: "per door" }, { key: "hinges", qty: 2, unit: "per door" }, { key: "closer", qty: 2, unit: "per door" }, { key: "x-borough-BK", qty: 1, unit: "per job" }, { key: "lock", qty: 2, unit: "per door" }];
const c = jobCost(lines, costs);
assert.deepEqual(c, { material: 1000 + 90 + 60 + 20, labor: 120, trip: 25, total: 1315, missing: [] });
// Materials and hours on the bid screen (owner's numbers, 30 Dec): 3 locks x $10 and 2 hours each; no number = named, not guessed.
assert.deepEqual(quickCost([{ key: "lock", label: "lock", qty: 3, unit: "door" }], {}), { material: 30, hours: 6, noCost: [], noHours: [], counted: ["3 locks"] });
assert.deepEqual(quickCost([{ key: "secure-tech", label: "Secure Tech lock", qty: 1, unit: "each" }], { "secure-tech": { material: 1000, labor: 0 } }), { material: 1500, hours: 2, noCost: [], noHours: [], counted: ["1 Securitech lock"] });
assert.deepEqual(quickCost([{ key: "leak", label: "leak", qty: 1, unit: "job" }], {}), { material: 0, hours: 0, noCost: ["leak"], noHours: ["leak"], counted: [] });
assert.deepEqual(profitAt(2000, 1295), { profit: 705, pct: 35 });
assert.deepEqual(profitAt(0, 100), { profit: -100, pct: 0 });
// Per-job lines count once whatever the quantity.
assert.equal(jobCost([{ key: "leak", qty: 3, unit: "per job" }], { leak: { material: 50, labor: 200 } }).total, 250);
console.log("PASS costs: starting numbers (door $500, closer $30, hinges 3x$15, lock $10), 2-door job = $1,315 incl. labor + trip, 3 locks = $30 and 6 hours, no number = named, profit $705 (35%) at $2,000, per-job lines once");
